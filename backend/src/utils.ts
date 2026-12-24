import { randomBytes } from 'node:crypto';
import type { Request } from 'express';
import { z } from 'zod';
import type { AssetCondition, AssetStatus, LogAction } from '@prisma/client';
import { prisma, type Tx } from './prisma.js';
import type { RoleName } from './permissions.js';

/** 192-bit URL-safe random token. Used for asset and employee QR codes. */
export const newToken = () => randomBytes(24).toString('base64url');

export function pageParams(req: Request) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize) || 20));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function sortParams(req: Request, allowed: string[], fallback: string) {
  const by = allowed.includes(String(req.query.sortBy)) ? String(req.query.sortBy) : fallback;
  const dir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
  return { [by]: dir } as Record<string, 'asc' | 'desc'>;
}

export const idParam = (req: Request, name = 'id') => z.coerce.number().int().positive().parse(req.params[name]);

export const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
export const num = (v: unknown) => (v !== undefined && v !== '' && !isNaN(Number(v)) ? Number(v) : undefined);

export function dateRange(req: Request) {
  const from = str(req.query.from);
  const to = str(req.query.to);
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: new Date(from) } : {}),
    ...(to ? { lte: new Date(new Date(to).setHours(23, 59, 59, 999)) } : {}),
  };
}

interface LogInput {
  assetId: number;
  action: LogAction;
  performedById: number;
  employeeId?: number | null;
  prevStatus?: AssetStatus | null;
  newStatus?: AssetStatus | null;
  condition?: AssetCondition | null;
  assignmentId?: number | null;
  remarks?: string | null;
}

/** The only place audit rows are created. There is intentionally no update/delete helper. */
export const writeLog = (tx: Tx, data: LogInput) => tx.assetLog.create({ data });

export async function notifyRoles(tx: Tx, roles: RoleName[], title: string, message: string, link?: string) {
  const users = await tx.user.findMany({ where: { isActive: true, role: { name: { in: roles } } }, select: { id: true } });
  if (!users.length) return;
  await tx.notification.createMany({ data: users.map((u) => ({ userId: u.id, title, message, link })) });
}

export { prisma };
