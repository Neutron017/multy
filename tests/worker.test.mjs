import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import worker from '../worker.mjs'
const db = new Map()
let seq = 0,
  conflicts = 0,
  block = false
const env = {
  BUCKET: {
    async head(key) {
      return db.has(key) ? { etag: db.get(key).etag } : null
    },
    async get(key) {
      const rec = db.get(key)
      if (!rec) return null
      return { etag: rec.etag, body: rec.blob.stream(), json: async () => JSON.parse(await rec.blob.text()) }
    },
    async put(key, value, options) {
      await new Promise((resolve) => setTimeout(resolve, 10))
      const record = db.get(key)
      const check = options?.onlyIf
      if (key.endsWith('.json')) assert(check)
      if (
        check &&
        (block ||
          (check instanceof Headers
            ? check.get('if-none-match') === '*' && record
            : record?.etag !== check.etagMatches))
      ) {
        conflicts++
        return null
      }
      const rec = { blob: new Blob([value]), etag: String(++seq) }
      db.set(key, rec)
      return rec
    },
    async delete(key) {
      db.delete(key)
    },
  },
  ASSETS: {
    async fetch(request) {
      const path = new URL(request.url).pathname
      if (path.startsWith('/seed-files/'))
        return new Response(await readFile(new URL('..' + path, import.meta.url)))
      return new Response('ASSET')
    },
  },
}
let mf
if (process.env.MINIFLARE) {
  const { Miniflare } = await import('miniflare')
  const { build } = await import('../node_modules/esbuild/lib/main.js')
  const result = await build({ entryPoints: ['worker.mjs'], bundle: true, format: 'esm', write: false })
  mf = new Miniflare({
    modules: true,
    script: result.outputFiles[0].text,
    compatibilityDate: '2026-03-01',
    r2Buckets: ['BUCKET'],
    serviceBindings: { ASSETS: (r) => env.ASSETS.fetch(r) },
  })
}
const actor =
  (name) =>
  async (path, method = 'GET', body, status = 200, headers = {}) => {
    if (name) headers['oai-authenticated-user-id'] = name
    if (body && !(body instanceof FormData)) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(body)
    }
    const req = new Request('https://multy.example' + path, { method, headers, body })
    const res = mf
      ? await mf.dispatchFetch(req.url, {
          method,
          headers: req.headers,
          body: body ? await req.arrayBuffer() : undefined,
        })
      : await worker.fetch(req, env, {})
    const v = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text()
    assert.equal(res.status, status, method + ' ' + path + ' ' + JSON.stringify(v).slice(0, 200))
    return v
  }
const a = actor('alice'),
  b = actor('bob')
