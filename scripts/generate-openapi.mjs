import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)

const mod = await import('../functions/rest/[[route]].ts')
const app = mod.app

const doc = app.getOpenAPI31Document({
  openapi: '3.1.0',
  info: {
    title: 'roim-picx API',
    version: '1.0.0',
    description: 'Image hosting service API',
    license: { name: 'AGPL-3.0-only', url: 'https://www.gnu.org/licenses/agpl-3.0.html' },
  },
  servers: [{ url: '/rest', description: 'Current origin (/rest)' }],
})

function normalizePath(path) {
  return path
    .replace(/:([A-Za-z_][A-Za-z0-9_]*)\{\.\+\}/g, '{$1}')
    .replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}')
}

if (doc.paths) {
  const newPaths = {}
  for (const [p, val] of Object.entries(doc.paths)) {
    newPaths[normalizePath(p)] = val
  }
  doc.paths = newPaths
}

const publicPaths = new Set([
  '/rest/auth/config',
  '/rest/github/login',
  '/rest/checkToken',
  '/rest/steam/login',
  '/rest/steam/callback',
  '/rest/google/login',
  '/rest/google/callback',
  '/rest/share/{id}',
  '/rest/share/{id}/verify',
  '/rest/share/album/{token}',
  '/rest/share/album/{token}/verify',
  '/rest/albums/{id}/random',
  '/rest/list',
  '/rest/del/{id}',
  '/rest/delInfo/{token}',
  '/rest/delImage/{token}',
  '/rest/image/unlock',
  '/rest/{id}',
])

const usedOperationIds = new Set()
for (const [p, methods] of Object.entries(doc.paths || {})) {
  for (const [m, op] of Object.entries(methods || {})) {
    if (!op || typeof op !== 'object' || !['get','post','put','delete','patch'].includes(m)) continue
    if (!op.security && publicPaths.has(p)) op.security = []

    // ensure 4xx exists
    const has4xx = Object.keys(op.responses || {}).some((k) => /^4/.test(k))
    if (!has4xx) {
      op.responses = op.responses || {}
      op.responses['400'] = { description: 'Bad request' }
    }
    // ensure 2xx exists (redirect endpoints)
    const has2xx = Object.keys(op.responses || {}).some((k) => /^2/.test(k))
    if (!has2xx) {
      op.responses = op.responses || {}
      op.responses['200'] = { description: 'OK' }
    }

    if (!op.operationId) {
      const clean = p.replace(/^\/rest\//,'').replace(/[{}.+]/g,'').replace(/[^a-zA-Z0-9]+/g,'_').replace(/^_+|_+$/g,'')
      op.operationId = `${m}_${clean}`.toLowerCase()
    }
    let base = op.operationId
    let n = 2
    while (usedOperationIds.has(op.operationId)) {
      op.operationId = `${base}_${n++}`
    }
    usedOperationIds.add(op.operationId)
  }
}

const out = resolve(root, 'openapi.json')
writeFileSync(out, JSON.stringify(doc, null, 2) + '\n')
console.log(`Generated ${out}`)
