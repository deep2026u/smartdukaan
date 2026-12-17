import 'dotenv/config';
import http from 'http';
import { Server as SocketServer } from 'socket.io';
import { connectDB } from './config/db.js';
import { createApp, getAllowedOrigins } from './app.js';

const originConfig = getAllowedOrigins();
const server = http.createServer();

const io = new SocketServer(server, {
  cors: { origin: originConfig, credentials: true },
});

io.on('connection', (socket) => {
  socket.on('join:shop', (businessId) => {
    if (businessId) socket.join(businessId);
  });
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
