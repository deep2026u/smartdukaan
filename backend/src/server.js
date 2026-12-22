import 'dotenv/config';
import http from 'http';
import { Server as SocketServer } from 'socket.io';
import { connectDB } from './config/db.js';
import { getJwtSecret } from './config/env.js';
import { authenticateToken } from './middleware/auth.js';
import { createApp, getAllowedOrigins } from './app.js';

getJwtSecret(); // stop here if production has no proper signing key

const originConfig = getAllowedOrigins();
const server = http.createServer();

const io = new SocketServer(server, {
  cors: { origin: originConfig, credentials: true },
});

// A socket only ever joins the room of the shop its own token belongs to
io.use(async (socket, next) => {
  try {
    const { user } = await authenticateToken(String(socket.handshake.auth?.token || ''));
    if (!user) return next(new Error('Authentication required'));
    socket.data.businessId = user.businessId;
    next();
  } catch (err) {
    next(err);
  }
});

io.on('connection', (socket) => {
  socket.join(socket.data.businessId);
});

const app = createApp(io);
server.on('request', app);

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
