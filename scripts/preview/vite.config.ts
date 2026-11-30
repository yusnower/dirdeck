import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

/**
 * The build of the preview page.
 *
 * The page mounts the real source view, so it needs the real stylesheet, the
 * real grammars and the theme files of the app. Both are copied into the
 * public directory of the preview, so the page can fetch them.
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
      const themes = path.resolve(__dirname, '..', '..', 'src-tauri', 'themes');
      if (existsSync(themes)) {
        cpSync(themes, path.join(target, 'themes'), { recursive: true });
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
