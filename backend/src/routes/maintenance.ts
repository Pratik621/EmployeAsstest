import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { HttpError, requirePerm } from '../middleware.js';
import { idParam, pageParams, str, num, writeLog } from '../utils.js';

const r = Router();
const include = { asset: { select: { id: true, assetCode: true, name: true, status: true } }, createdBy: { select: { name: true } } } as const;

r.get('/', requirePerm('maintenance:read'), async (req, res) => {
  const { page, pageSize, skip, take } = pageParams(req);
  const where = {
    ...(['IN_PROGRESS', 'COMPLETED'].includes(String(req.query.status)) ? { status: req.query.status as any } : {}),
    ...(num(req.query.assetId) ? { assetId: num(req.query.assetId) } : {}),
    ...(str(req.query.q) ? { OR: [{ asset: { assetCode: { contains: str(req.query.q), mode: 'insensitive' as const } } }, { issue: { contains: str(req.query.q), mode: 'insensitive' as const } }, { vendor: { contains: str(req.query.q), mode: 'insensitive' as const } }] } : {}),
  };
  const [total, data] = await Promise.all([
    prisma.maintenanceRecord.count({ where }),
    prisma.maintenanceRecord.findMany({ where, include, skip, take, orderBy: { startDate: 'desc' } }),
  ]);
  res.json({ data, total, page, pageSize });
});

r.post('/', requirePerm('maintenance:write'), async (req, res) => {
  const d = z.object({
    assetId: z.coerce.number().int(),
    issue: z.string().min(3, 'Describe the issue'),
    vendor: z.string().optional().nullable().transform((v) => v || null),
    startDate: z.string().min(1).transform((s) => new Date(s)),
    remarks: z.string().optional().nullable().transform((v) => v || null),
  }).parse(req.body);
  const rec = await prisma.$transaction(async (tx) => {
    const a = await tx.asset.findUnique({ where: { id: d.assetId } });
    if (!a) throw new HttpError(404, 'Asset not found');
    if (a.status === 'ASSIGNED') throw new HttpError(409, 'Asset is assigned. Return it first, then send it for repair.');
    if (!['AVAILABLE', 'DAMAGED'].includes(a.status)) throw new HttpError(409, `Asset is ${a.status.replace('_', ' ').toLowerCase()} and cannot be sent for repair`);
    await tx.asset.update({ where: { id: a.id }, data: { status: 'UNDER_REPAIR', updatedById: req.user!.id } });
    await writeLog(tx, { assetId: a.id, action: 'SENT_FOR_REPAIR', prevStatus: a.status, newStatus: 'UNDER_REPAIR', condition: a.condition, performedById: req.user!.id, remarks: d.issue });
    return tx.maintenanceRecord.create({ data: { ...d, createdById: req.user!.id }, include });
  });
  res.status(201).json(rec);
});

// Completion = inspection passed. Only then does the asset return to stock.
r.put('/:id/complete', requirePerm('maintenance:write'), async (req, res) => {
  const id = idParam(req);
  const d = z.object({
    completedDate: z.string().min(1).transform((s) => new Date(s)),
    cost: z.coerce.number().min(0).optional().nullable(),
    remarks: z.string().optional().nullable().transform((v) => v || null),
    result: z.enum(['AVAILABLE', 'DAMAGED']).default('AVAILABLE'), // DAMAGED = could not be repaired
  }).parse(req.body);
  const rec = await prisma.$transaction(async (tx) => {
    const m = await tx.maintenanceRecord.findUnique({ where: { id }, include: { asset: true } });
    if (!m) throw new HttpError(404, 'Maintenance record not found');
    if (m.status === 'COMPLETED') throw new HttpError(409, 'Already completed');
    if (d.completedDate < m.startDate) throw new HttpError(400, 'Completion date is before the start date');
    const condition = d.result === 'AVAILABLE' ? 'GOOD' : 'DAMAGED';
    await tx.asset.update({ where: { id: m.assetId }, data: { status: d.result, condition, updatedById: req.user!.id } });
    await writeLog(tx, { assetId: m.assetId, action: 'REPAIR_COMPLETED', prevStatus: 'UNDER_REPAIR', newStatus: d.result, condition, performedById: req.user!.id, remarks: d.remarks ?? (d.result === 'AVAILABLE' ? 'Repaired and inspected' : 'Could not be repaired') });
    return tx.maintenanceRecord.update({ where: { id }, data: { status: 'COMPLETED', completedDate: d.completedDate, cost: d.cost ?? null, remarks: d.remarks }, include });
  });
  res.json(rec);
});

export default r;
