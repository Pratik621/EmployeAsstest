import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { HttpError, requirePerm } from '../middleware.js';
import { idParam, pageParams, str, num } from '../utils.js';
import { returnAsset } from '../services/transactions.js';
import { upload } from '../upload.js';

const r = Router();

const include = {
  asset: { select: { id: true, assetCode: true, name: true } },
  employee: { select: { id: true, empCode: true, name: true } },
  receivedBy: { select: { name: true } },
  assignment: { select: { assignedAt: true } },
} as const;

// multipart/form-data: fields + optional images[]
r.post('/', requirePerm('returns:write'), ...upload.array('images', 4), async (req, res) => {
  const d = z.object({
    assignmentId: z.coerce.number().int(),
    returnedAt: z.string().min(1).transform((s) => new Date(s)),
    outcome: z.enum(['GOOD', 'FAIR', 'DAMAGED', 'NEEDS_REPAIR', 'LOST']),
    remarks: z.string().optional().transform((v) => v || null),
  }).parse(req.body);
  if ((d.outcome === 'DAMAGED' || d.outcome === 'LOST' || d.outcome === 'NEEDS_REPAIR') && !d.remarks)
    throw new HttpError(400, 'Remarks are required when an asset is damaged, lost or needs repair');
  const images = ((req.files as Express.Multer.File[]) ?? []).map((f) => f.filename);
  const out = await returnAsset(d.assignmentId, { returnedAt: d.returnedAt, outcome: d.outcome, remarks: d.remarks, images }, req.user!.id);
  res.status(201).json(await prisma.assetReturn.findUnique({ where: { assignmentId: d.assignmentId }, include }));
  void out;
});

r.get('/', async (req, res) => {
  const { page, pageSize, skip, take } = pageParams(req);
  const s = str(req.query.q);
  const where = {
    ...(num(req.query.employeeId) ? { employeeId: num(req.query.employeeId) } : {}),
    ...(num(req.query.assetId) ? { assetId: num(req.query.assetId) } : {}),
    ...(s ? { OR: [{ asset: { assetCode: { contains: s, mode: 'insensitive' as const } } }, { employee: { name: { contains: s, mode: 'insensitive' as const } } }] } : {}),
  };
  const [total, data] = await Promise.all([
    prisma.assetReturn.count({ where }),
    prisma.assetReturn.findMany({ where, include, skip, take, orderBy: { returnedAt: 'desc' } }),
  ]);
  res.json({ data, total, page, pageSize });
});

r.get('/:id', async (req, res) => {
  const x = await prisma.assetReturn.findUnique({ where: { id: idParam(req) }, include });
  if (!x) throw new HttpError(404, 'Return not found');
  res.json(x);
});

export default r;
