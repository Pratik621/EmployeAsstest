import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { HttpError, requirePerm } from '../middleware.js';
import { idParam, pageParams, str } from '../utils.js';
import { closeAssignmentInTx, refreshClearance, startClearance } from '../services/transactions.js';

const r = Router();
r.use(requirePerm('clearance:read'));

const assetInfo = { asset: { select: { id: true, assetCode: true, name: true, serialNumber: true, condition: true, status: true } } } as const;

r.get('/', async (req, res) => {
  const { page, pageSize, skip, take } = pageParams(req);
  const where = {
    ...(['PENDING', 'PARTIALLY_CLEARED', 'FULLY_CLEARED'].includes(String(req.query.status)) ? { status: req.query.status as any } : {}),
    ...(str(req.query.q) ? { employee: { OR: [{ name: { contains: str(req.query.q), mode: 'insensitive' as const } }, { empCode: { contains: str(req.query.q), mode: 'insensitive' as const } }] } } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.employeeExitClearance.count({ where }),
    prisma.employeeExitClearance.findMany({
      where, skip, take, orderBy: { createdAt: 'desc' },
      include: { employee: { select: { id: true, empCode: true, name: true, status: true, department: { select: { name: true } } } }, initiatedBy: { select: { name: true } } },
    }),
  ]);
  const counts = await prisma.assetAssignment.groupBy({ by: ['employeeId'], where: { status: 'ACTIVE', employeeId: { in: rows.map((x) => x.employeeId) } }, _count: true });
  const pend = new Map(counts.map((c) => [c.employeeId, c._count]));
  res.json({ data: rows.map((x) => ({ ...x, pendingAssets: pend.get(x.employeeId) ?? 0 })), total, page, pageSize });
});

// Employee must be ACTIVE/INACTIVE to start an exit. HR + Super Admin only.
r.post('/', requirePerm('clearance:initiate'), async (req, res) => {
  const d = z.object({
    employeeId: z.coerce.number().int(),
    exitStatus: z.enum(['RESIGNED', 'TERMINATED']).default('RESIGNED'),
    exitDate: z.string().optional().nullable().transform((s) => (s ? new Date(s) : null)),
    notes: z.string().optional().nullable().transform((v) => v || null),
  }).parse(req.body);
  const c = await prisma.$transaction(async (tx) => {
    const e = await tx.employee.findUnique({ where: { id: d.employeeId } });
    if (!e) throw new HttpError(404, 'Employee not found');
    if (await tx.employeeExitClearance.findUnique({ where: { employeeId: d.employeeId } })) throw new HttpError(409, 'Exit clearance already exists for this employee');
    return startClearance(tx, d.employeeId, d.exitStatus, req.user!.id, d.notes, d.exitDate);
  });
  res.status(201).json(c);
});

// Everything the clearance page / PDF report needs for one employee.
r.get('/:employeeId', async (req, res) => {
  const employeeId = idParam(req, 'employeeId');
  const clearance = await prisma.employeeExitClearance.findUnique({
    where: { employeeId },
    include: { employee: { include: { department: true } }, initiatedBy: { select: { name: true } } },
  });
  if (!clearance) throw new HttpError(404, 'No exit clearance for this employee');
  const [pending, returned] = await Promise.all([
    prisma.assetAssignment.findMany({ where: { employeeId, status: 'ACTIVE' }, include: assetInfo, orderBy: { assignedAt: 'asc' } }),
    prisma.assetAssignment.findMany({
      where: { employeeId, status: 'RETURNED' }, orderBy: { returnedAt: 'desc' },
      include: { ...assetInfo, return: { include: { receivedBy: { select: { name: true } } } } },
    }),
  ]);
  const { qrToken, ...employee } = clearance.employee;
  res.json({
    ...clearance, employee, pending, returned,
    problems: returned.filter((a) => a.return && ['DAMAGED', 'NEEDS_REPAIR', 'LOST'].includes(a.return.outcome)),
  });
});

// "Authorised exception": the asset was not handed back (lost / written off). Closes the assignment
// as LOST so clearance can finish, and records who authorised it.
r.post('/:employeeId/exception', requirePerm('clearance:exception'), async (req, res) => {
  const employeeId = idParam(req, 'employeeId');
  const d = z.object({
    assignmentId: z.coerce.number().int(),
    outcome: z.enum(['LOST', 'DAMAGED']).default('LOST'),
    remarks: z.string().min(5, 'Explain why this asset is being written off'),
  }).parse(req.body);
  await prisma.$transaction(async (tx) => {
    const a = await tx.assetAssignment.findUnique({ where: { id: d.assignmentId } });
    if (!a || a.employeeId !== employeeId) throw new HttpError(404, 'Assignment not found for this employee');
    await closeAssignmentInTx(tx, d.assignmentId, { returnedAt: new Date(), outcome: d.outcome, remarks: `[Exit exception by ${req.user!.name}] ${d.remarks}` }, req.user!.id);
    await refreshClearance(tx, employeeId);
  });
  res.json({ ok: true });
});

export default r;
