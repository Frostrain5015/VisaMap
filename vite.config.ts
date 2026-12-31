import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    {
      name: 'legacy-entry',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          return mode === 'legacy' ? html.replace('/src/atlas/main.jsx', '/src/main.tsx') : html;
        },
      },
    },
  ],
  publicDir: mode === 'legacy' ? 'public' : false,
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8787', '/oauth2': 'http://127.0.0.1:8787' },
  },
  build: {
    target: 'es2022',
    outDir: mode === 'legacy' ? 'dist-legacy' : 'dist',
    rollupOptions: {
      output: {
        manualChunks: (id: string) => (id.includes('maplibre-gl') ? 'map' : undefined),
      },
    },
  },
}));
