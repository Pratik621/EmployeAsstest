import { Router } from 'express';
import { format } from 'date-fns';
import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { HttpError } from '../middleware.js';
import { dateRange, num, str } from '../utils.js';
import { sendExcel, type Column } from '../excel.js';

const d = (v?: Date | null) => (v ? format(v, 'dd MMM yyyy') : '');
const cols = (...pairs: [string, string][]): Column[] => pairs.map(([key, label]) => ({ key, label }));
type Report = { title: string; columns: Column[]; rows: Record<string, unknown>[] };

export async function employeeRows(where: Prisma.EmployeeWhereInput) {
  const list = await prisma.employee.findMany({
    where, orderBy: { empCode: 'asc' },
    include: { department: true, manager: { select: { name: true } }, _count: { select: { assignments: { where: { status: 'ACTIVE' } } } } },
  });
  return {
    columns: cols(['empCode', 'Employee ID'], ['name', 'Name'], ['email', 'Email'], ['phone', 'Phone'], ['department', 'Department'], ['designation', 'Designation'], ['joiningDate', 'Joining Date'], ['manager', 'Reporting Manager'], ['status', 'Status'], ['assets', 'Assets Held']),
    rows: list.map((e) => ({ empCode: e.empCode, name: e.name, email: e.email, phone: e.phone ?? '', department: e.department.name, designation: e.designation ?? '', joiningDate: d(e.joiningDate), manager: e.manager?.name ?? '', status: e.status, assets: e._count.assignments })),
  };
}

export async function assetRows(where: Prisma.AssetWhereInput) {
  const list = await prisma.asset.findMany({
    where, orderBy: { assetCode: 'asc' },
    include: { category: true, assignments: { where: { status: 'ACTIVE' }, include: { employee: { select: { name: true, empCode: true } } } } },
  });
  return {
    columns: cols(['assetCode', 'Asset ID'], ['name', 'Name'], ['category', 'Category'], ['brand', 'Brand'], ['model', 'Model'], ['serial', 'Serial No'], ['status', 'Status'], ['condition', 'Condition'], ['holder', 'Assigned To'], ['purchaseDate', 'Purchase Date'], ['cost', 'Cost'], ['warranty', 'Warranty Expiry'], ['vendor', 'Vendor']),
    rows: list.map((a) => ({ assetCode: a.assetCode, name: a.name, category: a.category.name, brand: a.brand ?? '', model: a.model ?? '', serial: a.serialNumber ?? '', status: a.status, condition: a.condition, holder: a.assignments[0] ? `${a.assignments[0].employee.name} (${a.assignments[0].employee.empCode})` : '', purchaseDate: d(a.purchaseDate), cost: a.purchaseCost ? Number(a.purchaseCost) : '', warranty: d(a.warrantyExpiry), vendor: a.vendor ?? '' })),
  };
}

const assignmentCols = cols(['assetCode', 'Asset ID'], ['asset', 'Asset'], ['category', 'Category'], ['empCode', 'Employee ID'], ['employee', 'Employee'], ['department', 'Department'], ['assignedAt', 'Assigned On'], ['expected', 'Expected Return'], ['returnedAt', 'Returned On'], ['status', 'Status'], ['assignedBy', 'Assigned By']);

