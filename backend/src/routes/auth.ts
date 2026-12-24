import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../prisma.js';
import { authenticate, HttpError } from '../middleware.js';
import { permissionsFor, type RoleName } from '../permissions.js';

const r = Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many login attempts, try again in 15 minutes' } });

const publicUser = (u: { id: number; name: string; email: string; role: { name: string } }) => ({
  id: u.id, name: u.name, email: u.email, role: u.role.name, permissions: permissionsFor(u.role.name as RoleName),
});

r.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() }, include: { role: true } });
  // same message for unknown email / wrong password / disabled so nothing is leaked
  const ok = user && user.isActive && (await bcrypt.compare(password, user.passwordHash));
  if (!ok) throw new HttpError(401, 'Invalid email or password');
  const token = jwt.sign({ sub: String(user.id) }, config.JWT_SECRET, { expiresIn: config.JWT_EXPIRES_IN as any });
  res.json({ token, user: publicUser(user) });
});

r.post('/logout', authenticate, (_req, res) => {
  // JWTs are stateless; the client discards the token. Endpoint exists for a uniform API + future denylist.
  res.json({ ok: true });
});

r.get('/me', authenticate, async (req, res) => {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, include: { role: true } });
  res.json(publicUser(u));
});

r.post('/change-password', authenticate, async (req, res) => {
  const { current, next } = z.object({ current: z.string(), next: z.string().min(8, 'At least 8 characters') }).parse(req.body);
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!(await bcrypt.compare(current, u.passwordHash))) throw new HttpError(400, 'Current password is wrong');
  await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(next, 12) } });
  res.json({ ok: true });
});

export default r;
