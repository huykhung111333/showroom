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
    manifest: true,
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
          if (id.includes('/node_modules/lucide-react/')) {
            return 'icon-vendor';
          }
          if (id.includes('/node_modules/react-i18next/') || id.includes('/node_modules/i18next')) {
            return 'i18n-vendor';
          }
          if (id.endsWith('/src/account/accountApi.js') || id.endsWith('/src/i18n/LanguageSwitcher.jsx')) {
            return 'shared-shell';
          }
        },
      },
    },
  },
})
