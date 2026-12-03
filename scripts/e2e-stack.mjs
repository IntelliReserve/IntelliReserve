/**
 * Self-contained stack for end-to-end tests (used by CI and by `E2E_START_STACK=1`).
 *
 *   1. starts a throwaway single-node MongoDB replica set (mongodb-memory-server, in RAM)
 *   2. seeds it with the deterministic demo dataset
 *   3. serves the built web app and the API from one process on E2E_PORT (default 4190)
 *
 * Nothing touches the developer database on port 27117. The web app must be built first
 * (`npm run build -w @intellireserve/web`); this script builds it if dist/ is missing.
 * Stop with Ctrl+C (Playwright sends SIGTERM when the run finishes).
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.E2E_PORT ?? 4190);
const origin = `http://localhost:${port}`;
const isWindows = process.platform === 'win32';
const children = new Set();

function run(command, args, env, { wait = true } = {}) {
  const child = spawn(command, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: 'inherit',
    shell: isWindows,
  });
  children.add(child);
  child.on('exit', () => children.delete(child));
  if (!wait) return child;
  return new Promise((ok, fail) =>
    child.on('exit', (code) =>
      code === 0 ? ok() : fail(new Error(`${command} ${args.join(' ')} exited with ${code}`)),
    ),
  );
}

const replSet = await MongoMemoryReplSet.create({
  replSet: { name: 'rs0', count: 1, storageEngine: 'wiredTiger' },
});
const uri = replSet.getUri('intellireserve_e2e');

async function shutdown(code = 0) {
  for (const child of children) child.kill('SIGTERM');
  await replSet.stop().catch(() => undefined);
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

const env = {
  NODE_ENV: 'development',
  PORT: String(port),
  MONGODB_URI: uri,
  SESSION_SECRET: 'e2e-only-session-secret-not-used-anywhere-else',
  CORS_ORIGINS: `${origin},http://127.0.0.1:${port}`,
  LOG_LEVEL: 'warn',
  BCRYPT_ROUNDS: '4',
  LOGIN_RATE_LIMIT: '1000',
  DEMO_READ_ONLY: 'false',
  SERVE_WEB: 'true',
  LIFECYCLE_SWEEP: 'false',
};

try {
  if (!existsSync(resolve(root, 'apps/web/dist/index.html'))) {
    await run('npm', ['run', 'build', '-w', '@intellireserve/web'], {});
  }
  await run('npx', ['tsx', 'apps/api/src/seed/run.ts', '--force'], env);
  const api = run('npx', ['tsx', 'apps/api/src/server.ts'], env, { wait: false });
  api.on('exit', (code) => shutdown(code ?? 1));
  console.log(`\nE2E stack: ${origin} (database ${uri})\n`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  await shutdown(1);
}
