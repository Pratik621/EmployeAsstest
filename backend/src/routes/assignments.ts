import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { HttpError, requirePerm } from '../middleware.js';
import { idParam, pageParams, str, num } from '../utils.js';
import { assign, reassign } from '../services/transactions.js';

const r = Router();

const include = {
  asset: { select: { id: true, assetCode: true, name: true, serialNumber: true, brand: true, model: true, category: { select: { name: true } } } },
  employee: { select: { id: true, empCode: true, name: true, email: true, designation: true, department: { select: { name: true } } } },
  assignedBy: { select: { name: true } },
  return: { select: { returnedAt: true, outcome: true, condition: true } },
} as const;

const date = z.string().min(1).transform((s) => new Date(s));
const optDate = z.string().optional().nullable().transform((s) => (s ? new Date(s) : null));

r.post('/', requirePerm('assignments:write'), async (req, res) => {
  const d = z.object({
    employeeId: z.coerce.number().int(),
    assetIds: z.array(z.coerce.number().int()).min(1, 'Select at least one asset').max(50),
    assignedAt: date,
    expectedReturn: optDate,
    remarks: z.string().optional().nullable(),
  }).parse(req.body);
  if (d.expectedReturn && d.expectedReturn < d.assignedAt) throw new HttpError(400, 'Expected return cannot be before the assignment date');
  const batchId = await assign(d, req.user!.id);
  res.status(201).json({ batchId, assignments: await prisma.assetAssignment.findMany({ where: { batchId }, include }) });
});

r.post('/reassign', requirePerm('assignments:write'), async (req, res) => {
  const d = z.object({
    assetId: z.coerce.number().int(),
    toEmployeeId: z.coerce.number().int(),
    date,
    expectedReturn: optDate,
    remarks: z.string().optional().nullable(),
  }).parse(req.body);
  const batchId = await reassign(d, req.user!.id);
  res.status(201).json({ batchId, assignments: await prisma.assetAssignment.findMany({ where: { batchId }, include }) });
});

r.get('/', async (req, res) => {
  const { page, pageSize, skip, take } = pageParams(req);
  const s = str(req.query.q);
  const where = {
    ...(str(req.query.batchId) ? { batchId: str(req.query.batchId) } : {}),
    ...(num(req.query.employeeId) ? { employeeId: num(req.query.employeeId) } : {}),
    ...(num(req.query.assetId) ? { assetId: num(req.query.assetId) } : {}),
    ...(['ACTIVE', 'RETURNED'].includes(String(req.query.status)) ? { status: req.query.status as 'ACTIVE' | 'RETURNED' } : {}),
    ...(s ? { OR: [{ asset: { assetCode: { contains: s, mode: 'insensitive' as const } } }, { employee: { name: { contains: s, mode: 'insensitive' as const } } }, { employee: { empCode: { contains: s, mode: 'insensitive' as const } } }] } : {}),
  };
  const [total, data] = await Promise.all([
    prisma.assetAssignment.count({ where }),
    prisma.assetAssignment.findMany({ where, include, skip, take, orderBy: { assignedAt: 'desc' } }),
  ]);
  res.json({ data, total, page, pageSize });
});

r.get('/:id', async (req, res) => {
  const a = await prisma.assetAssignment.findUnique({ where: { id: idParam(req) }, include });
  if (!a) throw new HttpError(404, 'Assignment not found');
  res.json(a);
});

export default r;
