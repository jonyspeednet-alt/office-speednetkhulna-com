import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Partner portal SPA. In dev, API + uploads proxy to the office Node server.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5273,
    proxy: {
      '/api': { target: 'http://localhost:5001', changeOrigin: true },
      '/uploads': { target: 'http://localhost:5001', changeOrigin: true },
    },
  },
  appType: 'spa',
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
