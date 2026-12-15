import { defineConfig } from 'vite';
import { readFileSync, rmSync } from 'node:fs';
import type { Plugin } from 'vite';
import { NETWORK } from './src/legal/config.ts';

/** Content Security Policy for the web build (W14). Not in dev (Vite injects inline scripts there) and not in the
 *  Android app (Capacitor injects its bridge; the app talks to no other host than the web build).
 *  connect-src: own origin, puddlehold.com, the chronicle worker named in /chronik.json and the Nostr relays of the duel. */
function csp(): Plugin {
  const chronik = (JSON.parse(readFileSync(new URL('../../chronik.json', import.meta.url), 'utf8')) as { api: string }).api;
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' https://puddlehold.com ${chronik} ${NETWORK.relays.join(' ')}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'csp-meta',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${policy}">`),
  };
}

// `vite build --mode app` builds the bundle for the Capacitor Android app: relative base.
// The web build has no service worker of its own since 20.11.2026: the site's /sw.js keeps the game
// offline when the player saves it from the menu; public/sw.js removes the old Zaunwacht worker.
export default defineConfig(({ mode }) => {
  const app = mode === 'app';
  const base = app ? './' : process.env.BASE ?? '/zaun/';
  return {
    base,
    build: {
      // older phones (iOS 14+, Chrome 87+): syntax is lowered; ZAU-45
      target: ['es2020', 'chrome87', 'safari14', 'firefox78', 'edge88'],
      // Phaser is ~1.2 MB on its own: a separate chunk caches across game updates and keeps the app chunk small
      rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'phaser', test: /node_modules[\\/]phaser[\\/]/ }] } } },
      chunkSizeWarningLimit: 1400,
    },
    plugins: app
      ? [{
        name: 'drop-legal-pages',
        // public/ is copied verbatim; the static legal pages have no place in the app
        closeBundle() {
          rmSync('dist/legal', { recursive: true, force: true }); // the app shows the same texts in-app
        },
      }]
      : [
        csp(),
      ],
  };
});
