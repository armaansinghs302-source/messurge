import { env } from './env';

interface MemoryEntry {
  value: string;
  expiresAt: number | null;
}

const MAX_MEMORY_KEYS = 20_000;
const memoryStore = new Map<string, MemoryEntry>();

function pruneMemoryStore(): void {
  const now = Date.now();
  for (const [key, entry] of memoryStore) {
    if (entry.expiresAt !== null && entry.expiresAt <= now) {
      memoryStore.delete(key);
    }
  }
  if (memoryStore.size > MAX_MEMORY_KEYS) {
    const excess = memoryStore.size - MAX_MEMORY_KEYS;
    let removed = 0;
    for (const key of memoryStore.keys()) {
      memoryStore.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

function getMemoryEntry(key: string): MemoryEntry | null {
  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
    memoryStore.delete(key);
    return null;
  }
  return entry;
}

async function upstashCommand<T = unknown>(
  command: Array<string | number>
): Promise<T> {
  const res = await fetch(env.UPSTASH_REDIS_REST_URL!, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN!}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });

  if (!res.ok) {
    throw new Error(`Upstash HTTP ${res.status}`);
  }

  const data = (await res.json()) as { result?: T; error?: string };
  if (data.error) {
    throw new Error(`Upstash error: ${data.error}`);
  }
  return data.result as T;
}

async function upstashPipeline(
  commands: Array<Array<string | number>>
): Promise<Array<{ result?: unknown; error?: string }>> {
  const res = await fetch(`${env.UPSTASH_REDIS_REST_URL!}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN!}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
  });

  if (!res.ok) {
    throw new Error(`Upstash pipeline HTTP ${res.status}`);
  }

  return (await res.json()) as Array<{ result?: unknown; error?: string }>;
}

export const redis = {
  async get(key: string): Promise<string | null> {
    if (env.hasUpstashRedis) {
      try {
        const result = await upstashCommand<string | null>(['GET', key]);
        return result ?? null;
      } catch (err) {
        console.warn('[redis] Upstash GET failed, falling back to memory:', err);
      }
    }
    return getMemoryEntry(key)?.value ?? null;
  },

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (env.hasUpstashRedis) {
      try {
        const cmd: Array<string | number> = ttlSeconds
          ? ['SET', key, value, 'EX', ttlSeconds]
          : ['SET', key, value];
        await upstashCommand(cmd);
        return;
      } catch (err) {
        console.warn('[redis] Upstash SET failed, falling back to memory:', err);
      }
    }
    if (memoryStore.size >= MAX_MEMORY_KEYS) pruneMemoryStore();
    memoryStore.set(key, {
      value,
      expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null,
    });
  },

  /**
   * Atomically sets key only if it does not exist.
   * Returns true if acquired (first time), false if duplicate.
   */
  async setOnce(
    key: string,
    value: string,
    ttlSeconds: number
  ): Promise<boolean> {
    if (env.hasUpstashRedis) {
      try {
        const result = await upstashCommand<string | null>([
          'SET',
          key,
          value,
          'EX',
          ttlSeconds,
          'NX',
        ]);
        return result === 'OK';
      } catch (err) {
        console.warn('[redis] Upstash SET NX failed, falling back to memory:', err);
      }
    }

    if (getMemoryEntry(key) !== null) return false;
    if (memoryStore.size >= MAX_MEMORY_KEYS) pruneMemoryStore();
    memoryStore.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
    return true;
  },

  /**
   * Fixed-window atomic counter for IP/user rate limits & abuse guards.
   */
  async incrementWindow(
    key: string,
    windowSeconds: number
  ): Promise<{ count: number; ttlSeconds: number }> {
    if (env.hasUpstashRedis) {
      try {
        const [incrRes, ttlRes] = await upstashPipeline([
          ['INCR', key],
          ['TTL', key],
        ]);
        const count = Number(incrRes?.result ?? 1);
        let ttl = Number(ttlRes?.result ?? -1);
        if (count === 1 || ttl < 0) {
          await upstashCommand(['EXPIRE', key, windowSeconds]);
          ttl = windowSeconds;
        }
        return { count, ttlSeconds: ttl };
      } catch (err) {
        console.warn('[redis] Upstash INCR failed, falling back to memory:', err);
      }
    }

    const now = Date.now();
    const existing = getMemoryEntry(key);
    if (!existing) {
      if (memoryStore.size >= MAX_MEMORY_KEYS) pruneMemoryStore();
      memoryStore.set(key, {
        value: '1',
        expiresAt: now + windowSeconds * 1000,
      });
      return { count: 1, ttlSeconds: windowSeconds };
    }

    const nextCount = Number(existing.value) + 1;
    existing.value = String(nextCount);
    const remaining = existing.expiresAt
      ? Math.max(1, Math.ceil((existing.expiresAt - now) / 1000))
      : windowSeconds;
    return { count: nextCount, ttlSeconds: remaining };
  },

  async del(key: string): Promise<void> {
    if (env.hasUpstashRedis) {
      try {
        await upstashCommand(['DEL', key]);
        return;
      } catch (err) {
        console.warn('[redis] Upstash DEL failed, falling back to memory:', err);
      }
    }
    memoryStore.delete(key);
  },

  async checkHealth(): Promise<{ ok: boolean; mode: 'upstash' | 'memory' }> {
    if (!env.hasUpstashRedis) {
      return { ok: true, mode: 'memory' };
    }
    try {
      const pong = await upstashCommand<string>(['PING']);
      return { ok: pong === 'PONG', mode: 'upstash' };
    } catch {
      return { ok: false, mode: 'upstash' };
    }
  },
};
