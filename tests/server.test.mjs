import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdtempSync, cpSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'
const dir = mkdtempSync(join(tmpdir(), 'multy-test-'))
copyFileSync(join(import.meta.dirname, '../server.mjs'), join(dir, 'server.mjs'))
copyFileSync(join(import.meta.dirname, '../server-shared.mjs'), join(dir, 'server-shared.mjs'))
for (const file of ['isu.mjs', 'sync.mjs', 'src'])
  cpSync(join(import.meta.dirname, '..', file), join(dir, file), { recursive: true })
mkdirSync(join(dir, 'dist', 'client'), { recursive: true })
mkdirSync(join(dir, 'seed-files'))
writeFileSync(join(dir, 'dist/client/index.html'), '<!DOCTYPE html>')
writeFileSync(join(dir, 'seed-files/тест.txt'), 'Привет')
writeFileSync(
  join(dir, 'seed.mjs'),
  "export default {materials:[{id:'m1',filename:'тест.txt'}],posts:[{id:'p1'}],done:['p1'],favorites:['m1'],scores:{Math:{a:42}}}",
)
async function start(demo, isu = false) {
  const proc = spawn(process.execPath, ['server.mjs'], {
    cwd: dir,
    env: {
      ...process.env,
      MULTY_DATA_DIR: join(dir, isu ? 'isu-db' : 'db'),
      PORT: '0',
      HOST: '127.0.0.1',
      MULTY_AUTH: isu ? 'isu' : 'local',
      MULTY_ADMIN_LOGIN: '12345678',
      MULTY_ISU_KEY: isu ? Buffer.alloc(32, 42).toString('base64') : '',
      MULTY_CODE: demo ? '' : 'group',
      MULTY_ADMIN_CODE: demo ? '' : 'admin',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
    windowsHide: true,
  })
  const [message] = await Promise.race([once(proc.stdout, 'data'), once(proc, 'exit')])
  const base = message.toString().match(/http:\/\/\S+/)[0]
  function client() {
    let cookie
    return async function api(path, method = 'GET', data, status = 200, headers = {}) {
      if (cookie) headers.cookie = cookie
      let body = data
      if (data && !(data instanceof FormData)) {
        headers['content-type'] = 'application/json'
        body = JSON.stringify(data)
      }
      const res = await fetch(base + path, { method, headers, body })
      const val = res.headers.get('content-type').includes('json') ? await res.json() : await res.text()
      assert.equal(res.status, status, path + ' ' + method + ' ' + JSON.stringify(val).slice(0, 200))
      if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
      return val
    }
  }
  return {
    client,
    stop: async () => {
      proc.kill()
      await once(proc, 'exit')
    },
  }
}
const pin = 'особыйпароль'
function file(name = 'Лекция дня.txt', content = 'Заметки') {
  const form = new FormData()
  form.set('title', 'Пример файла')
  form.set('subject', 'Технологии')
  form.set('type', 'lecture')
  form.set('file', new Blob([content], { type: 'text/html' }), name)
  return form
}
const demo = await start(true)
try {
  const a = demo.client()
  const state = await a('/api/state')
  assert(state.demo && state.user.admin)
  assert.deepEqual(state.done, ['p1'])
  assert.deepEqual(state.favorites, ['m1'])
  assert.equal(state.scores.Math.a, 42)
  assert.equal(await a('/api/materials/m1/preview'), 'Привет')
  assert.equal(await a('/foo'), '<!DOCTYPE html>')
  await a('/api/posts/p1', 'DELETE')
  await a('/api/materials', 'POST', file())
} finally {
  await demo.stop()
}
const group = await start(false)
try {
  const a = group.client(),
    b = group.client(),
    admin = group.client()
  assert.deepEqual(await a('/api/state'), { user: null, demo: false })
  await a('/api/posts', 'POST', {}, 401)
  await a('/api/login', 'POST', { name: 'Ася', pin, code: 'bad' }, 403)
  const s = await a('/api/login', 'POST', { name: 'Ася', pin, code: 'group' })
  assert.equal(s.ranking[0].place, null)
  assert.equal(s.sync.configured, false)
  await a('/api/isu/refresh', 'POST', {}, 503)
  await a('/api/scores/missing', 'PUT', { att: 101, base: 0 }, 400)
  await a('/api/scores/invalid', 'PUT', { att: 70, base: 20, details: { current1: {} } }, 400)
  assert(!s.demo && !s.user.admin && !s.posts.length && !s.materials.length)
  await b('/api/login', 'POST', { name: 'ася', pin: 'неверный', code: 'group' }, 403)
  await b('/api/login', 'POST', { name: 'Вася', pin, code: 'group' })
  assert((await admin('/api/login', 'POST', { name: 'Катя', pin, code: 'admin' })).user.admin)
  const peer = (await b('/api/state')).user.id
  const profile = {
    bio: 'Лабораторные по четвергам',
    cover: 'city',
    frame: 'orbit',
    chatBg: 'tide',
    rankBg: 'nebula',
  }
  await group.client()('/api/profile', 'PUT', profile, 401)
  await a('/api/profile', 'PUT', { ...profile, frame: 'invalid' }, 400)
  await a('/api/profile', 'PUT', { ...profile, rankBg: '__proto__' }, 400)
  await a('/api/profile', 'PUT', { ...profile, chatBg: 'invalid' }, 400)
  await a('/api/profile', 'PUT', { ...profile, cover: '__proto__' }, 400)
  await a('/api/profile', 'PUT', { ...profile, bio: 'x'.repeat(141) }, 400)
  await a('/api/profile', 'PUT', { ...profile, photo: 'invalid' }, 400)
  await a('/api/profile', 'PUT', { ...profile, uid: peer, role: 'admin', name: 'Подмена' })
  const viewer = await b('/api/state')
  assert.deepEqual(
    viewer.members.find((m) => m.id === s.user.id),
    {
      ...profile,
      id: s.user.id,
      avatar: null,
      name: 'Ася',
      role: 'student',
    },
  )
  assert.equal(viewer.members.find((m) => m.id === peer).frame, null)
  assert(viewer.ranking.filter((row) => !row.me).every((row) => !('id' in row)))
  assert((await admin('/api/state')).ranking.some((row) => row.id === s.user.id))
  await a('/api/roles/' + peer, 'PUT', { role: 'leader' }, 403)
  await admin('/api/roles/' + peer, 'PUT', { role: 'leader' })
  assert.equal((await b('/api/state')).user.role, 'leader')
  await b('/api/roles/' + s.user.id, 'PUT', { role: 'leader' }, 403)
  await a('/api/chat/' + peer, 'POST', { text: 'secret' })
  assert.equal((await b('/api/chat/' + s.user.id)).messages[0].content, 'secret')
  assert.equal((await admin('/api/chat/' + peer)).messages.length, 0)
  assert.equal((await admin('/api/chat/' + s.user.id)).messages.length, 0)
  await a('/api/chat/group', 'POST', { text: 'public' })
  assert.equal((await admin('/api/chat/group')).messages[0].content, 'public')
  await group.client()('/api/stickers', 'GET', undefined, 401)
  await a('/api/chat/group', 'POST', { sticker: '__proto__' }, 400)
  await a('/api/chat/group', 'POST', { sticker: 'pass', text: 'mixed' }, 400)
  await a('/api/chat/group', 'POST', { sticker: 'pass' })
  assert.equal((await b('/api/chat/group')).messages.at(-1).sticker, 'pass')
  assert.equal((await b('/api/chat/' + s.user.id)).messages.length, 1)
  const direct = '/api/chat/' + peer
  const secret = (await a(direct)).messages[0]
  await a('/api/chat/group', 'POST', { text: 'no', replyTo: secret.id }, 404)
  await admin(direct + '/reaction/' + secret.id, 'PUT', { emoji: '👍' }, 404)
  await a(direct + '/reaction/' + secret.id, 'PUT', { emoji: 'invalid' }, 400)
  const response = await a(direct, 'POST', { text: 'ответ', replyTo: secret.id })
  assert.equal(response.messages.at(-1).parentText, 'secret')
  await a(direct + '/reaction/' + secret.id, 'PUT', { emoji: '🔥' })
  const reactions = await b('/api/chat/' + s.user.id + '/reaction/' + secret.id, 'PUT', { emoji: '🔥' })
  assert.deepEqual(reactions.counts, [{ mid: secret.id, emoji: '🔥', total: 2, mine: 1 }])
  await a(direct + '/reaction/' + secret.id, 'PUT', { emoji: '👍' })
  assert.equal((await a(direct)).counts.length, 2)
  await a(direct + '/reaction/' + secret.id, 'PUT', { emoji: null })
  assert.deepEqual((await a(direct)).counts, [{ mid: secret.id, emoji: '🔥', total: 1, mine: 0 }])
  assert.deepEqual((await admin('/api/chat/group')).counts, [])
  const peerChat = '/api/chat/' + s.user.id
  const shared = '/api/chat/group'
  const original = (await a(shared, 'POST', { text: 'Черновик' })).messages.at(-1)
  await b(shared + '/edit/' + original.id, 'PUT', { text: 'Чужое' }, 403)
  await admin(shared + '/delete/' + original.id, 'DELETE', null, 403)
  await a(shared + '/edit/' + original.id, 'PUT', { text: ' ' }, 400)
  await a(shared + '/pin/' + original.id, 'PUT', { pinned: true }, 403)
  await b(shared + '/pin/' + original.id, 'PUT', { pinned: true })
  const pinned = await admin(shared + '/pin/' + original.id, 'PUT', { pinned: true })
  assert.equal(pinned.pins.length, 1)
  await a(shared + '/edit/' + original.id, 'PUT', { text: 'Итог', version: null })
  await a(shared + '/edit/' + original.id, 'PUT', { text: 'Устаревший текст', version: null }, 409)
  assert.equal((await admin(shared)).pins[0].content, 'Итог')
  await admin(shared + '/pin/' + original.id, 'PUT', { pinned: false })
  assert.equal((await a(shared)).pins.length, 0)
  await b(peerChat + '/pin/' + secret.id, 'PUT', { pinned: true })
  assert.equal((await a(direct)).pins[0].id, secret.id)
  assert.equal((await admin(direct)).pins.length, 0)
  await admin(direct + '/forward/' + secret.id, 'POST', { peer: 'group' }, 404)
  await b(peerChat + '/forward/' + secret.id, 'POST', { peer: 'group' })
  const copy = (await admin(shared)).messages.at(-1)
  assert.equal(copy.sender, peer)
  assert.equal(copy.forwardedFrom, s.user.name)
  assert.equal(copy.parentId, null)
  await b(shared + '/edit/' + copy.id, 'PUT', { text: 'Подмена' }, 403)
  await b(peerChat + '/delete/' + secret.id, 'DELETE', null, 403)
  const prior = (await b(peerChat)).revision
  const revised = await a(direct + '/edit/' + secret.id, 'PUT', { text: 'Изменено' })
  assert.equal(revised.messages[1].parentText, 'Изменено')
  assert(revised.messages[0].edited)
  const removed = await a(direct + '/delete/' + secret.id, 'DELETE')
  assert(!removed.pins.length && !removed.counts.length)
  assert.equal(removed.messages[0].parentDeleted, 1)
  assert.equal(removed.messages[0].parentText, null)
  const diff = await b(peerChat, 'GET', null, 200, { 'X-Chat-Revision': String(prior) })
  assert.deepEqual(diff.changes, [{ mid: secret.id, content: null, edited: null }])
  assert.equal((await admin(shared)).messages.at(-1).content, secret.content)
  await b(shared + '/delete/' + copy.id, 'DELETE')
  const fake = new FormData()
  fake.set('file', new Blob(['not a video'], { type: 'video/mp4' }), 'x.mp4')
  await a(direct, 'POST', fake, 415)
  await a(direct, 'POST', file(), 415)
  for (const type of ['attestation', 'exam']) {
    const f = file()
    f.set('type', type)
    const result = await a('/api/materials', 'POST', f)
    await b('/api/materials/' + result.materials.find((m) => m.type === type).id, 'DELETE')
  }
  await admin('/api/roles/' + peer, 'PUT', { role: 'student' })
  await a('/api/posts', 'POST', { kind: 'task', title: 'Привет' }, 403, { origin: 'https://example.org' })
  await a('/api/posts', 'POST', { kind: 'notice', title: 'Привет', url: 'javascript:xxx' }, 400)
  await a('/api/posts', 'POST', { kind: 'task', title: 'Привет', due: '2026-02-29' }, 400)
  const p = (
    await a('/api/posts', 'POST', { kind: 'task', title: 'Привет', due: '2028-02-29', pinned: true })
  ).posts[0]
  assert.equal(p.author, 'Ася')
  assert.equal((await b('/api/state')).posts[0].id, p.id)
  await b('/api/posts/' + p.id, 'DELETE', null, 403)
  assert.deepEqual((await b('/api/done/' + p.id, 'PUT', { done: true })).done, [p.id])
  assert.deepEqual((await a('/api/state')).done, [])
  await b('/api/logout', 'POST')
  await b('/api/done/' + p.id, 'PUT', { done: true }, 401)
  assert.deepEqual((await b('/api/login', 'POST', { name: 'Вася', pin, code: 'group' })).done, [p.id])
  await admin('/api/posts/' + p.id, 'DELETE')
  assert.deepEqual((await b('/api/state')).done, [])
  await a('/api/scores/' + encodeURIComponent('История / Наука'), 'PUT', { attendance: 80, bonus: 4 })
  assert.equal((await a('/api/state')).scores['История / Наука'].attendance, 80)
  assert.deepEqual((await b('/api/state')).scores, {})
  await a('/api/schedule', 'PUT', {}, 403)
  await admin('/api/schedule', 'PUT', { subjects: ['Биология'], lessons: [{ index: 5 }] })
  assert.deepEqual((await a('/api/state')).schedule.lessons, [{ index: 5 }])
  await a('/api/materials', 'POST', file('bad.html'), 400)
  await a('/api/materials', 'POST', file('bad.docx', ''), 400)
  await a('/api/materials', 'POST', file('big.pdf', Buffer.alloc(30 * 1024 * 1024 + 1)), 413)
  const m = (await a('/api/materials', 'POST', file())).materials[0]
  assert.equal(m.filename, 'Лекция дня.txt')
  assert.equal(await b('/api/materials/' + m.id + '/preview'), 'Заметки')
  assert.equal(await b('/api/materials/' + m.id + '/download'), 'Заметки')
  await group.client()('/api/materials/' + m.id + '/download', 'GET', null, 401)
  await b('/api/materials/' + m.id, 'DELETE', null, 403)
  assert.deepEqual((await b('/api/favorites/' + m.id, 'PUT', { favorite: true })).favorites, [m.id])
  assert.deepEqual((await a('/api/state')).favorites, [])
  await a('/api/materials/' + m.id, 'DELETE')
  await b('/api/materials/' + m.id + '/download', 'GET', null, 404)
  assert.deepEqual((await b('/api/state')).favorites, [])
} finally {
  await group.stop()
}
const resumed = await start(true)
try {
  const s = await resumed.client()('/api/state')
  assert(s.demo && s.materials.length === 2 && !s.posts.length)
} finally {
  await resumed.stop()
}
console.log(
  'OK: demo/group isolation, registration, permissions, sessions, posts, scores, schedule, uploads, limits, cascade, persistence',
)

// Use an isolated portal fixture to keep the first grade read pending across logout.
writeFileSync(
  join(dir, 'isu.mjs'),
  `
export class PortalError extends Error {}
let first=true
export async function readISU({credentials, onVerified, signal, subjects}){
  if(credentials.password!=='fixture') throw new PortalError('Invalid password')
  const storage={test:true}
  onVerified('Test Student',storage)
  if(first){
    first=false
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
    throw new PortalError('Old refresh')
  }
  return {storage,records:subjects.map(subject=>({subject,att:100,base:44}))}
}
`,
)
const isu = await start(false, true)
try {
  const api = isu.client()
  const data = { login: '12345678', password: 'fixture', consent: true }
  const a = await api('/api/login', 'POST', data)
  assert(a.sync.busy)
  await api('/api/logout', 'POST', {})
  assert.equal((await api('/api/state')).user, null)
  await api('/api/login', 'POST', { ...data, password: 'invalid' }, 502)
  const b = await api('/api/login', 'POST', data)
  assert.equal(b.user.id, a.user.id)
  assert(b.user.admin)
  const state = await api('/api/state')
  assert.equal(state.sync.count, 10)
  assert.equal(state.sync.error, '')
  console.log('OK: logout and immediate login while previous sync is pending')
} finally {
  await isu.stop()
}
