import './env';
import { PrismaClient } from '@prisma/client';

const TRANSIENT_ERROR_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);
const RETRY_DELAYS_MS = [250, 750, 1500];

export function getOptimizedDatabaseUrl(rawUrl: string | undefined = process.env.DATABASE_URL): string | undefined {
  let dbUrl = rawUrl?.trim();
  if (!dbUrl) return undefined;

  // In Neon, routed connections need the connection pooler (-pooler) and pgbouncer=true for Prisma
  if (dbUrl.startsWith('postgresql://') || dbUrl.startsWith('postgres://')) {
    try {
      const urlObj = new URL(dbUrl);
      if (urlObj.hostname.includes('.neon.tech') && !urlObj.hostname.includes('-pooler')) {
        const parts = urlObj.hostname.split('.');
        parts[0] = `${parts[0]}-pooler`;
        urlObj.hostname = parts.join('.');
      }

      if (urlObj.hostname.includes('-pooler') && !urlObj.searchParams.has('pgbouncer')) {
        urlObj.searchParams.set('pgbouncer', 'true');
      }
      if (!urlObj.searchParams.has('sslmode')) {
        urlObj.searchParams.set('sslmode', 'require');
      }
      if (!urlObj.searchParams.has('connect_timeout')) {
        urlObj.searchParams.set('connect_timeout', '30');
      }
      if (!urlObj.searchParams.has('pool_timeout')) {
        urlObj.searchParams.set('pool_timeout', '30');
      }
      if (!urlObj.searchParams.has('connection_limit')) {
        urlObj.searchParams.set('connection_limit', '5');
      }
      dbUrl = urlObj.toString();
    } catch {
      // Fallback to original string if URL parsing fails
    }
  }

  return dbUrl;
}

export function isTransientConnectionError(error: any): boolean {
  if (!error) return false;
  const code = typeof error.code === 'string' ? error.code : '';
  if (TRANSIENT_ERROR_CODES.has(code)) return true;

  const message = typeof error.message === 'string' ? error.message : '';
  return (
    message.includes('closed the connection') ||
    message.includes('Connection terminated') ||
    message.includes('Can\'t reach database server') ||
    message.includes('ECONNRESET') ||
    message.includes('ETIMEDOUT') ||
    message.includes('EPIPE') ||
    message.includes('Socket closed')
  );
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const resolvedDbUrl = getOptimizedDatabaseUrl();

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

const basePrisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    datasources: resolvedDbUrl
      ? {
          db: {
            url: resolvedDbUrl,
          },
        }
      : undefined,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

let reconnectPromise: Promise<void> | null = null;

async function resetPrismaConnection(): Promise<void> {
  if (!reconnectPromise) {
    reconnectPromise = basePrisma
      .$disconnect()
      .catch(() => {})
      .then(() => basePrisma.$connect().catch(() => {}))
      .finally(() => {
        reconnectPromise = null;
      });
  }
  await reconnectPromise;
}

export async function withDbRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;
      if (!isTransientConnectionError(error) || attempt === RETRY_DELAYS_MS.length) {
        throw error;
      }
      const waitMs = RETRY_DELAYS_MS[attempt];
      console.warn(`[Prisma] Transient connection error (${error?.code || 'CONN'}). Reconnecting and retrying in ${waitMs}ms...`);
      await delay(waitMs);
      await resetPrismaConnection();
    }
  }
  throw lastError;
}

export const prisma = basePrisma.$extends({
  query: {
    async $allOperations({ operation, model, args, query }: any) {
      let lastError: any;
      for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
        try {
          return await query(args);
        } catch (error: any) {
          lastError = error;
          if (!isTransientConnectionError(error) || attempt === RETRY_DELAYS_MS.length) {
            throw error;
          }
          const waitMs = RETRY_DELAYS_MS[attempt];
          console.warn(`[Prisma] Connection drop on ${model || 'query'}.${operation}. Reconnecting and retrying in ${waitMs}ms...`);
          await delay(waitMs);
          await resetPrismaConnection();
        }
      }
      throw lastError;
    },
  },
}) as unknown as PrismaClient;

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = basePrisma;
}
