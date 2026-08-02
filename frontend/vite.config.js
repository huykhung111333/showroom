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
    // Vite's manifest distinguishes static `imports` from `dynamicImports`.
    // Source: https://vite.dev/guide/backend-integration.html#using-vite-manifest
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // react-i18next and the viewer stack both consume this package.
          // Keep it in the React chunk so a public catalog import cannot acquire
          // an eager edge to the otherwise viewer-only Three.js chunk.
          if (id.includes('/use-sync-external-store/')) {
            return 'react-vendor';
          }
          if (
            id.includes('/three/examples/jsm/postprocessing/') ||
            /\/three\/examples\/jsm\/shaders\/(?:GTAO|PoissonDenoise|Copy|LuminosityHighPass|Output)Shader\.js$/.test(id)
          ) {
            // Keep these modules in the dynamic showroom pipeline's own
            // generated chunk. Assigning a manual chunk here makes the shared
            // Three vendor import that chunk, leaking it into Product Viewer.
            return undefined;
          }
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
