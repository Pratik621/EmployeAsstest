// Vercel serverless entry: the whole Express API runs as one function at /api/*.
// backend/dist is produced by the build step (prisma generate + tsc).
import { createApp } from '../backend/dist/app.js';

export default createApp();
