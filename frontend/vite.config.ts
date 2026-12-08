import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const rootEnv = loadEnv(mode, path.resolve(__dirname, '..'), '');
  const frontendEnv = loadEnv(mode, __dirname, '');
  const neonAuthUrl =
    process.env.VITE_NEON_AUTH_URL ||
    process.env.NEON_AUTH_BASE_URL ||
    frontendEnv.VITE_NEON_AUTH_URL ||
    rootEnv.NEON_AUTH_BASE_URL ||
    '';

  return {
    plugins: [react()],
    define: {
      ...(neonAuthUrl ? { 'import.meta.env.VITE_NEON_AUTH_URL': JSON.stringify(neonAuthUrl) } : {}),
    },
    server: {
      port: 3000,
      proxy: {
        '/api': {
          target: 'http://localhost:5000',
          changeOrigin: true,
        },
        '/uploads': {
          target: 'http://localhost:5000',
          changeOrigin: true,
        },
      },
    },
  };
});
