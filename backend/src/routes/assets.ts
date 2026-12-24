import { Router } from 'express';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import type { Prisma, AssetCondition } from '@prisma/client';
import { prisma, type Tx } from '../prisma.js';
import { HttpError, requirePerm } from '../middleware.js';
import { idParam, newToken, pageParams, sortParams, str, num, writeLog } from '../utils.js';
import { memoryUpload, upload } from '../upload.js';
import { assetRows } from './reports.js';
import { sendExcel } from '../excel.js';

const r = Router();

const STATUSES = ['AVAILABLE', 'ASSIGNED', 'UNDER_REPAIR', 'DAMAGED', 'LOST', 'RETIRED', 'DISPOSED'] as const;
const CONDITIONS = ['NEW', 'GOOD', 'FAIR', 'DAMAGED'] as const;

const opt = <T extends z.ZodTypeAny>(s: T) => s.optional().nullable();
const body = z.object({
  name: z.string().min(2),
  categoryId: z.coerce.number().int(),
  brand: opt(z.string()).transform((v) => v || null),
  model: opt(z.string()).transform((v) => v || null),
  serialNumber: opt(z.string()).transform((v) => v?.trim() || null),
  purchaseDate: opt(z.string()).transform((v) => (v ? new Date(v) : null)),
  purchaseCost: opt(z.coerce.number().min(0)).transform((v) => v ?? null),
  warrantyExpiry: opt(z.string()).transform((v) => (v ? new Date(v) : null)),
  vendor: opt(z.string()).transform((v) => v || null),
  description: opt(z.string()).transform((v) => v || null),
  condition: z.enum(CONDITIONS).default('NEW'),
});
type AssetInput = z.infer<typeof body>;

/** Create an asset + permanent QR token + sequential Asset ID. Used by single create and Excel import. */
async function createAsset(tx: Tx, d: AssetInput, userId: number) {
  // Atomic counter per category: row lock guarantees two simultaneous creates never get the same number.
  const cat = await tx.assetCategory.update({ where: { id: d.categoryId }, data: { nextSeq: { increment: 1 } } });
  const assetCode = `${cat.prefix}-${String(cat.nextSeq - 1).padStart(4, '0')}`;
  const asset = await tx.asset.create({ data: { ...d, assetCode, qrToken: newToken(), createdById: userId, updatedById: userId } });
  await writeLog(tx, { assetId: asset.id, action: 'ASSET_CREATED', newStatus: 'AVAILABLE', condition: asset.condition, performedById: userId, remarks: 'Asset added to inventory' });
  return asset;
}

const listWhere = (q: Record<string, unknown>): Prisma.AssetWhereInput => {
  const s = str(q.q);
  return {
    ...(str(q.ids) ? { id: { in: str(q.ids)!.split(',').map(Number).filter(Boolean) } } : { isArchived: q.archived === '1' }),
    ...(s ? { OR: [{ assetCode: { contains: s, mode: 'insensitive' as const } }, { serialNumber: { contains: s, mode: 'insensitive' as const } }, { name: { contains: s, mode: 'insensitive' as const } }, { brand: { contains: s, mode: 'insensitive' as const } }] } : {}),
    ...(num(q.categoryId) ? { categoryId: num(q.categoryId) } : {}),
    ...(STATUSES.includes(q.status as any) ? { status: q.status as any } : {}),
    ...(CONDITIONS.includes(q.condition as any) ? { condition: q.condition as any } : {}),
  };
};

const withHolder = <T extends { assignments: { employee: unknown; id: number; assignedAt: Date; expectedReturn: Date | null }[] }>(a: T) => {
  const { assignments, ...rest } = a;
  return { ...rest, currentAssignment: assignments[0] ?? null };
};
const holderInclude = {
  category: true,
  assignments: { where: { status: 'ACTIVE' as const }, take: 1, include: { employee: { select: { id: true, empCode: true, name: true, status: true, department: { select: { name: true } } } } } },
};

r.get('/export', async (req, res) => {
  const { columns, rows } = await assetRows(listWhere(req.query));
  await sendExcel(res, 'assets', columns, rows);
});

r.get('/import-template', async (_req, res) => {
  await sendExcel(res, 'asset-import-template',
    ['Name', 'Category', 'Brand', 'Model', 'SerialNumber', 'PurchaseDate', 'PurchaseCost', 'WarrantyExpiry', 'Vendor', 'Condition'].map((k) => ({ key: k, label: k })),
    [{ Name: 'Dell Latitude 5440', Category: 'Laptop', Brand: 'Dell', Model: 'Latitude 5440', SerialNumber: 'DELL123456', PurchaseDate: '2025-01-10', PurchaseCost: 78000, WarrantyExpiry: '2028-01-10', Vendor: 'Dell India', Condition: 'NEW' }]);
});