const REPORTS: Record<string, (q: Record<string, unknown>) => Promise<Report>> = {
  async assets(q) {
    const where: Prisma.AssetWhereInput = { isArchived: false, ...(num(q.categoryId) ? { categoryId: num(q.categoryId) } : {}), ...(str(q.status) ? { status: str(q.status) as any } : {}) };
    return { title: 'Total Asset Inventory', ...(await assetRows(where)) };
  },
  async available(q) {
    return { title: 'Available Stock', ...(await assetRows({ isArchived: false, status: 'AVAILABLE', ...(num(q.categoryId) ? { categoryId: num(q.categoryId) } : {}) })) };
  },
  async damaged(q) {
    return { title: 'Damaged Assets', ...(await assetRows({ isArchived: false, status: 'DAMAGED', ...(num(q.categoryId) ? { categoryId: num(q.categoryId) } : {}) })) };
  },
  async lost(q) {
    return { title: 'Lost Assets', ...(await assetRows({ isArchived: false, status: 'LOST', ...(num(q.categoryId) ? { categoryId: num(q.categoryId) } : {}) })) };
  },
  async assigned(q) {
    return { title: 'Assigned Assets', ...(await assetRows({ isArchived: false, status: 'ASSIGNED', ...(num(q.categoryId) ? { categoryId: num(q.categoryId) } : {}), ...(num(q.employeeId) ? { assignments: { some: { status: 'ACTIVE', employeeId: num(q.employeeId) } } } : {}), ...(num(q.departmentId) ? { assignments: { some: { status: 'ACTIVE', employee: { departmentId: num(q.departmentId) } } } } : {}) })) };
  },
  async 'employee-wise'(q) {
    const list = await prisma.assetAssignment.findMany({
      where: { status: 'ACTIVE', ...(num(q.employeeId) ? { employeeId: num(q.employeeId) } : {}), ...(num(q.departmentId) ? { employee: { departmentId: num(q.departmentId) } } : {}), ...(num(q.categoryId) ? { asset: { categoryId: num(q.categoryId) } } : {}) },
      include: { employee: { include: { department: true } }, asset: { include: { category: true } } },
      orderBy: [{ employee: { name: 'asc' } }],
    });
    return { title: 'Employee-wise Asset Report', columns: cols(['empCode', 'Employee ID'], ['employee', 'Employee'], ['department', 'Department'], ['assetCode', 'Asset ID'], ['asset', 'Asset'], ['category', 'Category'], ['serial', 'Serial No'], ['assignedAt', 'Assigned On']),
      rows: list.map((a) => ({ empCode: a.employee.empCode, employee: a.employee.name, department: a.employee.department.name, assetCode: a.asset.assetCode, asset: a.asset.name, category: a.asset.category.name, serial: a.asset.serialNumber ?? '', assignedAt: d(a.assignedAt) })) };
  },
  async 'department-wise'(q) {
    const list = await prisma.assetAssignment.findMany({
      where: { status: 'ACTIVE', ...(num(q.departmentId) ? { employee: { departmentId: num(q.departmentId) } } : {}), ...(num(q.categoryId) ? { asset: { categoryId: num(q.categoryId) } } : {}) },
      include: { employee: { include: { department: true } }, asset: { include: { category: true } } },
    });
    const map = new Map<string, Record<string, number>>();
    for (const a of list) {
      const dep = a.employee.department.name;
      const row = map.get(dep) ?? {};
      row[a.asset.category.name] = (row[a.asset.category.name] ?? 0) + 1;
      map.set(dep, row);
    }
    const cats = [...new Set(list.map((a) => a.asset.category.name))].sort();
    return { title: 'Department-wise Asset Report', columns: [{ key: 'department', label: 'Department' }, ...cats.map((c) => ({ key: c, label: c })), { key: 'total', label: 'Total' }],
      rows: [...map.entries()].sort().map(([department, counts]) => ({ department, ...counts, total: Object.values(counts).reduce((a, b) => a + b, 0) })) };
  },
  async assignments(q) {
    const range = dateRange({ query: q } as any);
    const list = await prisma.assetAssignment.findMany({
      where: { ...(range ? { assignedAt: range } : {}), ...(num(q.employeeId) ? { employeeId: num(q.employeeId) } : {}), ...(num(q.categoryId) ? { asset: { categoryId: num(q.categoryId) } } : {}), ...(num(q.departmentId) ? { employee: { departmentId: num(q.departmentId) } } : {}) },
      include: { asset: { include: { category: true } }, employee: { include: { department: true } }, assignedBy: { select: { name: true } } }, orderBy: { assignedAt: 'desc' },
    });
    return { title: 'Asset Assignment History', columns: assignmentCols, rows: list.map((a) => ({ assetCode: a.asset.assetCode, asset: a.asset.name, category: a.asset.category.name, empCode: a.employee.empCode, employee: a.employee.name, department: a.employee.department.name, assignedAt: d(a.assignedAt), expected: d(a.expectedReturn), returnedAt: d(a.returnedAt), status: a.status, assignedBy: a.assignedBy.name })) };
  },
  async returns(q) {
    const range = dateRange({ query: q } as any);
    const list = await prisma.assetReturn.findMany({
      where: { ...(range ? { returnedAt: range } : {}), ...(num(q.employeeId) ? { employeeId: num(q.employeeId) } : {}), ...(num(q.categoryId) ? { asset: { categoryId: num(q.categoryId) } } : {}), ...(num(q.departmentId) ? { employee: { departmentId: num(q.departmentId) } } : {}) },
      include: { asset: true, employee: true, receivedBy: { select: { name: true } } }, orderBy: { returnedAt: 'desc' },
    });
    return { title: 'Asset Return History', columns: cols(['assetCode', 'Asset ID'], ['asset', 'Asset'], ['empCode', 'Employee ID'], ['employee', 'Returned By'], ['returnedAt', 'Returned On'], ['outcome', 'Outcome'], ['condition', 'Condition'], ['receivedBy', 'Received By'], ['remarks', 'Remarks']),
      rows: list.map((x) => ({ assetCode: x.asset.assetCode, asset: x.asset.name, empCode: x.employee.empCode, employee: x.employee.name, returnedAt: d(x.returnedAt), outcome: x.outcome, condition: x.condition, receivedBy: x.receivedBy.name, remarks: x.remarks ?? '' })) };
  },
  async 'pending-returns'(q) {
    const list = await prisma.assetAssignment.findMany({
      where: { status: 'ACTIVE', OR: [{ employee: { status: { not: 'ACTIVE' } } }, { expectedReturn: { lt: new Date() } }], ...(num(q.employeeId) ? { employeeId: num(q.employeeId) } : {}), ...(num(q.departmentId) ? { employee: { departmentId: num(q.departmentId) } } : {}), ...(num(q.categoryId) ? { asset: { categoryId: num(q.categoryId) } } : {}) },
      include: { asset: { include: { category: true } }, employee: { include: { department: true } }, assignedBy: { select: { name: true } } }, orderBy: { assignedAt: 'asc' },
    });
    return { title: 'Pending Asset Returns', columns: [...assignmentCols.filter((c) => c.key !== 'returnedAt'), { key: 'reason', label: 'Reason' }],
      rows: list.map((a) => ({ assetCode: a.asset.assetCode, asset: a.asset.name, category: a.asset.category.name, empCode: a.employee.empCode, employee: a.employee.name, department: a.employee.department.name, assignedAt: d(a.assignedAt), expected: d(a.expectedReturn), status: a.status, assignedBy: a.assignedBy.name, reason: a.employee.status !== 'ACTIVE' ? `Employee ${a.employee.status.toLowerCase()}` : 'Past expected return date' })) };
  },
  async maintenance(q) {
    const range = dateRange({ query: q } as any);
    const list = await prisma.maintenanceRecord.findMany({
      where: { ...(range ? { startDate: range } : {}), ...(num(q.categoryId) ? { asset: { categoryId: num(q.categoryId) } } : {}) },
      include: { asset: true }, orderBy: { startDate: 'desc' },
    });
    return { title: 'Maintenance History', columns: cols(['assetCode', 'Asset ID'], ['asset', 'Asset'], ['issue', 'Issue'], ['vendor', 'Vendor'], ['start', 'Start'], ['end', 'Completed'], ['cost', 'Cost'], ['status', 'Status'], ['remarks', 'Remarks']),
      rows: list.map((m) => ({ assetCode: m.asset.assetCode, asset: m.asset.name, issue: m.issue, vendor: m.vendor ?? '', start: d(m.startDate), end: d(m.completedDate), cost: m.cost ? Number(m.cost) : '', status: m.status, remarks: m.remarks ?? '' })) };
  },
  async 'employee-clearance'(q) {
    const list = await prisma.employeeExitClearance.findMany({
      where: { ...(num(q.employeeId) ? { employeeId: num(q.employeeId) } : {}), ...(num(q.departmentId) ? { employee: { departmentId: num(q.departmentId) } } : {}) },
      include: { employee: { include: { department: true } }, initiatedBy: { select: { name: true } } }, orderBy: { createdAt: 'desc' },
    });
    const pend = await prisma.assetAssignment.groupBy({ by: ['employeeId'], where: { status: 'ACTIVE', employeeId: { in: list.map((c) => c.employeeId) } }, _count: true });
    const pm = new Map(pend.map((p) => [p.employeeId, p._count]));
    return { title: 'Employee Exit Clearance', columns: cols(['empCode', 'Employee ID'], ['employee', 'Employee'], ['department', 'Department'], ['exitStatus', 'Exit Type'], ['exitDate', 'Exit Date'], ['status', 'Clearance'], ['pending', 'Assets Pending'], ['initiatedBy', 'Initiated By'], ['clearedAt', 'Cleared On']),
      rows: list.map((c) => ({ empCode: c.employee.empCode, employee: c.employee.name, department: c.employee.department.name, exitStatus: c.employee.status, exitDate: d(c.exitDate), status: c.status, pending: pm.get(c.employeeId) ?? 0, initiatedBy: c.initiatedBy.name, clearedAt: d(c.clearedAt) })) };
  },
};

const r = Router();

r.get('/', (_req, res) => res.json(Object.keys(REPORTS)));

r.get('/:type', async (req, res) => {
  const fn = REPORTS[String(req.params.type)];
  if (!fn) throw new HttpError(404, 'Unknown report');
  const report = await fn(req.query);
  if (req.query.format === 'xlsx') return sendExcel(res, String(req.params.type), report.columns, report.rows);
  res.json(report);
});

export default r;
