import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { HttpError, requirePerm } from '../middleware.js';
import { idParam } from '../utils.js';

const r = Router();

r.get('/', async (_req, res) => {
  const cats = await prisma.assetCategory.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { assets: true } } } });
  res.json(cats);
});

const body = z.object({
  name: z.string().min(2),
  prefix: z.string().min(2).max(6).regex(/^[A-Za-z]+$/, 'Letters only').transform((s) => s.toUpperCase()),
  description: z.string().optional().nullable().transform((v) => v || null),
});

r.post('/', requirePerm('assets:write'), async (req, res) => {
  const d = body.parse(req.body);
  res.status(201).json(await prisma.assetCategory.create({ data: { ...d, createdById: req.user!.id, updatedById: req.user!.id } }));
});

r.put('/:id', requirePerm('assets:write'), async (req, res) => {
  const id = idParam(req);
  const d = body.parse(req.body);
  const cat = await prisma.assetCategory.findUnique({ where: { id }, include: { _count: { select: { assets: true } } } });
  if (!cat) throw new HttpError(404, 'Category not found');
  // prefix is baked into existing Asset IDs, so it is frozen once assets exist
  if (cat._count.assets > 0 && cat.prefix !== d.prefix) throw new HttpError(409, 'Prefix cannot change after assets were created in this category');
  res.json(await prisma.assetCategory.update({ where: { id }, data: { ...d, updatedById: req.user!.id } }));
});

r.delete('/:id', requirePerm('assets:write'), async (req, res) => {
  const id = idParam(req);
  if (await prisma.asset.count({ where: { categoryId: id } })) throw new HttpError(409, 'Category has assets and cannot be deleted');
  await prisma.assetCategory.delete({ where: { id } });
  res.json({ ok: true });
});

export default r;
