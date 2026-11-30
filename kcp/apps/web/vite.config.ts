import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development the SPA and the API share an origin through this proxy, which keeps
// SameSite=Lax cookies and CSRF handling identical to production (same-site deployment).
const apiTarget = process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: false },
    },
  },
});
