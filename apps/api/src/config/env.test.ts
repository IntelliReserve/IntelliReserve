import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

describe('environment validation', () => {
  it('provides safe development defaults', () => {
    const env = loadEnv({});
    expect(env.PORT).toBe(4100);
    expect(env.cookieSecure).toBe(false);
    expect(env.corsOrigins).toContain('http://localhost:5180');
  });
  it('refuses to start in production with the default or a short secret', () => {
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow(/SESSION_SECRET/);
    expect(() => loadEnv({ NODE_ENV: 'production', SESSION_SECRET: 'short' })).toThrow(/SESSION_SECRET/);
  });
  it('enables secure cookies in production', () => {
    const env = loadEnv({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(48), CORS_ORIGINS: 'https://a.example, https://b.example' });
    expect(env.cookieSecure).toBe(true);
    expect(env.corsOrigins).toEqual(['https://a.example', 'https://b.example']);
  });
  it('rejects malformed values', () => {
    expect(() => loadEnv({ PORT: 'abc' })).toThrow(/PORT/);
    expect(() => loadEnv({ DEMO_READ_ONLY: 'maybe' })).toThrow(/DEMO_READ_ONLY/);
  });
});
