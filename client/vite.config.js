import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // GitHub Pages serves the demo build from /MailGenie/, not the domain root.
  base: mode === 'demo' ? '/MailGenie/' : '/',
  server: {
    port: process.env.PORT ? Number(process.env.PORT) : 5174,
    strictPort: false,
    proxy: {
      '/api': { target: 'http://localhost:3901', changeOrigin: true },
      '/auth': { target: 'http://localhost:3901', changeOrigin: true },
    },
  },
}))
