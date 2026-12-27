import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { prisma } from './config/prisma.js';
import { startCampaignScheduler, stopCampaignScheduler } from './services/campaignScheduler.js';

const app = createApp();

const server = app.listen(env.PORT, '0.0.0.0', () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'MESSURGE backend listening');
  startCampaignScheduler(30000);
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'Graceful shutdown initiated');
  stopCampaignScheduler();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
