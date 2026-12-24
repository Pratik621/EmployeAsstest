import { randomUUID } from 'node:crypto';
import type { AssetCondition, AssetStatus, EmployeeStatus } from '@prisma/client';
import { prisma, type Tx } from '../prisma.js';
import { HttpError } from '../middleware.js';
import { notifyRoles, writeLog } from '../utils.js';

export type ReturnOutcome = 'GOOD' | 'FAIR' | 'DAMAGED' | 'NEEDS_REPAIR' | 'LOST' | 'KEEP';

const OUTCOME_MAP: Record<Exclude<ReturnOutcome, 'KEEP'>, { status: AssetStatus; condition: AssetCondition }> = {
  GOOD: { status: 'AVAILABLE', condition: 'GOOD' },
  FAIR: { status: 'AVAILABLE', condition: 'FAIR' },
  DAMAGED: { status: 'DAMAGED', condition: 'DAMAGED' },
  NEEDS_REPAIR: { status: 'UNDER_REPAIR', condition: 'DAMAGED' },
  LOST: { status: 'LOST', condition: 'DAMAGED' },
};

// ------------------------------------------------------------------ assign

interface AssignInput {
  employeeId: number;
  assetIds: number[];
  assignedAt: Date;
  expectedReturn?: Date | null;
  remarks?: string | null;
}

/** Assign one or many assets to an employee. Must be called inside a transaction. */
export async function assignInTx(tx: Tx, input: AssignInput, userId: number, action: 'ASSIGNED' | 'REASSIGNED' = 'ASSIGNED', batchId = randomUUID()) {
  const employee = await tx.employee.findUnique({ where: { id: input.employeeId } });
  if (!employee) throw new HttpError(404, 'Employee not found');
  if (employee.status !== 'ACTIVE') throw new HttpError(409, `${employee.name} is ${employee.status.toLowerCase()} and cannot receive assets`);

  // Sorted so concurrent batches lock rows in the same order (avoids deadlocks).
  const ids = [...new Set(input.assetIds)].sort((a, b) => a - b);
  if (!ids.length) throw new HttpError(400, 'Select at least one asset');

  const created: number[] = [];
  for (const assetId of ids) {
    const asset = await tx.asset.findUnique({ where: { id: assetId } });
    if (!asset) throw new HttpError(404, `Asset #${assetId} not found`);

    // Atomic compare-and-set: only one concurrent request can flip AVAILABLE -> ASSIGNED.
    const flipped = await tx.asset.updateMany({
      where: { id: assetId, status: 'AVAILABLE', isArchived: false },
      data: { status: 'ASSIGNED' },
    });
    if (flipped.count === 0) {
      const why = asset.isArchived ? 'archived' : asset.status.replace('_', ' ').toLowerCase();
      throw new HttpError(409, `${asset.assetCode} cannot be assigned – it is ${why}`);
    }

    // activeAssetId is UNIQUE: a second open assignment for the same asset is rejected by MySQL itself.
    const a = await tx.assetAssignment.create({
      data: {
        batchId,
        assetId,
        employeeId: input.employeeId,
        assignedAt: input.assignedAt,
        expectedReturn: input.expectedReturn ?? null,
        remarks: input.remarks ?? null,
        assignedById: userId,
        activeAssetId: assetId,
      },
    });
    await writeLog(tx, {
      assetId,
      employeeId: input.employeeId,
      action,
      prevStatus: 'AVAILABLE',
      newStatus: 'ASSIGNED',
      condition: asset.condition,
      assignmentId: a.id,
      performedById: userId,
      remarks: input.remarks,
    });
    created.push(a.id);
  }
  return { batchId, ids: created };
}

export const assign = (input: AssignInput, userId: number) =>
  prisma.$transaction(async (tx) => {
    const { batchId } = await assignInTx(tx, input, userId);
    return batchId;
  });

// ------------------------------------------------------------------ return

interface CloseInput {
  returnedAt: Date;
  outcome: ReturnOutcome;
  remarks?: string | null;
  images?: string[];
}

