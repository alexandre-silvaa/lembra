/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// A API não tem prefixo: em produção o Caddy faz o mesmo que este proxy (serve tanto no dev quanto no preview).
const apiProxy = {
  '/api': {
    target: 'http://localhost:3000',
    rewrite: (path: string) => path.replace(/^\/api/, ''),
  },
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'lembra',
        short_name: 'lembra',
        lang: 'pt-BR',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        theme_color: '#1E2A78',
        background_color: '#F4F5F9',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], rollupFormat: 'iife' },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { proxy: apiProxy },
  preview: { port: 5173, strictPort: true, proxy: apiProxy }, // o preview serve o build (com service worker) e também repassa /api
  test: {
    environment: 'jsdom',
    globals: true,
    testTimeout: 20000, // jsdom + userEvent.type em máquina carregada (Windows) passa dos 5 s padrão sem haver defeito
    setupFiles: './src/test/setup.ts',
    css: { include: /shared\/styles\/index\.css/ }, // só o index.css é lido (contrast.test confere os tokens); o resto do CSS fica de fora
    // Sem o plugin PWA nos testes, o módulo virtual vira este stub.
    alias: { 'virtual:pwa-register/react': fileURLToPath(new URL('./src/test/pwa-register-stub.ts', import.meta.url)) },
  },
});
