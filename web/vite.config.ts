import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // The Talkwise API (api/, uvicorn on :8010). Set VITE_API_URL to bypass the proxy.
    proxy: { '/api': `http://localhost:${process.env.API_PORT ?? 8010}` },
  },
})
