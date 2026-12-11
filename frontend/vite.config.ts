import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The dev server proxies the API to Django, so the browser never makes a
// cross-origin request during development. In production, set VITE_API_URL or
// serve both behind the same origin.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5175,
    proxy: {
      '/api': 'http://127.0.0.1:8000',
      '/health': 'http://127.0.0.1:8000',
    },
  },
})
