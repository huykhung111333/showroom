import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    watch: {
      ignored: ['**/public/hdr/**'],
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Keep large stable libraries separately cacheable without pulling
          // all of their dependencies into whichever group matches first.
          includeDependenciesRecursively: false,
          groups: [
            { name: 'vendor-drei', test: /node_modules[\\/]@react-three[\\/]drei[\\/]/, priority: 40 },
            { name: 'vendor-r3f', test: /node_modules[\\/]@react-three[\\/]fiber[\\/]/, priority: 30 },
            { name: 'vendor-three', test: /node_modules[\\/]three[\\/]/, priority: 20 },
            {
              name: 'vendor-react',
              test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
})
