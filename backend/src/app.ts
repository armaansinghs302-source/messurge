import compression from 'compression';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { checkDatabaseHealth } from './config/db';
import { env } from './config/env';
import { redis } from './config/redis';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { globalApiLimiter } from './middleware/rateLimit';
import { adminRouter } from './modules/admin/admin.routes';
import { followTasksRouter } from './modules/followTasks/followTasks.routes';
import { authRouter } from './modules/auth/auth.routes';
import { campaignsRouter } from './modules/campaigns/campaigns.routes';
import { discoverRouter } from './modules/discover/discover.routes';
import { instagramRouter } from './modules/instagram/instagram.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { paymentsRouter } from './modules/payments/payments.routes';
import { referralsRouter } from './modules/referrals/referrals.routes';
import { supportRouter } from './modules/support/support.routes';
import { walletRouter } from './modules/wallet/wallet.routes';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  // Security headers
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  // Strict CORS for web Admin Console; allows native Android client (no Origin header)
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (env.corsOrigins.includes(origin) || env.isDevelopment) {
          callback(null, true);
          return;
        }
        callback(new Error('CORS origin not allowed'));
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Turnstile-Token',
        'Idempotency-Key',
      ],
      credentials: false,
      maxAge: 86_400,
    })
  );

  // Tight payload caps protect free-tier RAM (512 MB on Render)
  app.use(compression());
  app.use(express.json({ limit: '512kb' }));
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));

  // Lightweight liveness & dependency health endpoint (used by Render & keep-alive cron)
  app.get(['/health', '/api/v1/health'], async (_req, res) => {
    const [dbHealth, redisHealth] = await Promise.all([
      checkDatabaseHealth(),
      redis.checkHealth(),
    ]);

    const statusCode = dbHealth.ok ? 200 : 503;
    res.status(statusCode).json({
      ok: dbHealth.ok,
      service: 'messurge-api',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      dependencies: {
        database: { ok: dbHealth.ok, latencyMs: dbHealth.latencyMs },
        cache: redisHealth,
      },
    });
  });

  // Public invite landing payload for shared referral links
  app.get('/invite/:code', (req, res) => {
    const code = String(req.params.code)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 20);

    res.json({
      ok: true,
      data: {
        platform: 'MESSURGE',
        referralCode: code,
        message:
          'Open the MESSURGE Android app and enter this referral code during registration.',
      },
    });
  });

  // Apply distributed IP rate limit to all API routes
  app.use('/api/v1', globalApiLimiter);

  // Versioned API routes
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/instagram', instagramRouter);
  app.use('/api/v1/discover', discoverRouter);
  app.use('/api/v1/wallet', walletRouter);
  app.use('/api/v1/campaigns', campaignsRouter);
  app.use('/api/v1/payments', paymentsRouter);
  app.use('/api/v1/referrals', referralsRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/support', supportRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/v1/follow-tasks', followTasksRouter);

  // 404 & centralized safe error formatter
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
