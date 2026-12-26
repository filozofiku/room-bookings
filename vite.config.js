import { defineConfig } from 'vite';
export default defineConfig({ base: './', build:{rollupOptions:{input:{booking:'index.html',teaching:'teaching.html'}}} });
