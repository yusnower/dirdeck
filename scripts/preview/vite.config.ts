import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

/**
 * The build of the preview page.
 *
 * The page mounts the real source view. Copy the grammars it loads at runtime
 * into the preview's public directory.
 */
function previewAssets(): Plugin {
  const target = path.resolve(__dirname, 'public');
  return {
    name: 'dirdeck-preview-assets',
    buildStart() {
      mkdirSync(target, { recursive: true });
      const grammars = path.resolve(__dirname, '..', '..', 'public', 'grammars');
      if (existsSync(grammars)) {
        cpSync(grammars, path.join(target, 'grammars'), { recursive: true });
      }
    },
  };
}

export default defineConfig({
  root: path.resolve(__dirname),
  publicDir: path.resolve(__dirname, 'public'),
  plugins: [react(), previewAssets()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '..', '..', 'src'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
    target: 'safari15',
  },
});
