import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { cloudflare } from '@cloudflare/vite-plugin';
import fs from 'node:fs';

// wrangler.jsonc is the real (local/private) config and is gitignored.
// wrangler.example.jsonc is the committed template for CI/Cloudflare Builds.
const defaultConfig = fs.existsSync('./wrangler.jsonc')
  ? './wrangler.jsonc'
  : './wrangler.example.jsonc';
const wranglerConfig = process.env.WRANGLER_CONFIG || defaultConfig;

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
