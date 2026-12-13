import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Capacitor espera la web compilada en www/ (webDir del config).
  build: {
    outDir: 'www',
    emptyOutDir: true,
  },
  server: {
    host: true,
    port: 5173
  }
})
