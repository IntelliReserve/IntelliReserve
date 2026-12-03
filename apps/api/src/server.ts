import { loadEnv } from './config/env.js';
import { connectDatabase, disconnectDatabase, syncAllIndexes } from './lib/db.js';
import { createLogger, setLogger, logger } from './lib/logger.js';
import { createApp } from './app.js';
import { startLifecycleSweep } from './jobs/lifecycle.js';
import { setBcryptRounds } from './modules/auth/password.js';

async function main() {
  const env = loadEnv();
  setLogger(createLogger(env.LOG_LEVEL, env.NODE_ENV === 'development'));
  setBcryptRounds(env.BCRYPT_ROUNDS);

  await connectDatabase(env.MONGODB_URI);
  await syncAllIndexes();

  const app = createApp(env);
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV, demoReadOnly: env.DEMO_READ_ONLY }, 'IntelliReserve API listening');
  });
  const stopSweep = env.LIFECYCLE_SWEEP && !env.DEMO_READ_ONLY ? startLifecycleSweep() : () => undefined;

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    stopSweep();
    // Stop accepting connections, let in-flight requests finish, then close the DB.
    server.close(async () => {
      await disconnectDatabase().catch(() => undefined);
      logger.info('shutdown complete');
      process.exit(0);
    });
    server.closeIdleConnections();
    setTimeout(() => {
      logger.error('forced shutdown after timeout');
      process.exit(1);
    }, 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
