import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'tropic-stable-favicon',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'favicon.svg',
          source: readFileSync(new URL('./public/favicon.svg', import.meta.url)),
        });
      },
    },
  ],
  publicDir: false,
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8787', '/oauth2': 'http://127.0.0.1:8787' },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
  },
});
