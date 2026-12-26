import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { plainPage } from './src/plain-page';

// Amplify sets both when it builds an app that has a backend. The publishable key is meant for browsers.
const backendUrl = process.env.AMPLIFY_BACKEND_URL ?? '';
const backendKey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? '';

/** Amplify can't set response headers for a static site, so the content policy goes in the page. */
const contentPolicy = (): Plugin => ({
  name: 'content-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      injectTo: 'head-prepend',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: [
          "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self' data:",
          `connect-src 'self' ${backendUrl && new URL(backendUrl).origin}`.trim(), "base-uri 'none'", "form-action 'none'",
        ].join('; '),
      },
    },
  ],
});

/** Fills the page with something to read before, or without, JavaScript. React replaces it when the app starts. */
const readable = (): Plugin => ({
  name: 'readable-without-javascript',
  apply: 'build',
  transformIndexHtml: { order: 'pre', handler: (html) => html.replace('<!-- plain page -->', plainPage) },
});

export default defineConfig({
  // Never tuck small fonts into the stylesheet as data: addresses. The security policy blocks those.
  build: { assetsInlineLimit: 0 },
  plugins: [react(), contentPolicy(), readable()],
  define: {
    'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(backendUrl),
    'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(backendKey),
  },
});
