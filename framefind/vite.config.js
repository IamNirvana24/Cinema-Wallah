import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: Number(process.env.FRAMEFIND_WEB_PORT || '8001'),
    strictPort: true,
    proxy: {
      '/api': `http://127.0.0.1:${process.env.FRAMEFIND_PORT || '5000'}`,
    },
  },
});
