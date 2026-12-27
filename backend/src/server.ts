import http from 'http';
import { CampaignStatus } from '@prisma/client';
import { createApp } from './app';
import { checkDatabaseHealth, prisma } from './config/db';
import { env } from './config/env';

const MAINTENANCE_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const SHUTDOWN_TIMEOUT_MS = 10_000;

let isShuttingDown = false;
let maintenanceTimer: NodeJS.Timeout | null = null;

async function runMaintenanceSweep(): Promise<void> {
  if (isShuttingDown) return;

  try {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const [expiredCampaigns, prunedSessions] = await Promise.all([
      prisma.campaign.updateMany({
        where: {
          status: CampaignStatus.ACTIVE,
          endsAt: { lte: now },
        },
        data: {
          status: CampaignStatus.EXPIRED,
          completedAt: now,
        },
      }),
      prisma.session.deleteMany({
        where: {
          OR: [
            { expiresAt: { lt: sevenDaysAgo } },
            { revokedAt: { lt: sevenDaysAgo } },
          ],
        },
      }),
    ]);

    if (expiredCampaigns.count > 0 || prunedSessions.count > 0) {
      console.log(
        `[maintenance] Expired campaigns: ${expiredCampaigns.count}, pruned sessions: ${prunedSessions.count}`
      );
    }
  } catch (err) {
    console.warn('[maintenance] Sweep skipped due to error:', err);
  }
}

async function bootstrap(): Promise<void> {
  const app = createApp();
  const server = http.createServer(app);

  // Conservative HTTP timeouts to protect against slowloris / stalled sockets on Render
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;

  const dbStatus = await checkDatabaseHealth();
  if (dbStatus.ok) {
    console.log(`[db] PostgreSQL connected (${dbStatus.latencyMs}ms)`);
  } else {
    console.warn(
      '[db] Initial PostgreSQL health check failed. API will still bind and report status via /health.'
    );
  }

  server.listen(env.PORT, '0.0.0.0', () => {
    console.log(
      `[server] MESSURGE API listening on http://0.0.0.0:${env.PORT} (${env.NODE_ENV})`
    );
  });

  // Periodic background sweep (unref so it never blocks graceful exit)
  maintenanceTimer = setInterval(() => {
    void runMaintenanceSweep();
  }, MAINTENANCE_INTERVAL_MS);
  maintenanceTimer.unref();

  const shutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.log(`[server] Received ${signal}. Starting graceful shutdown...`);

    if (maintenanceTimer) {
      clearInterval(maintenanceTimer);
      maintenanceTimer = null;
    }

    const forceExitTimer = setTimeout(() => {
      console.error('[server] Forced shutdown after timeout');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExitTimer.unref();

    server.close(async (closeErr) => {
      if (closeErr) {
        console.error('[server] Error closing HTTP server:', closeErr);
      }

      try {
        await prisma.$disconnect();
        console.log('[db] Prisma disconnected cleanly');
      } catch (dbErr) {
        console.error('[db] Error disconnecting Prisma:', dbErr);
      }

      clearTimeout(forceExitTimer);
      process.exit(closeErr ? 1 : 0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  process.on('unhandledRejection', (reason) => {
    console.error('[process] Unhandled promise rejection:', reason);
  });

  process.on('uncaughtException', (err) => {
    console.error('[process] Uncaught exception:', err);
    shutdown('uncaughtException');
  });
}

void bootstrap();
