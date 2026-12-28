import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The built page is committed to ui/landing/ and served at /landing/ beside the app.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: '../ui/landing', emptyOutDir: true, assetsDir: 'assets' }
});
