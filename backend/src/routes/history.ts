import { Router } from 'express';
import { prisma } from '../prisma.js';
import { pageParams, str, num, dateRange } from '../utils.js';
import { logInclude } from './assets.js';

const r = Router();

// Read-only. There is deliberately no POST / PUT / DELETE for audit logs anywhere in the API.
r.get('/', async (req, res) => {
  const { page, pageSize, skip, take } = pageParams(req);
  const s = str(req.query.q);
  const range = dateRange(req);
  const where = {
    ...(num(req.query.assetId) ? { assetId: num(req.query.assetId) } : {}),
    ...(num(req.query.employeeId) ? { employeeId: num(req.query.employeeId) } : {}),
    ...(str(req.query.action) ? { action: req.query.action as any } : {}),
    ...(range ? { createdAt: range } : {}),
    ...(s ? { OR: [{ asset: { assetCode: { contains: s, mode: 'insensitive' as const } } }, { employee: { name: { contains: s, mode: 'insensitive' as const } } }, { remarks: { contains: s, mode: 'insensitive' as const } }] } : {}),
  };
  const [total, data] = await Promise.all([
    prisma.assetLog.count({ where }),
    prisma.assetLog.findMany({ where, include: logInclude, skip, take, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
  ]);
  res.json({ data, total, page, pageSize });
});

export default r;
