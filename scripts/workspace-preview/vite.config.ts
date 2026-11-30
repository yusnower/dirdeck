import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
const project = path.resolve(__dirname, '../..');
export default defineConfig({
  root: __dirname,
  publicDir: path.join(project, 'public'),
  plugins: [react()],
  resolve: {
    alias: [
      { find: '@/lib/ipc', replacement: path.join(__dirname, 'ipc.ts') },
      { find: '@tauri-apps/api/event', replacement: path.join(__dirname, 'events.ts') },
      { find: '@', replacement: path.join(project, 'src') },
    ],
  },
  server: { host: '127.0.0.1', port: 1421, strictPort: true, fs: { allow: [project] } },
  build: { outDir: path.join(project, '.fixtures/workspace-preview'), emptyOutDir: true },
});
