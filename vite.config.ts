import { defineConfig } from 'vite';

// Relative base: the build works under any path, e.g. https://name.github.io/repo/
export default defineConfig({ base: './', build: { target: 'es2022' } });
