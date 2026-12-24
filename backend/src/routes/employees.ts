import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { HttpError, requirePerm } from '../middleware.js';
import { idParam, newToken, pageParams, sortParams, str, num } from '../utils.js';
import { startClearance } from '../services/transactions.js';
import { upload } from '../upload.js';
import { employeeRows } from './reports.js';
import { sendExcel } from '../excel.js';

const r = Router();

const STATUS = ['ACTIVE', 'INACTIVE', 'RESIGNED', 'TERMINATED'] as const;

const body = z.object({
  empCode: z.string().min(1).max(30),
  name: z.string().min(2),
  email: z.string().email().transform((s) => s.toLowerCase()),
  phone: z.string().max(20).optional().nullable().transform((v) => v || null),
  departmentId: z.coerce.number().int(),
  designation: z.string().optional().nullable().transform((v) => v || null),
  joiningDate: z.string().optional().nullable().transform((v) => (v ? new Date(v) : null)),
  managerId: z.coerce.number().int().optional().nullable().transform((v) => v || null),
  status: z.enum(STATUS).default('ACTIVE'),
});

const listWhere = (q: Record<string, unknown>): Prisma.EmployeeWhereInput => {
  const s = str(q.q);
  return {
    ...(s ? { OR: [{ name: { contains: s, mode: 'insensitive' as const } }, { empCode: { contains: s, mode: 'insensitive' as const } }, { email: { contains: s, mode: 'insensitive' as const } }] } : {}),
    ...(num(q.departmentId) ? { departmentId: num(q.departmentId) } : {}),
    ...(STATUS.includes(q.status as any) ? { status: q.status as any } : {}),
  };
};

// lightweight picker data (assignment / return / manager dropdowns)
r.get('/lookup', async (req, res) => {
  const s = str(req.query.q);
  const onlyActive = req.query.active === '1';
  res.json(await prisma.employee.findMany({
    where: { ...(onlyActive ? { status: 'ACTIVE' } : {}), ...(s ? { OR: [{ name: { contains: s, mode: 'insensitive' as const } }, { empCode: { contains: s, mode: 'insensitive' as const } }] } : {}) },
    select: { id: true, empCode: true, name: true, status: true, department: { select: { name: true } } },
    orderBy: { name: 'asc' }, take: 20,
  }));
});

r.get('/export', async (req, res) => {
  const { columns, rows } = await employeeRows(listWhere(req.query));
  await sendExcel(res, 'employees', columns, rows);
});

// Scanned from an employee QR. Needs login + permission; never public.
r.get('/scan/:token', requirePerm('employees:qr'), async (req, res) => {
  const e = await prisma.employee.findUnique({ where: { qrToken: String(req.params.token) }, select: { id: true } });
  if (!e) throw new HttpError(404, 'Unknown employee QR code');
  res.json({ id: e.id });
});

r.get('/', async (req, res) => {
  const { page, pageSize, skip, take } = pageParams(req);
  const where = listWhere(req.query);
  const [total, data] = await Promise.all([
    prisma.employee.count({ where }),
    prisma.employee.findMany({
      where, skip, take,
      orderBy: sortParams(req, ['empCode', 'name', 'status', 'joiningDate', 'createdAt'], 'createdAt'),
      include: { department: true, _count: { select: { assignments: { where: { status: 'ACTIVE' } } } } },
    }),
  ]);
  res.json({ data: data.map(({ qrToken, ...e }) => ({ ...e, currentAssets: e._count.assignments })), total, page, pageSize });
});

r.post('/', requirePerm('employees:write'), async (req, res) => {
  const d = body.parse(req.body);
  const emp = await prisma.$transaction(async (tx) => {
    const created = await tx.employee.create({ data: { ...d, status: 'ACTIVE', qrToken: newToken(), createdById: req.user!.id, updatedById: req.user!.id } });
    return created;
  });
  res.status(201).json(emp);
});

r.get('/:id', async (req, res) => {
  const id = idParam(req);
  const emp = await prisma.employee.findUnique({
    where: { id },
    include: { department: true, manager: { select: { id: true, name: true, empCode: true } }, clearance: true },
  });
  if (!emp) throw new HttpError(404, 'Employee not found');
  const now = new Date();
  const [current, totalAssigned, returned, overdue] = await Promise.all([
    prisma.assetAssignment.count({ where: { employeeId: id, status: 'ACTIVE' } }),
    prisma.assetAssignment.count({ where: { employeeId: id } }),
    prisma.assetAssignment.count({ where: { employeeId: id, status: 'RETURNED' } }),
    prisma.assetAssignment.count({ where: { employeeId: id, status: 'ACTIVE', expectedReturn: { lt: now } } }),
  ]);
  // Pending = still holding assets although they are leaving, or past the expected return date.
  const pending = emp.status === 'ACTIVE' ? overdue : current;
  // The QR token is only handed to roles allowed to generate/print employee QR codes.
  const canQr = ['SUPER_ADMIN', 'IT_ADMIN', 'HR'].includes(req.user!.role);
  res.json({ ...emp, qrToken: canQr ? emp.qrToken : undefined, stats: { current, totalAssigned, returned, pending } });
});

r.put('/:id', requirePerm('employees:write'), async (req, res) => {
  const id = idParam(req);
  const d = body.parse(req.body);
  if (d.managerId === id) throw new HttpError(400, 'An employee cannot report to themselves');
  const result = await prisma.$transaction(async (tx) => {
    const before = await tx.employee.findUnique({ where: { id } });
    if (!before) throw new HttpError(404, 'Employee not found');
    const { status, ...rest } = d;
    const updated = await tx.employee.update({ where: { id }, data: { ...rest, status: before.status, updatedById: req.user!.id } });
    if (status !== before.status) {
      if (status === 'RESIGNED' || status === 'TERMINATED') await startClearance(tx, id, status, req.user!.id);
      else await tx.employee.update({ where: { id }, data: { status } });
    }
    return tx.employee.findUniqueOrThrow({ where: { id } });
  });
  res.json(result);
});

r.post('/:id/image', requirePerm('employees:write'), ...upload.single('image'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose an image');
  res.json(await prisma.employee.update({ where: { id: idParam(req) }, data: { profileImage: req.file.filename, updatedById: req.user!.id } }));
});

r.get('/:id/assets', async (req, res) => {
  const rows = await prisma.assetAssignment.findMany({
    where: { employeeId: idParam(req), status: 'ACTIVE' },
    include: { asset: { include: { category: true } }, assignedBy: { select: { name: true } } },
    orderBy: { assignedAt: 'desc' },
  });
  res.json(rows.map(({ asset: { qrToken, ...asset }, ...a }) => ({ ...a, asset })));
});

r.get('/:id/history', async (req, res) => {
  const rows = await prisma.assetAssignment.findMany({
    where: { employeeId: idParam(req) },
    include: { asset: { select: { id: true, assetCode: true, name: true, category: { select: { name: true } } } }, assignedBy: { select: { name: true } }, return: { include: { receivedBy: { select: { name: true } } } } },
    orderBy: { assignedAt: 'desc' },
  });
  res.json(rows);
});

export default r;
