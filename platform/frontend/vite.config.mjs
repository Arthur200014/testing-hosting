import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  define: {'process.env.NODE_ENV': JSON.stringify('production')},
  build: {
    lib: {entry: 'src/agenda.tsx', formats: ['es'], fileName: () => 'sa06-agenda-bundle.mjs'},
    sourcemap: false,
    minify: 'esbuild',
    emptyOutDir: true
  }
});
