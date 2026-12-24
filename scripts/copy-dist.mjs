// Vercel looks for ./public by default: put the built frontend there.
import { cpSync, rmSync } from 'node:fs';
rmSync('public', { recursive: true, force: true });
cpSync('frontend/dist', 'public', { recursive: true });
console.log('frontend/dist -> public');
