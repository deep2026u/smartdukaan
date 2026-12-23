import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { connectDB } from './config/db.js';
import { getJwtSecret, isProduction } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/authRoutes.js';
import shopRoutes from './routes/shopRoutes.js';
import productRoutes from './routes/productRoutes.js';
import billRoutes from './routes/billRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import customerRoutes from './routes/customerRoutes.js';
import salaryRoutes from './routes/salaryRoutes.js';
import staffRoutes from './routes/staffRoutes.js';
import subscriptionRoutes from './routes/subscriptionRoutes.js';
import inventoryRoutes from './routes/inventoryRoutes.js';
import cashRoutes from './routes/cashRoutes.js';
import supportRoutes from './routes/supportRoutes.js';
import adminRoutes from './routes/adminRoutes.js';

export function getAllowedOrigins() {
  const raw = process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:8085';
  if (raw.trim() === '*') return true;
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

export function createApp(io = null) {
  const app = express();
  const originConfig = getAllowedOrigins();

  // Behind Vercel or a reverse proxy, req.ip must be the visitor and not the proxy
  if (isProduction()) app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cors({ origin: originConfig, credentials: true }));
  app.use(express.json({ limit: '5mb' }));

  app.use((req, _res, next) => {
    req.io = io;
    next();
  });

  app.get('/', (_req, res) => {
    res.json({ status: 'ok', service: 'smartdukaan-backend', timestamp: new Date().toISOString() });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'smartdukaan-backend', timestamp: new Date().toISOString() });
  });

  // Ensure MongoDB is connected in serverless environments (Vercel)
  app.use('/api', async (_req, _res, next) => {
    try {
      getJwtSecret(); // fail loudly when production is misconfigured
      await connectDB();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/shop', shopRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/bills', billRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/customers', customerRoutes);
  app.use('/api/staff', staffRoutes);
  app.use('/api/salary', salaryRoutes);
  app.use('/api/subscription', subscriptionRoutes);
  app.use('/api/inventory', inventoryRoutes);
  app.use('/api/cash', cashRoutes);
  app.use('/api/support', supportRoutes);
  app.use('/api/admin', adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

const app = createApp();
export default app;
