import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  base: '/',
  plugins: [react()],
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
    manifest: true,
    sourcemap: true,
    rollupOptions: { output: { manualChunks: id => id.includes('/node_modules/react') ? 'react' : undefined } },
  },
});
