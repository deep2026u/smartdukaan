import mongoose from 'mongoose';

let supported = null;

/**
 * Runs work(session) in a MongoDB transaction so a bill, its stock and its Udhaar entry
 * are saved together or not at all. Atlas always supports this. A standalone local mongod
 * does not, so there the work runs without a transaction (session is null).
 */
export async function runInTransaction(work) {
  if (supported === null) {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    supported = Boolean(hello.setName || hello.msg === 'isdbgrid');
  }
  if (!supported) return work(null);

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
