import fs from 'fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { env } from './env';

function buildAdapterConfig(rawUrl: string) {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';

  // Remove sslmode params so node-postgres does not override our explicit ssl object
  const requestedSslMode = parsed.searchParams.get('sslmode');
  parsed.searchParams.delete('sslmode');
  parsed.searchParams.delete('uselibpqcompat');

  const useSsl = !isLocal || (requestedSslMode !== null && requestedSslMode !== 'disable');

  let ssl: false | { rejectUnauthorized: boolean; ca?: string } = false;
  if (useSsl) {
    const caPath = process.env.DATABASE_CA_CERT;
    if (caPath && fs.existsSync(caPath)) {
      ssl = {
        ca: fs.readFileSync(caPath, 'utf8'),
        rejectUnauthorized: true,
      };
    } else {
      ssl = { rejectUnauthorized: false };
    }
  }

  return {
    connectionString: parsed.toString(),
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl,
  };
}

const adapter = new PrismaPg(buildAdapterConfig(env.DATABASE_URL));

export const prisma = new PrismaClient({
  adapter,
  log: env.isDevelopment ? ['warn', 'error'] : ['error'],
});

export async function checkDatabaseHealth(): Promise<{
  ok: boolean;
  latencyMs: number;
}> {
  const start = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, latencyMs: Date.now() - start };
  } catch {
    return { ok: false, latencyMs: Date.now() - start };
  }
}
