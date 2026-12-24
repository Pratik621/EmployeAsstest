import { randomBytes } from 'node:crypto';
import type { RequestHandler } from 'express';
import multer from 'multer';
import { createClient } from '@supabase/supabase-js';
import { config } from './config.js';
import { HttpError } from './middleware.js';

/**
 * Uploads go to a PRIVATE Supabase Storage bucket (serverless hosts have no permanent disk).
 * Files are only readable through GET /api/files/:name, which requires login.
 */
const BUCKET = 'uploads';
const EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };

const storage = createClient(config.SUPABASE_URL, config.SUPABASE_SECRET_KEY, { auth: { persistSession: false } }).storage;

let bucketReady: Promise<void> | null = null;
const ensureBucket = () =>
  (bucketReady ??= (async () => {
    const { error } = await storage.createBucket(BUCKET, { public: false, fileSizeLimit: 3 * 1024 * 1024 });
    if (error && !/already exists|duplicate/i.test(error.message)) {
      bucketReady = null;
      throw new HttpError(500, `Storage is not available: ${error.message}`);
    }
  })());

const memory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 4 },
  fileFilter: (_req, file, cb) =>
    EXT[file.mimetype] ? cb(null, true) : cb(new HttpError(400, 'Only PNG, JPG or WEBP images are allowed')),
});

// After multer, push each file to storage with a random name and expose it as file.filename.
const persist: RequestHandler = async (req, _res, next) => {
  try {
    const files = [...(req.file ? [req.file] : []), ...(Array.isArray(req.files) ? req.files : [])];
    if (!files.length) return next();
    await ensureBucket();
    for (const f of files) {
      const name = randomBytes(16).toString('hex') + EXT[f.mimetype];
      const { error } = await storage.from(BUCKET).upload(name, f.buffer, { contentType: f.mimetype });
      if (error) throw new HttpError(500, `Upload failed: ${error.message}`);
      f.filename = name;
    }
    next();
  } catch (e) {
    next(e);
  }
};

export const upload = {
  single: (field: string): RequestHandler[] => [memory.single(field), persist],
  array: (field: string, max: number): RequestHandler[] => [memory.array(field, max), persist],
};

export const memoryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

export async function readUpload(name: string) {
  const { data, error } = await storage.from(BUCKET).download(name);
  if (error || !data) return null;
  return { buffer: Buffer.from(await data.arrayBuffer()), type: data.type || 'application/octet-stream' };
}
