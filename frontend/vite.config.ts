import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  build: {
    chunkSizeWarningLimit: 1300,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            return
          }

          if (id.includes('connectkit')) {
            return 'connectkit'
          }

          if (id.includes('wagmi')) {
            return 'wagmi'
          }

          if (
            id.includes('viem') ||
            id.includes('@noble') ||
            id.includes('@scure')
          ) {
            return 'viem'
          }

          if (id.includes('@tanstack/react-query')) {
            return 'query'
          }

          if (id.includes('framer-motion') || id.includes('lucide-react')) {
            return 'ui'
          }

          if (id.includes('/react/') || id.includes('/react-dom/')) {
            return 'react'
          }
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
  ],
})
