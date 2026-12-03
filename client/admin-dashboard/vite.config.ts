import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
          if (/\/node_modules\/(leaflet|react-leaflet)\//.test(normalizedId)) {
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
});
