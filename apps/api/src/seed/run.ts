/**
 * CLI: npm run seed [-- --date=YYYY-MM-DD] [-- --force]
 *
 * Drops and recreates the configured database with deterministic synthetic data.
 * Refuses to run against a database that already contains non-demo users unless
 * --force is given, and refuses NODE_ENV=production without --force.
 */
import mongoose from 'mongoose';
import { loadEnv } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../lib/db.js';
import { setBcryptRounds } from '../modules/auth/password.js';
import { seedDatabase } from './seed.js';

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k!, v ?? 'true'];
  }),
);

async function main() {
  const env = loadEnv();
  const force = args.get('force') === 'true';
  if (env.NODE_ENV === 'production' && !force) {
    throw new Error('Refusing to seed with NODE_ENV=production. Pass --force if this is really a demo database.');
  }
  setBcryptRounds(env.BCRYPT_ROUNDS);
  await connectDatabase(env.MONGODB_URI);
  const realUsers = await mongoose.connection.db!.collection('users').countDocuments({ isDemo: { $ne: true } });
  if (realUsers > 0 && !force) {
    throw new Error(`The database contains ${realUsers} non-demo user(s). Pass --force to wipe it.`);
  }
  const started = Date.now();
  const summary = await seedDatabase({ referenceDate: args.get('date') });
  console.log(`\nSeeded synthetic demo data in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  console.log(`Reference date (IST): ${summary.referenceDate}; guided scenario date: ${summary.scenarioDate}`);
  console.table(summary.counts);
  console.log(`Demo accounts (password: ${summary.password}):`);
  console.table(summary.accounts);
  await disconnectDatabase();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await disconnectDatabase().catch(() => undefined);
  process.exit(1);
});
