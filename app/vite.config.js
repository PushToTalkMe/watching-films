import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    host: true, // reachable from a phone on the same Wi-Fi
    proxy: {
      // 127.0.0.1, not localhost: on Windows localhost may resolve to ::1, uWS listens on IPv4.
      '/ws': { target: 'ws://127.0.0.1:3001', ws: true },
    },
  },
});
