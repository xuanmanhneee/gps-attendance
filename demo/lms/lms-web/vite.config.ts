import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 38082,
    fs: {
      allow: [
        '.',
        '../node_modules',
        '../src/integration/attendance-grants.ts',
        '../src/integration/attendance-labels.ts',
        '../../../packages/shared/src/api/permissions',
      ],
    },
    allowedHosts: ['lms.imxuanmanh.io.vn'],
    proxy: {
      '/api': process.env.LMS_API_URL ?? 'http://127.0.0.1:38100',
      '/attendance-api': {
        target: process.env.ATTENDANCE_API_URL ?? 'http://127.0.0.1:38000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/attendance-api/, ''),
      },
    },
  },
});
