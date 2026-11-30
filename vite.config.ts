import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, existsSync } from 'node:fs';
import path from 'node:path';

/**
 * PDF.js loads its character maps and standard fonts over HTTP at runtime.
 * Copy the two directories into `public/` instead of shipping them as
 * hundreds of `?url` imports. The directory is generated and gitignored.
 */
function pdfjsAssets(): Plugin {
  const source = path.resolve(__dirname, 'node_modules/pdfjs-dist');
  const target = path.resolve(__dirname, 'public/pdfjs');
  const copy = () => {
    if (!existsSync(source)) return;
    for (const directory of ['cmaps', 'standard_fonts']) {
      const from = path.join(source, directory);
      if (!existsSync(from)) continue;
      cpSync(from, path.join(target, directory), { recursive: true });
    }
  };
  return {
    name: 'dirdeck-pdfjs-assets',
    buildStart() {
      copy();
    },
    configureServer() {
      copy();
    },
  };
}

// Tauri expects a fixed port. Do not fall back to another port.
export default defineConfig({
  plugins: [react(), pdfjsAssets()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: '127.0.0.1',
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  envPrefix: ['VITE_', 'TAURI_'],
  build: {
    target: 'safari15',
    minify: 'esbuild',
    sourcemap: false,
    rollupOptions: {
      output: {
        // Split the long-lived vendor code out of the app chunk. Without this
        // the whole UI ships as one bundle that has to be parsed before the
        // window is interactive.
        manualChunks: {
          mantine: [
            '@mantine/core',
            '@mantine/hooks',
            '@mantine/modals',
            '@mantine/notifications',
            '@mantine/spotlight',
          ],
          tanstack: ['@tanstack/react-query', '@tanstack/react-virtual'],
          // The icon package ships thousands of modules; keeping it in its own
          // chunk keeps the app code readable in the build output.
          icons: ['@tabler/icons-react'],
          // PDF.js is only fetched when a PDF is selected; a dedicated chunk
          // keeps it out of the document-preview chunk and makes the cost
          // visible in the build output.
          pdfjs: ['pdfjs-dist/legacy/build/pdf.min.mjs'],
        },
      },
    },
  },
});
