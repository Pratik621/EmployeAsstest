import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import multer from 'multer';
import { config } from './config.js';
import { HttpError } from './middleware.js';

export const uploadRoot = path.resolve(config.UPLOAD_DIR);
fs.mkdirSync(uploadRoot, { recursive: true });

const EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };

// Only images, random file names (never the user's), 3 MB cap.
export const upload = multer({
  storage: multer.diskStorage({
    destination: uploadRoot,
    filename: (_req, file, cb) => cb(null, randomBytes(16).toString('hex') + (EXT[file.mimetype] ?? '')),
  }),
  limits: { fileSize: 3 * 1024 * 1024, files: 4 },
  fileFilter: (_req, file, cb) =>
    EXT[file.mimetype] ? cb(null, true) : cb(new HttpError(400, 'Only PNG, JPG or WEBP images are allowed')),
});

export const memoryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
