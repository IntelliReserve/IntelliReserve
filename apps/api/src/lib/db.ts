import mongoose, { type ClientSession } from 'mongoose';
import { logger } from './logger.js';

mongoose.set('strictQuery', true);
// Never build indexes implicitly in production; `syncIndexes()` is run explicitly.
mongoose.set('autoIndex', false);

export async function connectDatabase(uri: string): Promise<typeof mongoose> {
  const conn = await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 20,
  });
  logger.info({ db: conn.connection.name }, 'MongoDB connected');
  return conn;
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}

/** Create or update every collection's indexes to match the schema definitions. */
export async function syncAllIndexes(): Promise<void> {
  for (const model of Object.values(mongoose.models)) {
    await model.createCollection().catch(() => undefined);
    await model.syncIndexes();
  }
}

/**
 * Run `work` inside a MongoDB multi-document transaction.
 *
 * The driver's `withTransaction` retries the whole callback when MongoDB labels an
 * error `TransientTransactionError` (e.g. a write conflict with a concurrent
 * transaction) and retries the commit on `UnknownTransactionCommitResult`. Any
 * other error — including our own AppErrors and duplicate-key errors — aborts the
 * transaction and propagates, so no partial writes are ever committed.
 *
 * `work` must be safe to run more than once and must pass `session` to every
 * database operation.
 */
export async function withTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result: T | undefined;
    let attempts = 0;
    await session.withTransaction(
      async () => {
        attempts += 1;
        result = await work(session);
      },
      {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary',
      },
    );
    if (attempts > 1) logger.debug({ attempts }, 'transaction retried');
    return result as T;
  } finally {
    await session.endSession();
  }
}
