/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // The browser calls /api/... on the Vite dev server, which forwards it to
    // the backend. Same origin in the browser, so no CORS setup is needed in dev.
    proxy: {
      '/api': 'http://localhost:4000',
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // Dates are shown in the viewer's time zone; tests pin it so they pass on any machine and in CI.
    env: { TZ: 'UTC' },
  },
})
