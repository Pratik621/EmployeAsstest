import { Router } from 'express';
import { format, startOfMonth, subMonths } from 'date-fns';
import { prisma } from '../prisma.js';

const r = Router();

const ACTION_TEXT: Record<string, string> = {
  ASSET_CREATED: 'added to inventory',
  ASSET_UPDATED: 'updated',
  ASSIGNED: 'assigned to',
  RETURNED: 'returned by',
  REASSIGNED: 'reassigned to',
  SENT_FOR_REPAIR: 'sent for repair',
  REPAIR_COMPLETED: 'repair completed',
  MARKED_DAMAGED: 'marked damaged',
  MARKED_LOST: 'marked lost',
  RETIRED: 'retired',
  DISPOSED: 'disposed',
};

r.get('/', async (_req, res) => {
  const now = new Date();
  const since = startOfMonth(subMonths(now, 11));
  const byStatus = await prisma.asset.groupBy({ by: ['status'], where: { isArchived: false }, _count: true });
  const st = (s: string) => byStatus.find((x) => x.status === s)?._count ?? 0;

  const [employees, byCategoryRaw, categories, byCondition, assignedRows, returnedRows, pendingReturns, inExit, logs] = await Promise.all([
    prisma.employee.count(),
    prisma.asset.groupBy({ by: ['categoryId'], where: { isArchived: false }, _count: true }),
    prisma.assetCategory.findMany({ select: { id: true, name: true } }),
    prisma.asset.groupBy({ by: ['condition'], where: { isArchived: false }, _count: true }),
    prisma.assetAssignment.findMany({ where: { assignedAt: { gte: since } }, select: { assignedAt: true } }),
    prisma.assetReturn.findMany({ where: { returnedAt: { gte: since } }, select: { returnedAt: true } }),
    prisma.assetAssignment.count({ where: { status: 'ACTIVE', OR: [{ employee: { status: { not: 'ACTIVE' } } }, { expectedReturn: { lt: now } }] } }),
    prisma.employeeExitClearance.count({ where: { status: { not: 'FULLY_CLEARED' } } }),
    prisma.assetLog.findMany({ take: 12, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: { asset: { select: { assetCode: true, name: true } }, employee: { select: { name: true } } } }),
  ]);

  const months: { key: string; month: string; assignments: number; returns: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = subMonths(startOfMonth(now), i);
    months.push({ key: format(d, 'yyyy-MM'), month: format(d, 'MMM yy'), assignments: 0, returns: 0 });
  }
  for (const a of assignedRows) months.find((m) => m.key === format(a.assignedAt, 'yyyy-MM'))!.assignments++;
  for (const x of returnedRows) { const m = months.find((m) => m.key === format(x.returnedAt, 'yyyy-MM')); if (m) m.returns++; }

  const catName = new Map(categories.map((c) => [c.id, c.name]));
  res.json({
    stats: {
      totalEmployees: employees,
      totalAssets: byStatus.reduce((n, s) => n + s._count, 0),
      assigned: st('ASSIGNED'), available: st('AVAILABLE'), underRepair: st('UNDER_REPAIR'),
      damaged: st('DAMAGED'), lost: st('LOST'), pendingReturns, employeesInExit: inExit,
    },
    byCategory: byCategoryRaw.map((c) => ({ name: catName.get(c.categoryId) ?? '?', value: c._count })),
    byCondition: byCondition.map((c) => ({ name: c.condition, value: c._count })),
    monthly: months.map(({ key, ...m }) => m),
    recent: logs.map((l) => {
      const who = l.employee?.name;
      const verb = ACTION_TEXT[l.action];
      const text = ['ASSIGNED', 'REASSIGNED', 'RETURNED'].includes(l.action) && who
        ? `${l.asset.name} ${l.asset.assetCode} ${verb} ${who}`
        : `${l.asset.name} ${l.asset.assetCode} ${verb}`;
      return { id: l.id, action: l.action, text, assetId: l.assetId, at: l.createdAt };
    }),
  });
});

export default r;
