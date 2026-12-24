import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { str, num } from '../utils.js';

const r = Router();

const STATUSES = ['AVAILABLE', 'ASSIGNED', 'UNDER_REPAIR', 'DAMAGED', 'LOST', 'RETIRED', 'DISPOSED'] as const;

// Nothing is stored: every number is counted from the individual asset rows each time.
async function load(q: Record<string, unknown>) {
  const from = str(q.purchaseFrom), to = str(q.purchaseTo);
  const dept = num(q.departmentId);
  const where: Prisma.AssetWhereInput = {
    isArchived: false,
    ...(num(q.categoryId) ? { categoryId: num(q.categoryId) } : {}),
    ...(str(q.brand) ? { brand: str(q.brand) } : {}),
    ...(STATUSES.includes(q.status as any) ? { status: q.status as any } : {}),
    ...(from || to ? { purchaseDate: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}),
    // department filter = assets currently held by someone in that department
    ...(dept ? { assignments: { some: { status: 'ACTIVE', employee: { departmentId: dept } } } } : {}),
  };
  return prisma.asset.findMany({ where, select: { categoryId: true, status: true, category: { select: { name: true, prefix: true } } } });
}

const blank = () => ({ total: 0, assigned: 0, available: 0, repair: 0, damaged: 0, lost: 0, retired: 0, disposed: 0 });
function add(t: ReturnType<typeof blank>, status: string) {
  t.total++;
  const k = ({ ASSIGNED: 'assigned', AVAILABLE: 'available', UNDER_REPAIR: 'repair', DAMAGED: 'damaged', LOST: 'lost', RETIRED: 'retired', DISPOSED: 'disposed' } as Record<string, keyof ReturnType<typeof blank>>)[status];
  if (k) t[k]++;
}

r.get('/summary', async (req, res) => {
  const assets = await load(req.query);
  const t = blank();
  assets.forEach((a) => add(t, a.status));
  res.json(t);
});

r.get('/by-category', async (req, res) => {
  const assets = await load(req.query);
  const map = new Map<number, { categoryId: number; category: string; prefix: string } & ReturnType<typeof blank>>();
  for (const a of assets) {
    if (!map.has(a.categoryId)) map.set(a.categoryId, { categoryId: a.categoryId, category: a.category.name, prefix: a.category.prefix, ...blank() });
    add(map.get(a.categoryId)!, a.status);
  }
  res.json([...map.values()].sort((a, b) => a.category.localeCompare(b.category)));
});

r.get('/brands', async (_req, res) => {
  const rows = await prisma.asset.findMany({ where: { brand: { not: null } }, select: { brand: true }, distinct: ['brand'], orderBy: { brand: 'asc' } });
  res.json(rows.map((b) => b.brand));
});

export default r;
