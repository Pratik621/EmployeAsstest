import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { HttpError, requirePerm } from '../middleware.js';
import { idParam } from '../utils.js';
import { readUpload } from '../upload.js';

// ---- roles / departments / settings / notifications / protected files

export const roles = Router();
roles.get('/', requirePerm('users:manage'), async (_req, res) => res.json(await prisma.role.findMany({ orderBy: { id: 'asc' } })));

export const departments = Router();
departments.get('/', async (_req, res) => res.json(await prisma.department.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { employees: true } } } })));
departments.post('/', requirePerm('employees:write'), async (req, res) => {
  const { name } = z.object({ name: z.string().min(2) }).parse(req.body);
  res.status(201).json(await prisma.department.create({ data: { name } }));
});
departments.put('/:id', requirePerm('employees:write'), async (req, res) => {
  const { name } = z.object({ name: z.string().min(2) }).parse(req.body);
  res.json(await prisma.department.update({ where: { id: idParam(req) }, data: { name } }));
});
departments.delete('/:id', requirePerm('employees:write'), async (req, res) => {
  const id = idParam(req);
  if (await prisma.employee.count({ where: { departmentId: id } })) throw new HttpError(409, 'Department still has employees');
  await prisma.department.delete({ where: { id } });
  res.json({ ok: true });
});

export const settings = Router();
settings.get('/', async (_req, res) => {
  const rows = await prisma.systemSetting.findMany();
  res.json(Object.fromEntries(rows.map((s) => [s.key, s.value])));
});
settings.put('/', requirePerm('settings:manage'), async (req, res) => {
  const data = z.object({
    company_name: z.string().min(1).optional(),
    qr_base_url: z.string().url().or(z.literal('')).optional(),
    handover_terms: z.string().optional(),
    warranty_alert_days: z.coerce.number().int().min(1).max(365).optional(),
  }).parse(req.body);
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    await prisma.systemSetting.upsert({ where: { key }, create: { key, value: String(value) }, update: { value: String(value) } });
  }
  const rows = await prisma.systemSetting.findMany();
  res.json(Object.fromEntries(rows.map((s) => [s.key, s.value])));
});

export const notifications = Router();
notifications.get('/', async (req, res) => {
  const where = { userId: req.user!.id };
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: 30 }),
    prisma.notification.count({ where: { ...where, isRead: false } }),
  ]);
  res.json({ items, unread });
});
notifications.put('/read-all', async (req, res) => {
  await prisma.notification.updateMany({ where: { userId: req.user!.id, isRead: false }, data: { isRead: true } });
  res.json({ ok: true });
});
notifications.put('/:id/read', async (req, res) => {
  await prisma.notification.updateMany({ where: { id: idParam(req), userId: req.user!.id }, data: { isRead: true } });
  res.json({ ok: true });
});

// Uploaded images are only served to signed-in users.
export const files = Router();
files.get('/:name', async (req, res) => {
  const file = await readUpload(path.basename(String(req.params.name)));
  if (!file) throw new HttpError(404, 'File not found');
  res.setHeader('Content-Type', file.type);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.send(file.buffer);
});
