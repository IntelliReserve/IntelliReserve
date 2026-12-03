import type { TestProject } from 'vitest/node';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let replSet: MongoMemoryReplSet | undefined;

/**
 * Starts a real single-node MongoDB replica set (transactions require one) for the
 * integration suite. Set TEST_MONGODB_URI to use an existing replica set instead.
 */
export async function setup(project: TestProject) {
  let uri = process.env.TEST_MONGODB_URI;
  if (!uri) {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    uri = replSet.getUri();
  }
  project.provide('mongoUri', uri);
}

export async function teardown() {
  await replSet?.stop();
}

declare module 'vitest' {
  export interface ProvidedContext {
    mongoUri: string;
  }
}
