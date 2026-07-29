import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Deliberately separate from vite.config.js (not merged into it): that file's
// rollupOptions.manualChunks logic is tuned for the production bundle-budget
// gates (see scripts/check-bundle.js) and shouldn't have test-only concerns
// mixed in. This is the first component-level test tier in the repo — every
// other "test" here is either a plain node:test pure-function/store test or
// a full Playwright e2e spec; component tests render real React components
// via @testing-library/react + jsdom, which node:test cannot do (it has no
// JSX transform), hence Vitest instead of extending tests/ + node:test.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["tests/component/**/*.test.jsx"],
    globals: false,
  },
});
