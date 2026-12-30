import { defineConfig } from 'vite';

export default defineConfig({
  // Relative, because the published site is in a folder of its domain.
  base: './',
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1000,
    rolldownOptions: { input: ['index.html', 'profile.html'] },
  },
});
