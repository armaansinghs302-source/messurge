import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { prisma } from './config/prisma.js';
import { openApiSpec } from './docs/openapi.js';
import { errorHandler } from './middleware/errorHandler.js';
import { generalRateLimiter } from './middleware/rateLimit.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { campaignsRouter } from './modules/campaigns/campaigns.routes.js';
import { discoveryRouter } from './modules/discovery/discovery.routes.js';
import { instagramRouter } from './modules/instagram/instagram.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { packagesRouter } from './modules/packages/packages.routes.js';
import { paymentsRouter } from './modules/payments/payments.routes.js';
import { referralsRouter } from './modules/referrals/referrals.routes.js';
import { rewardsRouter } from './modules/rewards/rewards.routes.js';
import { supportRouter } from './modules/support/support.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { walletRouter } from './modules/wallet/wallet.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());

  const allowedOrigins = env.ADMIN_CORS_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin) || env.NODE_ENV === 'development' || env.NODE_ENV === 'test') {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
    }),
  );

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    }),
  );

  app.use(generalRateLimiter);

  // Health & Readiness endpoints (root /health for platform probes + /api/v1/health for mobile/web clients)
  const healthHandler = async (_req: express.Request, res: express.Response) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return res.json({
        success: true,
        data: {
          status: 'healthy',
          service: 'messurge-backend',
          version: '1.0.0',
          environment: env.NODE_ENV,
          database: 'connected',
          timestamp: new Date().toISOString(),
        },
      });
    } catch {
      return res.status(503).json({
        success: false,
        data: {
          status: 'degraded',
          service: 'messurge-backend',
          database: 'unreachable',
          timestamp: new Date().toISOString(),
        },
      });
    }
  };
  app.get('/health', healthHandler);
  app.get('/api/v1/health', healthHandler);

  // Swagger / OpenAPI docs
  app.get('/api/v1/openapi.json', (_req, res) => res.json(openApiSpec));
  app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Public & Customer API v1 routes
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', usersRouter);
  app.use('/api/v1/instagram-accounts', instagramRouter);
  app.use('/api/v1/wallet', walletRouter);
  app.use('/api/v1/discovery', discoveryRouter);
  app.use('/api/v1/rewards', rewardsRouter);
  app.use('/api/v1/packages', packagesRouter);
  app.use('/api/v1/campaigns', campaignsRouter);
  app.use('/api/v1/payments', paymentsRouter);
  app.use('/api/v1/referrals', referralsRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/support', supportRouter);

  // Strictly isolated Admin API v1 routes
  app.use('/api/v1/admin', adminRouter);

  // Legal / Public static summaries
  app.get('/api/v1/legal/privacy-policy', (_req, res) => {
    res.json({
      success: true,
      data: {
        title: 'MESSURGE Privacy & Data Isolation Policy',
        updatedAt: '2026-12-27',
        summary:
          'MESSURGE never requests Instagram passwords, never automates follows, and enforces strict server-side ownership isolation on all wallets, transactions, payments, and private profile records.',
      },
    });
  });

  app.get('/api/v1/legal/terms', (_req, res) => {
    res.json({
      success: true,
      data: {
        title: 'MESSURGE Terms of Service',
        updatedAt: '2026-12-27',
        summary:
          'MESSURGE provides legitimate profile discovery and exposure campaigns. Following profiles is always voluntary and unrewarded. No follower count guarantees are offered.',
      },
    });
  });

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Endpoint not found' },
    });
  });

  app.use(errorHandler);

  return app;
}
