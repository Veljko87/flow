import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Honour a harness-assigned port. Without this Vite always claims 5173,
    // which collides with any other Vite project running on this machine.
    port: Number(process.env.PORT) || 5173,
    proxy: {
      // The Express Claude proxy; keep in step with FLUXDOC_SERVER_PORT.
      '/api': `http://localhost:${process.env.FLUXDOC_SERVER_PORT ?? 5175}`,
    },
  },
});
