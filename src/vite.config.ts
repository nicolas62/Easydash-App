import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Single source of truth for the version: package.json
const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf-8'));
const APP_VERSION: string = pkg.version;

/** Emits /version.json at build time (no more hand-maintained copy in public/). */
const versionJson = (): Plugin => ({
  name: 'easydash-version-json',
  apply: 'build',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'version.json',
      source: `${JSON.stringify({ version: APP_VERSION }, null, 2)}\n`,
    });
  },
});

export default defineConfig(() => {
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        headers: {
          'Cross-Origin-Opener-Policy': 'same-origin-allow-popups'
        }
      },
      plugins: [
        react(),
        versionJson(),
        VitePWA({
          registerType: 'autoUpdate',
          strategies: 'injectManifest',
          srcDir: 'src',
          filename: 'sw.ts',
          injectManifest: {
            globPatterns: ['**/*.{js,css,html,ico,svg,png,woff2}'],
          },
          manifest: {
            id: '/',
            name: 'EasyDash – Dashboard Jeedom',
            short_name: 'EasyDash',
            description: 'Interface domotique moderne et personnalisable pour Jeedom. Idéal pour tablette murale et smartphone.',
            lang: 'fr',
            start_url: '/',
            scope: '/',
            display: 'standalone',
            // Wall tablets are often in landscape: never force an orientation
            orientation: 'any',
            theme_color: '#121212',
            background_color: '#121212',
            categories: ['utilities', 'productivity'],
            icons: [
              { src: '/pwa-192.png', type: 'image/png', sizes: '192x192', purpose: 'any' },
              { src: '/pwa-512.png', type: 'image/png', sizes: '512x512', purpose: 'any' },
              { src: '/pwa-maskable-512.png', type: 'image/png', sizes: '512x512', purpose: 'maskable' },
            ],
          },
        })
      ],
      define: {
        __APP_VERSION__: JSON.stringify(APP_VERSION),
      },
      esbuild: {
        // Debug logs are dropped from the production bundle (warnings and errors are kept)
        pure: ['console.log', 'console.info', 'console.debug'],
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      },
      build: {
        rollupOptions: {
          output: {
            manualChunks: {
              'vendor-react': ['react', 'react-dom', 'react-router-dom', 'react-helmet-async'],
              'vendor-charts': ['recharts'],
              'vendor-dnd': ['@dnd-kit/core', '@dnd-kit/sortable', '@dnd-kit/utilities'],
              'vendor-icons': ['lucide-react'],
            }
          }
        }
      }
    };
});
