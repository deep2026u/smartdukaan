import 'dotenv/config';
import http from 'http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { Server as SocketServer } from 'socket.io';
import { connectDB } from './config/db.js';
import { errorHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/authRoutes.js';
import shopRoutes from './routes/shopRoutes.js';
import productRoutes from './routes/productRoutes.js';
import billRoutes from './routes/billRoutes.js';
import customerRoutes from './routes/customerRoutes.js';
import staffRoutes from './routes/staffRoutes.js';
import subscriptionRoutes from './routes/subscriptionRoutes.js';
import inventoryRoutes from './routes/inventoryRoutes.js';

const app = express();
const server = http.createServer(app);

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:8085')
  .split(',')
  .map((s) => s.trim());

const io = new SocketServer(server, {
  cors: { origin: allowedOrigins, credentials: true },
});

io.on('connection', (socket) => {
  socket.on('join:shop', (businessId) => {
    if (businessId) socket.join(businessId);
  });
});

app.use(helmet());
app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(express.json({ limit: '5mb' }));

// Attach Socket.IO instance for real-time counter sync events
app.use((req, _res, next) => {
  req.io = io;
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'smartdukaan-backend', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/shop', shopRoutes);
app.use('/api/products', productRoutes);
app.use('/api/bills', billRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/subscription', subscriptionRoutes);
app.use('/api/inventory', inventoryRoutes);

app.use(errorHandler);

const PORT = Number(process.env.PORT || 5000);

connectDB()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`SmartDukaan API running on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to connect MongoDB:', err.message);
    process.exit(1);
  });
