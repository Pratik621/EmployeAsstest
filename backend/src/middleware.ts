import type { ErrorRequestHandler, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { config } from './config.js';
import { prisma } from './prisma.js';
import { can, type Permission, type RoleName } from './permissions.js';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: RoleName;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const authenticate: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'Authentication required');
  let payload: { sub: string };
  try {
    payload = jwt.verify(header.slice(7), config.JWT_SECRET) as { sub: string };
  } catch {
    throw new HttpError(401, 'Session expired, please sign in again');
  }
  // Always re-read the user so a deactivated account or changed role takes effect immediately.
  const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) }, include: { role: true } });
  if (!user || !user.isActive) throw new HttpError(401, 'Account is not active');
  req.user = { id: user.id, name: user.name, email: user.email, role: user.role.name as RoleName };
  next();
};

export const requirePerm =
  (perm: Permission): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) throw new HttpError(401, 'Authentication required');
    if (!can(req.user.role, perm)) throw new HttpError(403, 'You do not have permission to do this');
    next();
  };

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      message: 'Validation failed',
      errors: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ message: err.message });
    return;
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      const target = String((err.meta as any)?.target ?? '');
      const msg = target.includes('activeAssetId')
        ? 'This asset already has an active assignment'
        : `Duplicate value${target ? ` (${target})` : ''} – it already exists`;
      res.status(409).json({ message: msg });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({ message: 'Record not found' });
      return;
    }
  }
  if ((err as any)?.code === 'LIMIT_FILE_SIZE') {
    res.status(400).json({ message: 'File is too large (max 3 MB)' });
    return;
  }
  if (err instanceof Prisma.PrismaClientInitializationError) {
    console.error('DATABASE CONNECTION FAILED:', err.message);
    res.status(503).json({ message: 'Cannot reach the database. Check DATABASE_URL in backend/.env and restart.', ...(config.NODE_ENV !== 'production' ? { detail: err.message.split('\n').slice(-2).join(' ').slice(0, 300) } : {}) });
    return;
  }
  console.error(err);
  res.status(500).json({ message: 'Something went wrong on the server' });
};
