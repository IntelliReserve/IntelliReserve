import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';

let rounds = 12;
let dummyHash: Promise<string> | null = null;

export function setBcryptRounds(value: number) {
  rounds = value;
  dummyHash = null;
}

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, rounds);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * Compare against a throwaway hash with the same cost factor when the email is
 * unknown, so response timing does not reveal which accounts exist.
 */
export async function burnPasswordCheck(plain: string) {
  dummyHash ??= bcrypt.hash(randomBytes(16).toString('hex'), rounds);
  await bcrypt.compare(plain, await dummyHash);
}
