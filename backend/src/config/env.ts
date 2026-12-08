import dotenv from 'dotenv';
import path from 'path';

// Load Neon-managed env from repo root (.env.local / .env written by `neon deploy` / `neon env pull`)
// without overwriting already-set process.env values, then load backend/.env for local app settings.
const rootDir = path.resolve(__dirname, '../../..');
dotenv.config({ path: path.join(rootDir, '.env.local') });
dotenv.config({ path: path.join(rootDir, '.env') });
dotenv.config();

export const ENV = {
  PORT: process.env.PORT || '5000',
  JWT_SECRET: process.env.JWT_SECRET || 'super-secret-jwt-key-change-in-production-2026',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  UPLOAD_DIR: process.env.UPLOAD_DIR || 'uploads',
  DATABASE_URL: process.env.DATABASE_URL || '',
  DATABASE_URL_UNPOOLED: process.env.DATABASE_URL_UNPOOLED || '',
  NEON_AUTH_BASE_URL: process.env.NEON_AUTH_BASE_URL || '',
  NEON_AUTH_JWKS_URL: process.env.NEON_AUTH_JWKS_URL || '',
};
