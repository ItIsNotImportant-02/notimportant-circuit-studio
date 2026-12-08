import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Rozhraní (React) se staví do dist/rozhrani. Electron ho načítá ze souboru, proto relativní cesty.
export default defineConfig({
  root: 'rozhrani',
  base: './',
  plugins: [react()],
  build: { outDir: '../dist/rozhrani', emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  server: { port: 5173, proxy: { '/api': 'http://localhost:5180' } },
});
