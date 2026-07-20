import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  root: 'web',
  base: '/',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
    manifest: true,
    sourcemap: true,
    rollupOptions: {
      input: { index: resolve(import.meta.dirname, 'web/index.html'), spike: resolve(import.meta.dirname, 'web/spike.html') },
      output: { manualChunks: id => id.includes('/node_modules/react') ? 'react' : undefined },
    },
  },
});
