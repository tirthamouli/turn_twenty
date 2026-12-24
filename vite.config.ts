import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const COOP_COEP_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
} as const;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5173,
    headers: COOP_COEP_HEADERS,
  },
  preview: {
    host: true,
    port: 4173,
    headers: COOP_COEP_HEADERS,
  },
  worker: {
    format: 'es',
  },
});