/** Closes an ACTIVE assignment. The assignment row is kept forever; only its status flips. */
export async function closeAssignmentInTx(tx: Tx, assignmentId: number, input: CloseInput, userId: number) {
  const assignment = await tx.assetAssignment.findUnique({
    where: { id: assignmentId },
    include: { asset: true, employee: true },
  });
  if (!assignment) throw new HttpError(404, 'Assignment not found');
  if (assignment.status !== 'ACTIVE') throw new HttpError(409, 'This assignment has already been closed');
  if (input.returnedAt < assignment.assignedAt && input.outcome !== 'KEEP') {
    // compare by day so a same-day return is fine
    const day = (d: Date) => d.toISOString().slice(0, 10);
    if (day(input.returnedAt) < day(assignment.assignedAt)) throw new HttpError(400, 'Return date cannot be before the assignment date');
  }

  const target =
    input.outcome === 'KEEP'
      ? { status: 'AVAILABLE' as AssetStatus, condition: assignment.asset.condition }
      : OUTCOME_MAP[input.outcome];

  const closed = await tx.assetAssignment.updateMany({
    where: { id: assignmentId, status: 'ACTIVE' },
    data: { status: 'RETURNED', returnedAt: input.returnedAt, activeAssetId: null },
  });
  if (closed.count === 0) throw new HttpError(409, 'This assignment has already been closed');

  await tx.assetReturn.create({
    data: {
      assignmentId,
      assetId: assignment.assetId,
      employeeId: assignment.employeeId,
      returnedAt: input.returnedAt,
      outcome: input.outcome === 'KEEP' ? 'GOOD' : input.outcome,
      condition: target.condition,
      remarks: input.remarks ?? null,
      images: input.images?.length ? input.images : undefined,
      receivedById: userId,
    },
  });

  await tx.asset.update({
    where: { id: assignment.assetId },
    data: { status: target.status, condition: target.condition, updatedById: userId },
  });

  await writeLog(tx, {
    assetId: assignment.assetId,
    employeeId: assignment.employeeId,
    action: 'RETURNED',
    prevStatus: 'ASSIGNED',
    newStatus: target.status,
    condition: target.condition,
    assignmentId,
    performedById: userId,
    remarks: input.remarks,
  });

  // Extra, more specific entries for the non-happy paths.
  if (input.outcome === 'DAMAGED') {
    await writeLog(tx, { assetId: assignment.assetId, employeeId: assignment.employeeId, action: 'MARKED_DAMAGED', prevStatus: target.status, newStatus: target.status, condition: target.condition, assignmentId, performedById: userId, remarks: input.remarks });
  } else if (input.outcome === 'LOST') {
    await writeLog(tx, { assetId: assignment.assetId, employeeId: assignment.employeeId, action: 'MARKED_LOST', prevStatus: target.status, newStatus: target.status, assignmentId, performedById: userId, remarks: input.remarks });
  } else if (input.outcome === 'NEEDS_REPAIR') {
    await tx.maintenanceRecord.create({
      data: { assetId: assignment.assetId, issue: input.remarks || 'Reported on return', startDate: input.returnedAt, createdById: userId },
    });
    await writeLog(tx, { assetId: assignment.assetId, employeeId: assignment.employeeId, action: 'SENT_FOR_REPAIR', prevStatus: target.status, newStatus: target.status, condition: target.condition, assignmentId, performedById: userId, remarks: input.remarks });
  }

  if (['DAMAGED', 'NEEDS_REPAIR', 'LOST'].includes(input.outcome)) {
    await notifyRoles(tx, ['SUPER_ADMIN', 'IT_ADMIN'], `${assignment.asset.assetCode} returned ${input.outcome.replace('_', ' ').toLowerCase()}`,
      `${assignment.asset.name} from ${assignment.employee.name}`, `/assets/${assignment.assetId}`);
  }

  await refreshClearance(tx, assignment.employeeId);
  return { assignment, status: target.status };
}

export const returnAsset = (assignmentId: number, input: CloseInput, userId: number) =>
  prisma.$transaction(async (tx) => closeAssignmentInTx(tx, assignmentId, input, userId));

// ------------------------------------------------------------------ reassign

/** Direct hand-over A -> B. Still closes A's assignment first, so history stays complete. */
export const reassign = (
  input: { assetId: number; toEmployeeId: number; date: Date; expectedReturn?: Date | null; remarks?: string | null },
  userId: number,
) =>
  prisma.$transaction(async (tx) => {
    const active = await tx.assetAssignment.findFirst({ where: { assetId: input.assetId, status: 'ACTIVE' } });
    if (!active) throw new HttpError(409, 'This asset is not currently assigned, use a normal assignment');
    if (active.employeeId === input.toEmployeeId) throw new HttpError(409, 'Asset is already assigned to this employee');
    const to = await tx.employee.findUnique({ where: { id: input.toEmployeeId } });
    await closeAssignmentInTx(tx, active.id, { returnedAt: input.date, outcome: 'KEEP', remarks: `Reassigned to ${to?.name ?? 'another employee'}` }, userId);
    const { batchId } = await assignInTx(tx, { employeeId: input.toEmployeeId, assetIds: [input.assetId], assignedAt: input.date, expectedReturn: input.expectedReturn, remarks: input.remarks }, userId, 'REASSIGNED');
    return batchId;
  });

// ------------------------------------------------------------------ exit clearance

/** Clearance can never be set to Fully Cleared by hand: it is derived from the real assignments. */
export async function refreshClearance(tx: Tx, employeeId: number) {
  const c = await tx.employeeExitClearance.findUnique({ where: { employeeId } });
  if (!c) return null;
  const pending = await tx.assetAssignment.count({ where: { employeeId, status: 'ACTIVE' } });
  const returnedSince = await tx.assetReturn.count({ where: { employeeId, createdAt: { gte: c.createdAt } } });
  const status = pending === 0 ? 'FULLY_CLEARED' : returnedSince > 0 ? 'PARTIALLY_CLEARED' : 'PENDING';
  return tx.employeeExitClearance.update({
    where: { employeeId },
    data: { status, clearedAt: status === 'FULLY_CLEARED' ? (c.clearedAt ?? new Date()) : null },
  });
}

export async function startClearance(tx: Tx, employeeId: number, exitStatus: Extract<EmployeeStatus, 'RESIGNED' | 'TERMINATED'>, userId: number, notes?: string | null, exitDate?: Date | null) {
  await tx.employee.update({ where: { id: employeeId }, data: { status: exitStatus, updatedById: userId } });
  await tx.employeeExitClearance.upsert({
    where: { employeeId },
    create: { employeeId, initiatedById: userId, notes, exitDate },
    update: { notes, exitDate },
  });
  const c = await refreshClearance(tx, employeeId);
  const emp = await tx.employee.findUnique({ where: { id: employeeId } });
  await notifyRoles(tx, ['SUPER_ADMIN', 'IT_ADMIN'], 'Employee exit started', `${emp?.name} (${emp?.empCode}) – collect assigned assets`, `/clearance/${employeeId}`);
  return c;
}
