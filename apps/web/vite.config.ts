import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const apiTarget = process.env.VITE_DEV_API_TARGET ?? 'http://127.0.0.1:4100';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5180,
    strictPort: true,
    // Playwright writes traces and screenshots here while tests run; never reload for them.
    watch: { ignored: ['**/e2e/**', '**/playwright-report/**'] },
    // Same-origin API in development: the browser talks only to Vite, which proxies /api.
    proxy: { '/api': { target: apiTarget, changeOrigin: false } },
  },
  preview: { port: 5181, strictPort: true },
  build: {
    sourcemap: true,
    rollupOptions: {
      output: {
        // Long-lived vendor chunks cache well across deploys.
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (/recharts|d3-|victory/.test(id)) return 'charts';
          if (/react-router|react-dom|[\/]react[\/]|scheduler/.test(id)) return 'react';
          if (/radix-ui|@radix-ui|@floating-ui/.test(id)) return 'ui';
          if (/@tanstack/.test(id)) return 'query';
          if (/[\/]zod[\/]/.test(id)) return 'zod';
          return undefined;
        },
      },
    },
  },
});
