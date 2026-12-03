import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import MongoStore from 'connect-mongo';
import cors from 'cors';
import express, { type Express } from 'express';
import session from 'express-session';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { randomUUID } from 'node:crypto';
import type { Env } from './config/env.js';
import { logger } from './lib/logger.js';
import { csrfProtection } from './middleware/csrf.js';
import { demoReadOnly } from './middleware/demo.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { analyticsRouter } from './modules/analytics/routes.js';
import { auditRouter } from './modules/audit/routes.js';
import { createAuthRouter } from './modules/auth/routes.js';
import { SESSION_COLLECTION } from './modules/auth/sessions.js';
import { availabilityRouter } from './modules/availability/routes.js';
import { bookingsRouter } from './modules/bookings/routes.js';
import { catalogRouter } from './modules/catalog/routes.js';
import { dashboardRouter } from './modules/dashboard/routes.js';
import { maintenanceRouter } from './modules/maintenance/routes.js';
import { notificationsRouter } from './modules/notifications/routes.js';
import { resourcesRouter } from './modules/resources/routes.js';
import { usersRouter } from './modules/users/routes.js';
import { buildOpenApiDocument } from './openapi.js';

export const SESSION_COOKIE = 'ir.sid';

type MongoStoreClient = NonNullable<Parameters<typeof MongoStore.create>[0]['client']>;

export function createApp(env: Env): Express {
  const app = express();
  app.locals.demoReadOnly = env.DEMO_READ_ONLY;
  app.disable('x-powered-by');
  // Needed so req.ip and req.protocol (and therefore Secure cookies) are correct behind Render's proxy.
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          // Only force HTTPS where the deployment actually terminates TLS.
          upgradeInsecureRequests: env.cookieSecure ? [] : null,
        },
      },
      strictTransportSecurity: env.cookieSecure ? { maxAge: 15_552_000, includeSubDomains: true } : false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    }),
  );
  app.use(
    '/api',
    cors({
      origin: env.corsOrigins,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'X-IntelliReserve-CSRF', 'Idempotency-Key', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id', 'Idempotent-Replayed'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', async (_req, res) => {
    const connected = mongoose.connection.readyState === 1;
    let dbOk = false;
    if (connected) {
      try {
        await mongoose.connection.db!.admin().ping();
        dbOk = true;
      } catch {
        dbOk = false;
      }
    }
    res.status(dbOk ? 200 : 503).json({
      data: { status: dbOk ? 'ok' : 'degraded', database: dbOk ? 'up' : 'down', uptimeSeconds: Math.round(process.uptime()), demoReadOnly: env.DEMO_READ_ONLY },
    });
  });

  if (env.ENABLE_API_DOCS) {
    const doc = buildOpenApiDocument();
    app.get('/api/openapi.json', (_req, res) => res.json(doc));
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(doc, { customSiteTitle: 'IntelliReserve API' }));
  }

  app.use(
    '/api',
    session({
      name: SESSION_COOKIE,
      secret: env.SESSION_SECRET,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      store: MongoStore.create({
        // Reuse Mongoose's connection pool. connect-mongo is typed against a different
        // patch release of the MongoDB driver; the client API it uses is identical.
        client: mongoose.connection.getClient() as unknown as MongoStoreClient,
        dbName: mongoose.connection.name,
        collectionName: SESSION_COLLECTION,
        stringify: false,
        ttl: env.SESSION_TTL_HOURS * 3600,
        autoRemove: 'native',
      }),
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.cookieSecure,
        maxAge: env.SESSION_TTL_HOURS * 3600 * 1000,
        path: '/',
      },
    }),
  );

  app.use('/api', csrfProtection(env.corsOrigins));
  app.use('/api', demoReadOnly(env.DEMO_READ_ONLY));

  app.use('/api/auth', createAuthRouter({ loginLimit: env.LOGIN_RATE_LIMIT, demoReadOnly: env.DEMO_READ_ONLY }));
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/catalog', catalogRouter);
  app.use('/api/resources', resourcesRouter);
  app.use('/api/availability', availabilityRouter);
  app.use('/api/bookings', bookingsRouter);
  app.use('/api/maintenance', maintenanceRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/audit-logs', auditRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api', notFoundHandler);

  if (env.SERVE_WEB) {
    const here = dirname(fileURLToPath(import.meta.url));
    const webDist = resolve(here, '../../web/dist');
    if (existsSync(webDist)) {
      app.use(express.static(webDist, { index: false, maxAge: '1h' }));
      app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(resolve(webDist, 'index.html')));
    } else {
      logger.warn({ webDist }, 'SERVE_WEB is set but the web build was not found');
    }
  }

  app.use(errorHandler);
  return app;
}
