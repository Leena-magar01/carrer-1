import { createAuthClient } from '@neon/auth';
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters';

const neonAuthUrl = import.meta.env.VITE_NEON_AUTH_URL?.trim();

export const neonAuthClient = neonAuthUrl
  ? createAuthClient(neonAuthUrl, {
      adapter: BetterAuthReactAdapter(),
    })
  : null;

export async function getFreshNeonToken(): Promise<string | null> {
  if (!neonAuthClient) return null;
  try {
    const client = neonAuthClient as any;
    if (typeof client.token === 'function') {
      const { data, error } = await client.token();
      if (!error && data?.token) {
        return data.token;
      }
    }
    if (typeof client.$fetch === 'function') {
      const { data, error } = await client.$fetch('/token');
      if (!error && data?.token) {
        return data.token;
      }
    }
    return null;
  } catch {
    return null;
  }
}
