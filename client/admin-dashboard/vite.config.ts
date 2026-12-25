import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, '');
  const apiProxyTarget =
    env.VITE_API_BASE_URL?.trim() || 'http://127.0.0.1:3000';

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        '/v0': {
          target: apiProxyTarget,
          changeOrigin: true,
        },
        '/units': {
          target: apiProxyTarget,
          changeOrigin: true,
          // Giữ route SPA /units khi người dùng mở/tải lại trang trực tiếp trên trình duyệt
          bypass(req) {
            if (req.headers.accept?.includes('text/html')) {
              return '/index.html';
            }
          },
        },
        '/tags': {
          target: apiProxyTarget,
          changeOrigin: true,
          // Giữ route SPA /tags khi người dùng mở/tải lại trang trực tiếp trên trình duyệt
          bypass(req) {
            if (req.headers.accept?.includes('text/html')) {
              return '/index.html';
            }
          },
        },
      },
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@gps-attendance/shared': path.resolve(
          import.meta.dirname,
          '../../packages/shared/src',
        ),
      },
    },
    optimizeDeps: {
      exclude: ['@gps-attendance/shared'],
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalizedId = id.replace(/\\/g, '/');
            if (
              /\/node_modules\/(leaflet|react-leaflet)\//.test(normalizedId)
            ) {
              return 'vendor-map';
            }
            if (/\/node_modules\/xlsx\//.test(normalizedId)) {
              return 'vendor-xlsx';
            }
            if (
              /\/node_modules\/(react|react-dom|react-router-dom)\//.test(
                normalizedId,
              )
            ) {
              return 'vendor-react';
            }
          },
        },
      },
    },
  };
});
