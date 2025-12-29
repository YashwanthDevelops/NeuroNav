// vite.config.js - Vite configuration for Neuronav project
// This config exports a plain object using defineConfig for clarity and future extensibility.
import { defineConfig } from 'vite';

export default defineConfig({
    // Root directory of the project (default is process.cwd())
    root: '.',
    // Server configuration for development
    server: {
        port: 5173,
        open: true,
    },
    // Build options
    build: {
        outDir: 'dist',
        sourcemap: true,
    },
    // Optimize dependencies if needed (e.g., face-api.js)
    optimizeDeps: {
        include: ['face-api.js'],
    },
});
