import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// На GitHub Pages проект живёт в подпапке /wattlab/, поэтому в production
// нужен base. В dev/preview оставляем корень, чтобы localhost:5173 работал
// без префикса.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/wattlab/' : '/',
  plugins: [react()],
  server: { port: 5173, open: true },
}));
