import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative asset paths — works on GitHub Pages project URLs
  // (https://user.github.io/repo/) as well as at a domain root.
  base: './',
  server: {
    port: 5173,
    watch: {
      // Editors / tooling that write atomically via hidden temp dirs
      // (.<file>.<pid>.<uuid>.tmpdir) crash chokidar with EBUSY on Windows.
      ignored: ['**/node_modules/**', '**/.git/**', '**/.*/**'],
    },
  },
});
