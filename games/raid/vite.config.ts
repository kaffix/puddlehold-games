import { defineConfig } from "vitest/config";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import type { Plugin } from "vite";

// Atlas files keep their names from build to build, and GitHub Pages lets browsers and caches keep
// them for 10 minutes: without a version an update could pair old sheets with the new atlas.json.
// Each file is fetched with its own content hash, so only what changed is loaded again.
const ATLAS_DIR = "public/assets/atlas/";
const ATLAS_V: Record<string, string> = Object.fromEntries(
  readdirSync(ATLAS_DIR).map((f) => [f, createHash("sha256").update(readFileSync(ATLAS_DIR + f)).digest("hex").slice(0, 10)]),
);

// Start downloading the atlas index and the sheets boot needs (see src/main.ts) from an inline
// script, so they load in parallel with the game script instead of after it.
// src/engine/assets.ts picks the responses up from window.__atlasEarly.
const BOOT_GROUPS = ["world", "ui"];
function earlyBootSheets(): Plugin {
  return {
    name: "early-boot-sheets",
    transformIndexHtml() {
      const atlas = JSON.parse(readFileSync("public/assets/atlas/atlas.json", "utf8")) as {
        files: string[];
        sprites: Record<string, { f: number; g: string }>;
      };
      const files = new Set<number>();
      for (const e of Object.values(atlas.sprites)) if (BOOT_GROUPS.includes(e.g)) files.add(e.f);
      const names = ["atlas.json", ...[...files].sort((a, b) => a - b).map((f) => atlas.files[f])];
      const urls = names.map((n) => [n, `${n}?v=${ATLAS_V[n]}`]);
      const js =
        `window.__atlasEarly={};for(const [n,u] of ${JSON.stringify(urls)}){` +
        `const p=fetch("./assets/atlas/"+u);p.catch(()=>{});window.__atlasEarly[n]=p}`;
      return [{ tag: "script", children: js, injectTo: "head-prepend" as const }];
    },
  };
}

// Content-Security-Policy like the other Puddlehold games, for the published build only (the
// dev server needs its own websocket). The early-boot script above is allowed by its hash.
// Connections: this origin, puddlehold.com, the Chronik worker and the PeerJS broker; ICE
// (STUN/TURN) is not governed by CSP. localhost stays open for testing a build with ?api=.
function contentSecurityPolicy(): Plugin {
  return {
    name: "content-security-policy",
    apply: "build",
    enforce: "post",
    transformIndexHtml(html) {
      const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
        (m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`,
      );
      const csp = [
        "default-src 'self'",
        `script-src 'self' ${inline.join(" ")}`.trim(),
        "worker-src 'self' blob:",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        "media-src 'self' data: blob:",
        "connect-src 'self' https://puddlehold.com https://puddlehold-chronik.puddlehold.workers.dev https://0.peerjs.com wss://0.peerjs.com http://localhost:* http://127.0.0.1:*",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'none'",
      ].join("; ");
      // The policy only covers what comes after it, and the charset must come first: so the
      // order is charset, policy, then the inline scripts.
      const scripts = [...html.matchAll(/\s*<script>[\s\S]*?<\/script>/g)].map((m) => m[0].trim());
      const rest = html.replace(/\s*<script>[\s\S]*?<\/script>/g, "");
      const meta = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
      return rest.replace(/(<meta charset[^>]*>)/, `$1\n    ${[meta, ...scripts].join("\n    ")}`);
    },
  };
}

// The save key comes from an env var (GitHub Actions secret) so it never sits in the repo.
// The bundle carries it XOR-masked in two number lists, never as plain text.
const secret = Buffer.from(
  process.env.MUMPITZ_SAVE_SECRET ?? "nur-fuer-entwicklung-nicht-veroeffentlichen",
  "utf8",
);
const mask = randomBytes(secret.length);
const masked = secret.map((b, i) => b ^ mask[i]);

export default defineConfig(({ command }) => {
  // A release build without the real key would produce saves no other build can read.
  if (command === "build" && process.env.CI && !process.env.MUMPITZ_SAVE_SECRET) throw new Error("MUMPITZ_SAVE_SECRET is not set");
  return {
    base: "./",
    plugins: [earlyBootSheets(), contentSecurityPolicy()],
    define: {
      __SAVE_K1__: JSON.stringify(Array.from(masked)),
      __SAVE_K2__: JSON.stringify(Array.from(mask)),
      __ATLAS_V__: JSON.stringify(ATLAS_V),
    },
    build: { target: "es2022", chunkSizeWarningLimit: 4000 },
    test: {
      environment: "node",
      include: ["tests/**/*.test.ts"],
      setupFiles: ["tests/setup.ts"],
    },
  };
});
