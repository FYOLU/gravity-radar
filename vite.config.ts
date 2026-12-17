import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  root: '.',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:17890', changeOrigin: true },
      '/ws': { target: 'ws://127.0.0.1:17890', ws: true, changeOrigin: true },
    },
  },
  build: {
    outDir: 'web-dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
  },
});