// Bulk import. Every row runs in one transaction: either all assets are created or none.
r.post('/import', requirePerm('assets:write'), memoryUpload.single('file'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Upload an .xlsx file');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(req.file.buffer as any);
  const ws = wb.worksheets[0];
  if (!ws) throw new HttpError(400, 'The workbook is empty');
  const headers = (ws.getRow(1).values as any[]).map((v) => String(v ?? '').trim());
  const col = (name: string) => headers.indexOf(name);
  for (const h of ['Name', 'Category']) if (col(h) < 1) throw new HttpError(400, `Missing column "${h}". Download the template.`);

  const cats = await prisma.assetCategory.findMany();
  const catByName = new Map(cats.map((c) => [c.name.toLowerCase(), c.id]));
  const cell = (row: ExcelJS.Row, name: string) => {
    const v = col(name) > 0 ? row.getCell(col(name)).value : null;
    if (v === null || v === undefined || v === '') return undefined;
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === 'object' && 'text' in (v as any)) return String((v as any).text);
    return String(v).trim();
  };

  const parsed: AssetInput[] = [];
  const errors: { row: number; message: string }[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const categoryId = catByName.get((cell(row, 'Category') ?? '').toLowerCase());
    if (!categoryId) return void errors.push({ row: n, message: `Unknown category "${cell(row, 'Category') ?? ''}"` });
    const cond = (cell(row, 'Condition') ?? 'NEW').toUpperCase();
    const result = body.safeParse({
      name: cell(row, 'Name'), categoryId, brand: cell(row, 'Brand'), model: cell(row, 'Model'), serialNumber: cell(row, 'SerialNumber'),
      purchaseDate: cell(row, 'PurchaseDate'), purchaseCost: cell(row, 'PurchaseCost'), warrantyExpiry: cell(row, 'WarrantyExpiry'),
      vendor: cell(row, 'Vendor'), condition: CONDITIONS.includes(cond as any) ? cond : 'NEW',
    });
    if (!result.success) errors.push({ row: n, message: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
    else parsed.push(result.data);
  });
  // duplicate serials inside the file / already in the DB
  const serials = parsed.map((p) => p.serialNumber).filter(Boolean) as string[];
  const dupInFile = serials.filter((s, i) => serials.indexOf(s) !== i);
  if (dupInFile.length) errors.push({ row: 0, message: `Duplicate serial numbers in file: ${[...new Set(dupInFile)].join(', ')}` });
  const existing = serials.length ? await prisma.asset.findMany({ where: { serialNumber: { in: serials } }, select: { serialNumber: true } }) : [];
  if (existing.length) errors.push({ row: 0, message: `Serial numbers already in system: ${existing.map((e) => e.serialNumber).join(', ')}` });
  if (errors.length) { res.status(400).json({ message: 'Import failed, nothing was saved', errors }); return; }
  if (!parsed.length) throw new HttpError(400, 'No data rows found');

  const created = await prisma.$transaction(async (tx) => {
    const out = [];
    for (const d of parsed) out.push(await createAsset(tx, d, req.user!.id));
    return out;
  }, { timeout: 60_000 });
  res.status(201).json({ imported: created.length, assetCodes: created.map((a) => a.assetCode) });
});

// Authenticated QR resolution. The QR itself only holds the opaque token, never data.
r.get('/scan/:token', async (req, res) => {
  const asset = await prisma.asset.findUnique({ where: { qrToken: String(req.params.token) }, include: holderInclude });
  if (!asset) throw new HttpError(404, 'This QR code does not match any asset');
  res.json(withHolder(asset));
});

r.get('/lookup', async (req, res) => {
  const s = str(req.query.q);
  const status = STATUSES.includes(req.query.status as any) ? (req.query.status as any) : undefined;
  res.json(await prisma.asset.findMany({
    where: { isArchived: false, ...(status ? { status } : {}), ...(s ? { OR: [{ assetCode: { contains: s, mode: 'insensitive' as const } }, { serialNumber: { contains: s, mode: 'insensitive' as const } }, { name: { contains: s, mode: 'insensitive' as const } }] } : {}) },
    select: { id: true, assetCode: true, name: true, serialNumber: true, status: true, condition: true, category: { select: { name: true } } },
    orderBy: { assetCode: 'asc' }, take: 25,
  }));
});

r.get('/', async (req, res) => {
  const { page, pageSize, skip, take } = pageParams(req);
  const where = listWhere(req.query);
  const [total, data] = await Promise.all([
    prisma.asset.count({ where }),
    prisma.asset.findMany({ where, skip, take, include: holderInclude, orderBy: sortParams(req, ['assetCode', 'name', 'status', 'condition', 'purchaseDate', 'createdAt'], 'createdAt') }),
  ]);
  res.json({ data: data.map(withHolder), total, page, pageSize });
});

