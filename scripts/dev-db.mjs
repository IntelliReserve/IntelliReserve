/**
 * Starts a single-node MongoDB replica set for local development without Docker.
 *
 * MongoDB transactions require a replica set, so a plain `mongod` is not enough.
 * This uses mongodb-memory-server to download a pinned mongod binary into
 * node_modules/.cache (project-local) and runs it with on-disk storage in .data/mongo,
 * so data survives restarts. Stop it with Ctrl+C.
 *
 * If you have Docker, `docker compose up -d mongo` is an equivalent alternative.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const port = Number(process.env.DEV_DB_PORT ?? 27117);
const dbPath = resolve(process.cwd(), '.data', 'mongo');
mkdirSync(dbPath, { recursive: true });

const replSet = await MongoMemoryReplSet.create({
  replSet: { name: 'rs0', count: 1, storageEngine: 'wiredTiger' },
  instanceOpts: [{ port, dbPath, ip: '127.0.0.1' }],
});

const uri = `mongodb://127.0.0.1:${port}/intellireserve?replicaSet=rs0`;
console.log(`\nMongoDB replica set ready.\n  MONGODB_URI=${uri}\n  data directory: ${dbPath}\n`);

const shutdown = async () => {
  console.log('Stopping MongoDB…');
  await replSet.stop({ doCleanup: false, force: false });
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
