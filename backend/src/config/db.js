import dns from 'dns';
import mongoose from 'mongoose';

let connectPromise = null;

export async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }
  if (connectPromise) {
    return connectPromise;
  }

  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/smartdukaan';
  mongoose.set('strictQuery', true);

  connectPromise = (async () => {
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
    } catch (err) {
      // Fallback to public DNS when local ISP/router blocks SRV lookups
      if (String(err?.message || '').includes('querySrv')) {
        dns.setServers(['8.8.8.8', '1.1.1.1']);
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
      } else {
        connectPromise = null;
        throw err;
      }
    }
    console.log(`MongoDB connected: ${mongoose.connection.host}`);
    return mongoose.connection;
  })();

  return connectPromise;
}