r.post('/', requirePerm('assets:write'), async (req, res) => {
  const d = body.parse(req.body);
  const asset = await prisma.$transaction((tx) => createAsset(tx, d, req.user!.id));
  res.status(201).json(asset);
});

r.get('/:id', async (req, res) => {
  const asset = await prisma.asset.findUnique({ where: { id: idParam(req) }, include: holderInclude });
  if (!asset) throw new HttpError(404, 'Asset not found');
  res.json(withHolder(asset));
});

r.put('/:id', requirePerm('assets:write'), async (req, res) => {
  const id = idParam(req);
  const d = body.parse(req.body);
  const asset = await prisma.$transaction(async (tx) => {
    const before = await tx.asset.findUnique({ where: { id } });
    if (!before) throw new HttpError(404, 'Asset not found');
    if (before.categoryId !== d.categoryId) throw new HttpError(409, 'Category cannot change because the Asset ID is based on it');
    // Status is managed by workflows (assign / return / maintenance), never by the edit form.
    const updated = await tx.asset.update({ where: { id }, data: { ...d, updatedById: req.user!.id } });
    await writeLog(tx, { assetId: id, action: 'ASSET_UPDATED', prevStatus: before.status, newStatus: before.status, condition: updated.condition, performedById: req.user!.id, remarks: 'Asset details edited' });
    return updated;
  });
  res.json(asset);
});

// Manual status moves that are not part of assign/return/repair: damaged, lost, retired, disposed, found.
r.post('/:id/status', requirePerm('assets:write'), async (req, res) => {
  const id = idParam(req);
  const d = z.object({ status: z.enum(['DAMAGED', 'LOST', 'RETIRED', 'DISPOSED', 'AVAILABLE']), remarks: z.string().min(3, 'Remarks are required') }).parse(req.body);
  const asset = await prisma.$transaction(async (tx) => {
    const a = await tx.asset.findUnique({ where: { id } });
    if (!a) throw new HttpError(404, 'Asset not found');
    if (a.status === 'ASSIGNED') throw new HttpError(409, 'Asset is assigned. Process a return first.');
    if (a.status === 'UNDER_REPAIR') throw new HttpError(409, 'Asset is under repair. Complete the repair in Maintenance.');
    if (a.status === d.status) throw new HttpError(409, `Asset is already ${d.status.toLowerCase()}`);
    if (d.status === 'AVAILABLE' && a.status !== 'LOST') throw new HttpError(409, 'Only a lost asset that was found can be restored here');
    const condition: AssetCondition | undefined = d.status === 'DAMAGED' ? 'DAMAGED' : undefined;
    const updated = await tx.asset.update({ where: { id }, data: { status: d.status, ...(condition ? { condition } : {}), updatedById: req.user!.id } });
    const action = ({ DAMAGED: 'MARKED_DAMAGED', LOST: 'MARKED_LOST', RETIRED: 'RETIRED', DISPOSED: 'DISPOSED', AVAILABLE: 'ASSET_UPDATED' } as const)[d.status];
    await writeLog(tx, { assetId: id, action, prevStatus: a.status, newStatus: d.status, condition: updated.condition, performedById: req.user!.id, remarks: d.remarks });
    return updated;
  });
  res.json(asset);
});

// Assets with history are never hard-deleted: archive hides them from lists and assignment.
r.delete('/:id', requirePerm('assets:write'), async (req, res) => {
  const id = idParam(req);
  const a = await prisma.asset.findUnique({ where: { id } });
  if (!a) throw new HttpError(404, 'Asset not found');
  if (a.status === 'ASSIGNED') throw new HttpError(409, 'Return the asset before archiving it');
  await prisma.asset.update({ where: { id }, data: { isArchived: true, updatedById: req.user!.id } });
  res.json({ ok: true, archived: true });
});
r.post('/:id/restore', requirePerm('assets:write'), async (req, res) => {
  await prisma.asset.update({ where: { id: idParam(req) }, data: { isArchived: false, updatedById: req.user!.id } });
  res.json({ ok: true });
});

r.post('/:id/image', requirePerm('assets:write'), ...upload.single('image'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose an image');
  res.json(await prisma.asset.update({ where: { id: idParam(req) }, data: { image: req.file.filename, updatedById: req.user!.id } }));
});

export const logInclude = {
  employee: { select: { id: true, empCode: true, name: true } },
  performedBy: { select: { id: true, name: true } },
  asset: { select: { id: true, assetCode: true, name: true } },
} as const;

r.get('/:id/history', async (req, res) => {
  res.json(await prisma.assetLog.findMany({ where: { assetId: idParam(req) }, include: logInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }));
});

export default r;
