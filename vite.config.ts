import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ['maplibre-gl'],
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        manualChunks: {
          mapbox: ['mapbox-gl'],
          maplibre: ['maplibre-gl'],
          vendor: ['react', 'react-dom', 'lucide-react'],
        },
      },
    },
  },
})