assert.equal(await actor()('/'), 'ASSET')
await actor()('/api/state', 'GET', undefined, 401)
const s = await a('/api/state')
assert(s.demo && s.user.admin && s.user.id.length === 64)
assert(s.user.id !== (await b('/api/state')).user.id)
for (const m of s.materials) assert((await a('/api/materials/' + m.id + '/preview')).startsWith('%PDF'))
await a('/api/posts', 'POST', { kind: 'task', title: 'Привет' }, 403, { origin: 'https://foreign.example' })
await Promise.all([0, 1, 2, 3, 4].map((i) => a('/api/posts', 'POST', { kind: 'task', title: 'Задача ' + i })))
const s2 = await a('/api/state')
assert.equal(s2.posts.length, s.posts.length + 5)
assert.equal((await b('/api/state')).posts.length, s.posts.length)
if (!mf) assert(conflicts > 0)
const p = s2.posts[0].id
assert.deepEqual((await a('/api/done/' + p, 'PUT', { done: true })).done, [p])
assert.deepEqual((await a('/api/posts/' + p, 'DELETE')).done, [])
const form = new FormData()
form.set('subject', 'Математика')
form.set('title', 'Текст')
form.set('type', 'lecture')
form.set('file', new Blob(['Привет']), 'Тест.txt')
const m = (await a('/api/materials', 'POST', form)).materials[0]
assert.equal(m.filename, 'Тест.txt')
assert.equal(await a('/api/materials/' + m.id + '/preview'), 'Привет')
assert.equal(await a('/api/materials/' + m.id + '/download'), 'Привет')
await b('/api/materials/' + m.id + '/preview', 'GET', undefined, 404)
assert.deepEqual((await a('/api/favorites/' + m.id, 'PUT', { favorite: true })).favorites, [m.id])
assert.deepEqual((await a('/api/materials/' + m.id, 'DELETE')).favorites, [])
await a('/api/schedule', 'PUT', { subjects: ['Биология'], lessons: [{ index: 5 }] })
await a('/api/scores/' + encodeURIComponent('Оценки / Мир'), 'PUT', { att: 91 })
const s3 = await a('/api/state')
assert.equal(s3.scores['Оценки / Мир'].att, 91)
assert.equal(s3.schedule.lessons[0].index, 5)
if (!mf) {
  block = true
  await a('/api/materials', 'POST', form, 409)
  assert.equal(db.size, 1)
  assert.deepEqual(await a('/api/state'), s3)
  block = false
}
console.log(
  'OK: worker mock, 2 private accounts, seed previews, CRUD, stale concurrent writes and rollback. Collisions:',
  conflicts,
)
const third = actor('charlie')
const member = await a('/api/group', 'POST', { name: 'Староста', code: '' })
assert(member.user.admin && member.groupCode && member.hosted && !member.demo)
assert(!member.posts.length && !member.materials.length)
const code = member.groupCode
await a('/api/group', 'POST', { name: 'Вторая', code: '' }, 409)
await b('/api/group', 'POST', { name: 'Вася', code: 'oops' }, 400)
await b('/api/group', 'POST', { name: 'Вася', code: crypto.randomUUID() }, 404)
const regular = await b('/api/group', 'POST', { name: 'Вася', code })
assert(!regular.user.admin && regular.hosted && !regular.demo)
assert(!JSON.stringify(regular).includes(code) && !regular.personal && !regular.founder)
const task = (await a('/api/posts', 'POST', { kind: 'task', title: 'Математика' })).posts[0]
assert.equal((await b('/api/state')).posts[0].title, 'Математика')
await b('/api/posts/' + task.id, 'DELETE', undefined, 403)
await b('/api/schedule', 'PUT', { subjects: ['Биология'], lessons: [{ index: 5 }] }, 403)
await a('/api/schedule', 'PUT', { subjects: ['Биология'], lessons: [{ index: 5 }] })
const material = (await b('/api/materials', 'POST', form)).materials[0]
assert.equal(await a('/api/materials/' + material.id + '/download'), 'Привет')
await third('/api/materials/' + material.id + '/download', 'GET', undefined, 404)
await b('/api/done/' + task.id, 'PUT', { done: true })
await b('/api/favorites/' + material.id, 'PUT', { favorite: true })
await b('/api/scores/math', 'PUT', { att: 95 })
const aOnly = await a('/api/state')
assert.deepEqual(aOnly.scores, {})
assert.deepEqual(aOnly.done, [])
assert.deepEqual(aOnly.favorites, [])
assert(!aOnly.personal)
await a('/api/scores/math', 'PUT', { att: 45 })
const bOnly = await b('/api/state')
assert.deepEqual(bOnly.scores, { math: { att: 95 } })
assert.deepEqual(bOnly.done, [task.id])
assert.deepEqual(bOnly.favorites, [material.id])
assert.deepEqual(bOnly.schedule.subjects, ['Биология'])
assert.deepEqual(await a('/api/leave', 'POST', {}), s3)
await a('/api/materials/' + material.id + '/download', 'GET', undefined, 404)
const back = await a('/api/group', 'POST', { name: 'Староста', code })
assert(back.user.admin && back.groupCode === code && back.scores.math.att === 45)
await b('/api/leave', 'POST', {})
assert.deepEqual(await b('/api/group', 'POST', { name: 'Вася', code }), bOnly)
await a('/api/posts/' + task.id, 'DELETE')
await a('/api/materials/' + material.id, 'DELETE')
assert.deepEqual((await b('/api/state')).favorites, [])
assert.deepEqual((await b('/api/state')).done, [])
console.log('OK: hosted private groups, joining, roles, private marks/scores, leave & rejoin, admin controls')
if (mf) await mf.dispose()
