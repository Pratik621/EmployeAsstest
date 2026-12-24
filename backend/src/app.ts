import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { config } from './config.js';
import { authenticate, errorHandler, HttpError, requirePerm } from './middleware.js';
import auth from './routes/auth.js';
import users from './routes/users.js';
import employees from './routes/employees.js';
import assets from './routes/assets.js';
import categories from './routes/categories.js';
import assignments from './routes/assignments.js';
import returns from './routes/returns.js';
import stock from './routes/stock.js';
import maintenance from './routes/maintenance.js';
import clearance from './routes/clearance.js';
import dashboard from './routes/dashboard.js';
import reports from './routes/reports.js';
import history from './routes/history.js';
import { roles, departments, settings, notifications, files } from './routes/misc.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: config.CLIENT_URL.split(','), credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', auth);

  // everything below needs a valid login; each router adds its own permission checks
  app.use('/api', authenticate);
  app.use('/api/dashboard', requirePerm('dashboard:read'), dashboard);
  app.use('/api/employees', requirePerm('employees:read'), employees);
  app.use('/api/departments', requirePerm('employees:read'), departments);
  app.use('/api/assets', requirePerm('assets:read'), assets);
  app.use('/api/categories', requirePerm('assets:read'), categories);
  app.use('/api/assignments', requirePerm('assignments:read'), assignments);
  app.use('/api/returns', requirePerm('assignments:read'), returns);
  app.use('/api/stock', requirePerm('stock:read'), stock);
  app.use('/api/history', requirePerm('history:read'), history);
  app.use('/api/maintenance', maintenance);
  app.use('/api/clearance', clearance);
  app.use('/api/reports', requirePerm('reports:read'), reports);
  app.use('/api/users', users);
  app.use('/api/roles', roles);
  app.use('/api/settings', settings);
  app.use('/api/notifications', notifications);
  app.use('/api/files', files);

  app.use('/api', (_req, _res) => { throw new HttpError(404, 'Route not found'); });
  app.use(errorHandler);
  return app;
}
