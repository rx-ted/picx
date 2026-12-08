import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { cloudflare } from '@cloudflare/vite-plugin';
import fs from 'node:fs';

// Prefer wrangler.jsonc (local/real). For CI, either commit a sanitized wrangler.jsonc
// (no secrets) or pass WRANGLER_CONFIG explicitly. Avoid silent fallback to example,
// which can bake placeholder bindings into deploy output.
const wranglerConfig = process.env.WRANGLER_CONFIG || './wrangler.jsonc';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    cloudflare({ configPath: wranglerConfig }),
  ],
  server: {
    port: 8990,
    host: '0.0.0.0',
  },
});
