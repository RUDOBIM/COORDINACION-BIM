import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import { defineConfig } from 'vite';

// CesiumJS (mapa 3D de «Mis proyectos»): sus archivos estáticos se copian a public/cesium
function cesiumStatic() {
  return {
    name: 'cesium-static',
    buildStart() {
      const src = path.resolve(__dirname, 'node_modules/cesium/Build/Cesium');
      const dst = path.resolve(__dirname, 'public/cesium');
      for (const d of ['Workers', 'ThirdParty', 'Assets', 'Widgets']) {
        if (!fs.existsSync(path.join(dst, d)) && fs.existsSync(path.join(src, d))) fs.cpSync(path.join(src, d), path.join(dst, d), { recursive: true });
      }
    },
  };
}

// base './' permite publicar en GitHub Pages con subdominio propio o en /<repo>/
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), cesiumStatic()],
  resolve: { alias: { '@': path.resolve(__dirname, '.') } },
  build: {
    chunkSizeWarningLimit: 6000,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          ifc: ['web-ifc', 'web-ifc-viewer'],
          pdf: ['jspdf', 'jspdf-autotable', 'html2canvas'],
          charts: ['recharts'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
});
