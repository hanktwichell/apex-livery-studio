import { defineConfig } from 'vite';

// LMU serves its UI and REST API on localhost:6397 without CORS headers, so the
// page reaches it through this proxy: /lmu/rest/... -> http://localhost:6397/rest/...
const lmu = {
  '/lmu': {
    target: process.env.LMU_API || 'http://localhost:6397',
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/lmu/, ''),
  },
};

export default defineConfig({
  server: { proxy: lmu },
  preview: { proxy: lmu },
});
