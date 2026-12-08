import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { cloudflare } from '@cloudflare/vite-plugin';
import fs from 'node:fs';

// wrangler.jsonc is committed (sanitized, no secrets). Local secrets go in .dev.vars (gitignored).
// WRANGLER_CONFIG can override for special cases.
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
