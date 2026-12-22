import dns from 'dns';
import mongoose from 'mongoose';

let connectPromise = null;

async function connect(uri) {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  } catch (err) {
    // Fallback to public DNS when local ISP/router blocks SRV lookups
    if (!String(err?.message || '').includes('querySrv')) throw err;
    dns.setServers(['8.8.8.8', '1.1.1.1']);
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  }
  console.log(`MongoDB connected: ${mongoose.connection.host}`);
  return mongoose.connection;
}

export async function connectDB() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  if (!connectPromise) {
    const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/smartdukaan';
    mongoose.set('strictQuery', true);
    // Cleared once settled, so a failed attempt can be retried by the next request
    connectPromise = connect(uri).finally(() => {
      connectPromise = null;
    });
  }
  return connectPromise;
}
