import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/recommend': 'http://localhost:8000',
      '/refilter': 'http://localhost:8000',
      '/feedback': 'http://localhost:8000',
      '/share': 'http://localhost:8000',
      '/comments': 'http://localhost:8000',
      '/requests': 'http://localhost:8000',
      '/updates': 'http://localhost:8000',
      '/gifs': 'http://localhost:8000',
      '/health': 'http://localhost:8000',
    },
  },
});
