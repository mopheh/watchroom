import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const api = process.env.API_URL ?? 'http://localhost:3000'

// In development, forward API and socket traffic to the server (no CORS setup needed)
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/login': api,
      '/rooms': api,
      '/socket.io': { target: api, ws: true },
    },
  },
})
