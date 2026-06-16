import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    watch: {
      ignored: ['**/public/hdr/**'],
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('/three/') ||
            id.includes('/@react-three/fiber/') ||
            id.includes('/@react-three/drei/')
          ) {
            return 'three-vendor';
          }
          if (
            (id.includes('/node_modules/react/') || id.includes('/node_modules/react-dom/')) &&
            !id.includes('react-three')
          ) {
            return 'react-vendor';
          }
        },
      },
    },
  },
})
