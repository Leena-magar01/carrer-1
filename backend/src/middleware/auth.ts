import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { createRemoteJWKSet, jwtVerify, JWTPayload } from 'jose';
import { ENV } from '../config/env';
import { prisma } from '../config/db';

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: 'STUDENT' | 'COMPANY' | 'TNP' | 'MENTOR' | 'ADMIN';
  };
}

let cachedJwksUrl = '';
let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getNeonJwks() {
  if (!ENV.NEON_AUTH_JWKS_URL) return null;
  if (cachedJwks && cachedJwksUrl === ENV.NEON_AUTH_JWKS_URL) {
    return cachedJwks;
  }
  cachedJwksUrl = ENV.NEON_AUTH_JWKS_URL;
  cachedJwks = createRemoteJWKSet(new URL(ENV.NEON_AUTH_JWKS_URL));
  return cachedJwks;
}

export interface NeonAuthTokenClaims extends JWTPayload {
  email?: string;
  name?: string;
}

export async function verifyNeonAuthToken(token: string): Promise<NeonAuthTokenClaims | null> {
  const jwks = getNeonJwks();
  if (!jwks || !ENV.NEON_AUTH_BASE_URL) return null;

  const base = ENV.NEON_AUTH_BASE_URL.replace(/\/$/, '');
  const origin = new URL(base).origin;

  const { payload } = await jwtVerify(token, jwks, {
    issuer: [origin, base],
  });

  return payload as NeonAuthTokenClaims;
}

export const authenticateJwt = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'No token provided' } });
  }

  const token = authHeader.split(' ')[1];

  // 1. Try app-issued HS256 JWT first (fast local verification, preserves tests & legacy tokens)
  try {
    const decoded = jwt.verify(token, ENV.JWT_SECRET) as { id: string; email: string; role: any };
    req.user = decoded;
    return next();
  } catch {
    // Fall through to Neon Auth JWKS verification
  }

  // 2. Verify Neon Auth EdDSA JWT via NEON_AUTH_JWKS_URL
  try {
    const neonClaims = await verifyNeonAuthToken(token);
    if (neonClaims?.email) {
      const normalizedEmail = String(neonClaims.email).trim().toLowerCase();
      const dbUser = await prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true, email: true, role: true },
      });
      if (dbUser) {
        req.user = {
          id: dbUser.id,
          email: dbUser.email,
          role: dbUser.role as any,
        };
        return next();
      }
    }
  } catch {
    // Invalid or expired Neon Auth token
  }

  return res.status(401).json({ success: false, error: { code: 'INVALID_TOKEN', message: 'Token invalid or expired' } });
};
