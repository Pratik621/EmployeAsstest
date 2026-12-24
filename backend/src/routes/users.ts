import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { HttpError, requirePerm } from '../middleware.js';
import { idParam } from '../utils.js';

const r = Router();
r.use(requirePerm('users:manage'));

const select = { id: true, name: true, email: true, isActive: true, createdAt: true, role: { select: { id: true, name: true, label: true } } } as const;

r.get('/', async (_req, res) => res.json(await prisma.user.findMany({ select, orderBy: { name: 'asc' } })));

const base = z.object({
  name: z.string().min(2),
  email: z.string().email().transform((s) => s.toLowerCase()),
  roleId: z.coerce.number().int(),
});

r.post('/', async (req, res) => {
  const d = base.extend({ password: z.string().min(8, 'At least 8 characters') }).parse(req.body);
  const user = await prisma.user.create({
    data: { name: d.name, email: d.email, roleId: d.roleId, passwordHash: await bcrypt.hash(d.password, 12) },
    select,
  });
  res.status(201).json(user);
});

r.put('/:id', async (req, res) => {
  const id = idParam(req);
  const d = base.extend({ isActive: z.boolean(), password: z.string().min(8).optional().or(z.literal('')) }).parse(req.body);
  if (id === req.user!.id && !d.isActive) throw new HttpError(400, 'You cannot deactivate your own account');
  if (id === req.user!.id) {
    const role = await prisma.role.findUnique({ where: { id: d.roleId } });
    if (role?.name !== 'SUPER_ADMIN') throw new HttpError(400, 'You cannot remove your own Super Admin role');
  }
  const user = await prisma.user.update({
    where: { id },
    data: { name: d.name, email: d.email, roleId: d.roleId, isActive: d.isActive, ...(d.password ? { passwordHash: await bcrypt.hash(d.password, 12) } : {}) },
    select,
  });
  res.json(user);
});

export default r;
