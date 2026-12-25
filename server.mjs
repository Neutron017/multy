// Node 24. The demo and the private group never share a database.
import { migrateChat, chatRoom, changeMessage, chatStatus } from './src/chat-actions.mjs'
import { reactions, mediaLimit } from './src/chat-options.mjs'
import { attachment, sendAttachment } from './src/chat-files.mjs'
import { pack, effects, sounds, sampleRate, maxSeconds } from './src/stickers.mjs'
import { covers, frames, backgrounds } from './src/profile-options.mjs'
import { setupSync } from './sync.mjs'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { createHash, createHmac, pbkdf2, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import {
  MB,
  check,
  field,
  isObject,
  extension,
  types,
  postRecord,
  materialRecord,
  fileHeaders,
  scheduleRecord,
  scoreSubject,
} from './server-shared.mjs'
import { basename, extname, join, resolve, sep } from 'node:path'

const env = process.env
const isuOnly = env.MULTY_AUTH === 'isu' || (!!env.MULTY_ISU_KEY && env.MULTY_AUTH !== 'local')
if (isuOnly && !env.MULTY_ISU_KEY) throw Error('Для входа через ИСУ нужен MULTY_ISU_KEY')
const demo = !isuOnly && !env.MULTY_CODE
const host = env.HOST || '127.0.0.1'
const port = Number(env.PORT || 3000)
const loopback = ['localhost', '127.0.0.1', '::1', '[::1]']
if (demo && (!loopback.includes(host) || env.MULTY_ADMIN_CODE)) {
  throw Error('Для группового доступа задайте MULTY_CODE. Демо доступно только локально.')
}
if (!demo && !isuOnly && env.MULTY_CODE === env.MULTY_ADMIN_CODE) {
  throw Error('MULTY_ADMIN_CODE должен отличаться от кода группы.')
}

const root = import.meta.dirname
const client = join(root, 'dist', 'client')
const data = resolve(env.MULTY_DATA_DIR || join(root, 'data'))
const quota = Number(env.MULTY_QUOTA_MB || 2048) * MB
if (!Number.isSafeInteger(quota) || quota <= 0) throw Error('Неверный MULTY_QUOTA_MB')
mkdirSync(data, { recursive: true, mode: 0o700 })
const db = new DatabaseSync(join(data, demo ? 'demo.sqlite' : 'group.sqlite'))
db.exec(`
  PRAGMA foreign_keys=ON;
  PRAGMA busy_timeout=5000;
  PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, login TEXT UNIQUE, name TEXT, salt TEXT, hash BLOB, admin INTEGER
  );
  CREATE TABLE IF NOT EXISTS profiles (
    uid TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    bio TEXT NOT NULL, frame TEXT NOT NULL, cover TEXT NOT NULL, avatar TEXT UNIQUE, photo BLOB
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, uid TEXT REFERENCES users(id), expires INTEGER
  );
  CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY, kind TEXT, owner TEXT, payload TEXT
  );
  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE, content BLOB
  );
  CREATE TABLE IF NOT EXISTS leaders(uid TEXT PRIMARY KEY REFERENCES users(id));
  CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT, sender TEXT REFERENCES users(id), content TEXT, created INTEGER);
  CREATE TABLE IF NOT EXISTS chat_media (
    mid INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, type TEXT NOT NULL, bytes BLOB NOT NULL
  );
  CREATE TABLE IF NOT EXISTS chat_reactions (
    mid INTEGER REFERENCES messages(id) ON DELETE CASCADE,
    uid TEXT REFERENCES users(id), emoji TEXT NOT NULL, PRIMARY KEY(mid,uid)
  );
  CREATE TABLE IF NOT EXISTS stickers (
    id TEXT PRIMARY KEY, owner TEXT REFERENCES users(id), name TEXT, effect TEXT, sound TEXT,
    image BLOB NOT NULL, audio BLOB, removed INTEGER DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS chat_history ON messages(room,id);
  CREATE TABLE IF NOT EXISTS marks (
    uid TEXT REFERENCES users(id), id TEXT REFERENCES records(id) ON DELETE CASCADE,
    PRIMARY KEY(uid, id)
  );
  CREATE TABLE IF NOT EXISTS scores (
    uid TEXT REFERENCES users(id), subject TEXT, payload TEXT, PRIMARY KEY(uid, subject)
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, payload TEXT);
`)

const get = (sql, ...args) => db.prepare(sql).get(...args)
const all = (sql, ...args) => db.prepare(sql).all(...args)
const run = (sql, ...args) => db.prepare(sql).run(...args)
function transaction(fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    fn()
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
// Upgrade existing group databases without replacing photos or user records.
transaction(() => {
  if (!all('PRAGMA table_info(messages)').some((c) => c.name === 'replyTo'))
    db.exec('ALTER TABLE messages ADD COLUMN replyTo INTEGER REFERENCES messages(id)')
  if (!all('PRAGMA table_info(messages)').some((c) => c.name === 'sticker'))
    db.exec('ALTER TABLE messages ADD COLUMN sticker TEXT')
  migrateChat(db, all('PRAGMA table_info(messages)'))
  db.exec('CREATE INDEX IF NOT EXISTS sticker_rooms ON messages(sticker,room)')
  const columns = all('PRAGMA table_info(profiles)')
  for (const column of ['chatBg', 'rankBg']) {
    if (!columns.some((c) => c.name === column))
      db.exec(`ALTER TABLE profiles ADD COLUMN ${column} TEXT NOT NULL DEFAULT 'plain'`)
  }
})
function save(kind, row, bytes) {
  run('INSERT INTO records VALUES (?,?,?,?)', row.id, kind, row.authorId, JSON.stringify(row))
  if (bytes) run('INSERT INTO files VALUES (?,?)', row.id, bytes)
}

// Import examples once. Restarting the process preserves edits and deletions.
const guest = { id: 'demo', name: 'Студент', admin: true }
if (demo && !get('SELECT id FROM users WHERE id=?', guest.id)) {
  const seed = (await import('./seed.mjs')).default
  transaction(() => {
    run('INSERT INTO users (id,name,admin) VALUES (?,?,1)', guest.id, guest.name)
    for (const kind of ['posts', 'materials']) {
      for (const item of seed[kind] || []) {
        const row = {
          author: 'Староста',
          authorId: 'seed',
          createdAt: new Date().toISOString(),
          ...item,
          id: String(item.id),
        }
        const bytes =
          kind === 'materials' ? readFileSync(join(root, 'seed-files', basename(item.filename))) : null
        if (bytes) row.size = bytes.length
        save(kind, row, bytes)
      }
    }
    for (const id of [...(seed.done || []), ...(seed.favorites || [])]) {
      run('INSERT OR IGNORE INTO marks SELECT ?,id FROM records WHERE id=?', guest.id, String(id))
    }
    for (const [subject, value] of Object.entries(seed.scores || {})) {
      run('INSERT INTO scores VALUES (?,?,?)', guest.id, subject, JSON.stringify(value))
    }
    if (seed.schedule) run("INSERT INTO settings VALUES ('schedule',?)", JSON.stringify(seed.schedule))
  })
}

const sync = setupSync({ db, demo, secret: env.MULTY_ISU_KEY })
if (!demo && env.MULTY_ISU_KEY) {
  setInterval(() => sync.step(), 15000).unref()
  void sync.step()
}

const fastEnabled = isuOnly && (host === '127.0.0.1' || !!env.MULTY_DOMAIN)
db.exec(
  'CREATE TABLE IF NOT EXISTS passkeys(id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(id), pub BLOB NOT NULL, counter INTEGER NOT NULL)',
)
const challenges = new Map()
const recentLogin = new Map()
async function passkey(req, res, user, op) {
  const local = host === '127.0.0.1'
  const origin = local ? 'http://localhost:' + req.socket.localPort : 'https://' + env.MULTY_DOMAIN
  check(
    fastEnabled &&
      secureRequest(req) &&
      req.headers.origin === origin &&
      req.headers.host === new URL(origin).host,
    'Откройте сайт по основному адресу',
    403,
  )
  const rpID = new URL(origin).hostname
  const data = await body(req)
  const session = sessionKey(req)
  const live = () => user && current(req)?.id === user.id
  if (op === 'remove') {
    check(live(), 'Войдите снова', 401)
    run('DELETE FROM passkeys WHERE uid=?', user.id)
    run('DELETE FROM sessions WHERE uid=? AND token<>?', user.id, session)
    return state(user)
  }
  const register = op === 'register' || op === 'add'
  check(register || op === 'options' || op === 'verify', 'Неверная операция', 404)
  const canAdd = () =>
    live() && recentLogin.get(session) > Date.now() && get('SELECT uid FROM isu WHERE uid=?', user.id)
  if (register) check(canAdd(), 'Для добавления ключа войдите через ИСУ ещё раз.', 403)
  const wa = await import('@simplewebauthn/server')
  const cookieName = local ? 'multyChallenge' : '__Host-multyChallenge'
  if (op === 'options' || op === 'register') {
    const existing = register ? all('SELECT id FROM passkeys WHERE uid=?', user.id) : []
    check(existing.length < 8, 'Сначала удалите старые ключи')
    const options = register
      ? await wa.generateRegistrationOptions({
          rpID,
          rpName: 'Мульты',
          userID: Buffer.from(user.id),
          userName: user.name + ' · ' + user.id.slice(0, 5),
          userDisplayName: user.name,
          attestationType: 'none',
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
          excludeCredentials: existing,
        })
      : await wa.generateAuthenticationOptions({ rpID, userVerification: 'required' })
    const nonce = randomBytes(32).toString('hex')
    for (const [k, v] of challenges) if (v.expires < Date.now()) challenges.delete(k)
    check(challenges.size < 512, 'Повторите через минуту', 429)
    challenges.set(nonce, { session, register, challenge: options.challenge, expires: Date.now() + 120000 })
    res.setHeader(
      'Set-Cookie',
      cookieName +
        '=' +
        nonce +
        '; Path=/; HttpOnly; SameSite=Strict; Max-Age=120' +
        (local ? '' : '; Secure'),
    )
    return options
  }
  const nonce = req.headers.cookie
    ?.split(/;\s*/)
    .find((x) => x.startsWith(cookieName + '='))
    ?.split('=')[1]
  const pending = challenges.get(nonce)
  challenges.delete(nonce)
  check(
    pending && pending.expires > Date.now() && pending.session === session && pending.register === register,
    'Подтвердите вход заново',
    403,
  )
  const params = {
    response: data,
    expectedChallenge: pending.challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  }
  const denied = 'Ключ не подтверждён. Войдите через ИСУ.'
  if (register) {
    const result = await wa.verifyRegistrationResponse(params).catch(() => null)
    check(result?.verified && canAdd(), denied, 403)
    const c = result.registrationInfo.credential
    check(
      run('INSERT OR IGNORE INTO passkeys VALUES(?,?,?,?)', c.id, user.id, c.publicKey, c.counter).changes,
      'Ключ уже добавлен',
      409,
    )
    return state(user)
  }
  check(typeof data.id === 'string' && !user, denied, 403)
  const key = get('SELECT * FROM passkeys WHERE id=?', data.id)
  check(key, denied, 403)
  const result = await wa
    .verifyAuthenticationResponse({
      ...params,
      credential: { id: key.id, publicKey: key.pub, counter: key.counter },
    })
    .catch(() => null)
  check(
    result?.verified &&
      (!data.response.userHandle || data.response.userHandle === Buffer.from(key.uid).toString('base64url')),
    denied,
    403,
  )
  const who = get('SELECT u.id,u.name,u.admin FROM users u JOIN isu i ON i.uid=u.id WHERE u.id=?', key.uid)
  check(
    who &&
      run(
        'UPDATE passkeys SET counter=? WHERE id=? AND counter=?',
        result.authenticationInfo.newCounter,
        key.id,
        key.counter,
      ).changes,
    denied,
    403,
  )
  who.admin = !!who.admin && sync.matchesLogin(who.id, env.MULTY_ADMIN_LOGIN)
  if (!who.admin) run('UPDATE users SET admin=0 WHERE id=?', who.id)
  issueSession(req, res, who.id)
  sync.wake(who.id)
  return state(who)
}

function role(user) {
  return user.admin ? 'admin' : get('SELECT uid FROM leaders WHERE uid=?', user.id) ? 'leader' : 'student'
}
function state(user) {
  if (!user)
    return {
      demo,
      user: null,
      ...(fastEnabled ? { passkeys: true } : {}),
      ...(isuOnly ? { auth: 'isu' } : {}),
    }
  const members = all(
    `SELECT u.id,u.name,u.admin,l.uid,p.bio,p.frame,p.cover,p.avatar,p.chatBg,p.rankBg
     FROM users u LEFT JOIN leaders l ON u.id=l.uid
     LEFT JOIN profiles p ON u.id=p.uid ORDER BY u.name`,
  ).map(({ admin, uid, ...m }) => ({ ...m, role: admin ? 'admin' : uid ? 'leader' : 'student' }))
  const result = {
    ...(fastEnabled
      ? { passkeyCount: get('SELECT count(*) as n FROM passkeys WHERE uid=?', user.id).n }
      : {}),
    demo,
    members,
    ...(isuOnly
      ? {
          rememberUntil:
            get('SELECT expires FROM remembered WHERE uid=? AND expires>?', user.id, Date.now())?.expires ||
            null,
        }
      : {}),
    user: { ...user, role: role(user) },
    materials: [],
    posts: [],
    favorites: [],
    done: [],
  }
  const rows = all(
    `SELECT r.kind,r.payload,m.id FROM records r
    LEFT JOIN marks m ON m.uid=? AND r.id=m.id
    ORDER BY json_extract(r.payload,'$.createdAt') DESC, r.rowid DESC`,
    user.id,
  )
  for (const row of rows) {
    result[row.kind].push(JSON.parse(row.payload))
    if (row.id) result[row.kind === 'posts' ? 'done' : 'favorites'].push(row.id)
  }
  result.scores = Object.fromEntries(
    all('SELECT * FROM scores WHERE uid=?', user.id).map((row) => [row.subject, JSON.parse(row.payload)]),
  )
  result.schedule = JSON.parse(get("SELECT payload FROM settings WHERE key='schedule'")?.payload || 'null')
  return Object.assign(result, sync.info(user.id, user.admin), isuOnly ? { auth: 'isu' } : {})
}

async function body(req, multipart = false, capacity = 30 * MB) {
  const type = req.headers['content-type'] || ''
  check(
    type.split(';')[0].trim().toLowerCase() === (multipart ? 'multipart/form-data' : 'application/json'),
    'Неверный формат данных',
    415,
  )
  const limit = multipart ? capacity + 65536 : 256 * 1024
  const chunks = []
  let total = 0
  check(!(Number(req.headers['content-length']) > limit), 'Слишком большой запрос', 413)
  for await (const chunk of req) {
    total += chunk.length
    check(total <= limit, 'Слишком большой запрос', 413)
    chunks.push(chunk)
  }
  let result
  try {
    const bytes = Buffer.concat(chunks)
    result = multipart
      ? Object.fromEntries(await new Response(bytes, { headers: { 'content-type': type } }).formData())
      : JSON.parse(bytes.toString())
  } catch {
    check(false, 'Не удалось прочитать данные')
  }
  check(isObject(result))
  return result
}

const derive = promisify(scrypt)
const digest = (value) => createHash('sha256').update(value).digest('hex')
const equal = (a, b) => !!b && timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)))
const lifetime = 30 * 86400
const attempts = new Map()
// A browser has a random HttpOnly secret independent of the login session.
// Store only a keyed verifier, never the password or the browser's unlock value.
const stretch = promisify(pbkdf2)
const rememberSeconds = 14 * 86400
db.exec(`CREATE TABLE IF NOT EXISTS remembered (
  device TEXT PRIMARY KEY, uid TEXT NOT NULL UNIQUE REFERENCES users(id),
  salt TEXT NOT NULL, verifier BLOB NOT NULL, expires INTEGER NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0, retryAt INTEGER NOT NULL DEFAULT 0
)`)
const deviceCookie = host === '127.0.0.1' ? 'multyDevice' : '__Host-multyDevice'
function deviceSecret(req) {
  const value = req.headers.cookie
    ?.split(/;\s*/)
    .find((x) => x.startsWith(deviceCookie + '='))
    ?.split('=')[1]
  return /^[a-f0-9]{64}$/.test(value || '') ? value : ''
}
function rememberCookie(res, value) {
  res.appendHeader(
    'Set-Cookie',
    deviceCookie +
      '=' +
      value +
      '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
      (value ? rememberSeconds : 0) +
      (host === '127.0.0.1' ? '' : '; Secure'),
  )
}
function verifier(secret, proof) {
  return createHmac('sha256', Buffer.from(secret, 'hex')).update(proof).digest()
}
function remembered(req) {
  const secret = deviceSecret(req)
  return isuOnly && secret && secureRequest(req)
    ? get('SELECT * FROM remembered WHERE device=? AND expires>?', digest(secret), Date.now())
    : null
}
function loggedOut(req) {
  const device = remembered(req)
  return { ...state(null), ...(device ? { deviceSalt: device.salt } : {}) }
}
async function prepareDevice(login, password) {
  const secret = randomBytes(32).toString('hex')
  const salt = randomBytes(24).toString('hex')
  const proof = await stretch(password, 'multy-v1:' + salt + ':' + login, 600000, 32, 'sha256')
  return { secret, salt, verifier: verifier(secret, proof) }
}
function saveDevice(req, res, uid, device) {
  const old = deviceSecret(req)
  transaction(() => {
    run('DELETE FROM remembered WHERE uid=? OR device=? OR expires<=?', uid, digest(old), Date.now())
    if (device)
      run(
        'INSERT INTO remembered(device,uid,salt,verifier,expires) VALUES(?,?,?,?,?)',
        digest(device.secret),
        uid,
        device.salt,
        device.verifier,
        Date.now() + rememberSeconds * 1000,
      )
  })
  if (device || old) rememberCookie(res, device?.secret || '')
}
async function unlock(req, res) {
  check(isuOnly && secureRequest(req), 'Требуется защищённое соединение', 403)
  const { login, proof } = await body(req)
  const row = remembered(req)
  check(
    row && get('SELECT uid FROM isu WHERE uid=?', row.uid),
    'Быстрый вход отключён. Войдите через ИСУ.',
    401,
  )
  const now = Date.now()
  check(row.retryAt <= now, 'Слишком много попыток. Повторите через минуту.', 429)
  check(
    typeof proof === 'string' &&
      /^[a-f0-9]{64}$/.test(proof) &&
      typeof login === 'string' &&
      /^\d{5,16}$/.test(login),
  )
  const valid = timingSafeEqual(row.verifier, verifier(deviceSecret(req), Buffer.from(proof, 'hex')))
  if (!valid || !sync.matchesLogin(row.uid, login)) {
    const tries = row.failures + 1
    if (tries >= 10) run('DELETE FROM remembered WHERE device=?', row.device)
    else
      run(
        'UPDATE remembered SET failures=?,retryAt=? WHERE device=?',
        tries,
        tries >= 5 ? now + 60000 : 0,
        row.device,
      )
    check(false, 'Проверьте номер и пароль. Если пароль изменился, войдите через ИСУ.', 403)
  }
  run('UPDATE remembered SET failures=0,retryAt=0 WHERE device=?', row.device)
  const who = get('SELECT id,name,admin FROM users WHERE id=?', row.uid)
  who.admin = !!who.admin && sync.matchesLogin(row.uid, env.MULTY_ADMIN_LOGIN)
  if (!who.admin) run('UPDATE users SET admin=0 WHERE id=?', who.id)
  issueSession(req, res, who.id, Math.max(1, Math.floor((row.expires - now) / 1000)))
  sync.wake(who.id)
  return state(who)
}
const sessionKey = (req) => digest(req.headers.cookie?.match(/(?:^|;\s*)multy=([a-f0-9]{64})\b/)?.[1] || '')
function setCookie(req, res, token, ttl = lifetime) {
  const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https'
  res.setHeader(
    'Set-Cookie',
    'multy=' +
      token +
      '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
      (token ? ttl : 0) +
      (secure ? '; Secure' : ''),
  )
}
function current(req) {
  if (demo) return guest
  const row = get(
    `SELECT u.id,u.name,u.admin FROM sessions s JOIN users u ON u.id=s.uid
    WHERE token=? AND expires>?`,
    sessionKey(req),
    Date.now(),
  )
  return row ? { ...row, admin: !!row.admin } : null
}
async function login(req, res) {
  const payload = await body(req)
  if (isuOnly) {
    check(secureRequest(req), 'Нужен HTTPS или локальный адрес 127.0.0.1', 403)
    const login = field(payload.login, 32, true)
    check(
      /^\d{5,16}$/.test(login) &&
        typeof payload.password === 'string' &&
        payload.password.length > 0 &&
        payload.password.length <= 256 &&
        payload.consent === true,
      'Введите номер студента, пароль ИСУ и подтвердите синхронизацию',
    )
    const at = Date.now()
    for (const [k, v] of attempts) if (at >= v.until) attempts.delete(k)
    for (const [k, max] of [
      [digest(login), 4],
      ['global', 30],
    ]) {
      const record = attempts.get(k) || { tries: 0, until: at + 60000 }
      attempts.set(k, record)
      check(++record.tries <= max, 'Слишком много попыток. Попробуйте через минуту.', 429)
    }
    const user = await sync.signIn({ login, password: payload.password }, env.MULTY_ADMIN_LOGIN)
    const device = payload.remember === true ? await prepareDevice(login, payload.password) : null
    const session = issueSession(req, res, user.id)
    saveDevice(req, res, user.id, device)
    for (const [k, t] of recentLogin) if (t < Date.now()) recentLogin.delete(k)
    recentLogin.set(session, Date.now() + 15 * 60000)
    return user
  }
  const { name: raw, code, pin } = payload
  const name = field(raw, 64, true).replace(/\s+/gu, ' ')
  const key = name.normalize('NFKC').toLowerCase()
  check(name.length >= 2 && typeof code === 'string', 'Введите имя и код группы')
  check(
    typeof pin === 'string' && pin.trim().length >= 6 && pin.length <= 128,
    'Личный пароль должен содержать от 6 до 128 символов',
  )
  const now = Date.now()
  for (const [key, record] of attempts) if (now >= record.until) attempts.delete(key)
  const ip = req.socket.remoteAddress
  const count = attempts.get(ip) || { tries: 0, until: now + 60000 }
  attempts.set(ip, count)
  check(++count.tries <= 20, 'Слишком много попыток. Попробуйте через минуту.', 429)
  const admin = equal(code, env.MULTY_ADMIN_CODE)
  check(admin || equal(code, env.MULTY_CODE), 'Неверный код группы', 403)
  const existing = get('SELECT * FROM users WHERE login=?', key)
  const salt = existing?.salt || randomBytes(16).toString('hex')
  const hash = await derive(pin, salt, 64)
  const id = existing?.id || randomUUID()
  if (existing) {
    check(timingSafeEqual(existing.hash, hash), 'Имя занято или пароль неверен', 403)
    if (admin) run('UPDATE users SET admin=1 WHERE id=?', id)
  } else {
    const created = run(
      'INSERT OR IGNORE INTO users VALUES (?,?,?,?,?,?)',
      id,
      key,
      name,
      salt,
      hash,
      Number(admin),
    )
    check(created.changes, 'Имя уже занято', 409)
  }
  count.tries--
  issueSession(req, res, id)
  return { id, name: existing?.name || name, admin: admin || !!existing?.admin }
}
function secureRequest(req) {
  return (
    req.socket.encrypted ||
    req.headers['x-forwarded-proto'] === 'https' ||
    (host === '127.0.0.1' &&
      req.socket.remoteAddress === '127.0.0.1' &&
      ['127.0.0.1', 'localhost'].some((h) => req.headers.host === h + ':' + req.socket.localPort))
  )
}
function issueSession(req, res, id, ttl = lifetime) {
  const token = randomBytes(32).toString('hex')
  run('DELETE FROM sessions WHERE token=? OR expires<=?', sessionKey(req), Date.now())
  run('INSERT INTO sessions VALUES (?,?,?)', digest(token), id, Date.now() + ttl * 1000)
  setCookie(req, res, token, ttl)
  return digest(token)
}

function checkSpace(extra) {
  const { used } = get(`SELECT coalesce((SELECT sum(length(content)) FROM files),0)
       + coalesce((SELECT sum(length(bytes)) FROM chat_media),0)
       + coalesce((SELECT sum(length(image)+coalesce(length(audio),0)) FROM stickers),0) AS used`)
  check(used + extra <= quota, 'Закончилось место для материалов группы', 507)
}
async function addMaterial(data, user) {
  const row = materialRecord(data, user)
  const bytes = Buffer.from(await data.file.arrayBuffer())
  transaction(() => {
    checkSpace(bytes.length)
    save('materials', row, bytes)
  })
}
function sendFile(id, preview, res) {
  const row = get('SELECT payload,content FROM records JOIN files USING (id) WHERE id=?', id)
  check(row, 'Материал не найден', 404)
  const { filename } = JSON.parse(row.payload)
  res.writeHead(200, { ...fileHeaders(filename, preview), 'Content-Length': row.content.length })
  res.end(row.content)
}

async function updateProfile(req, user) {
  const data = await body(req)
  const bio = field(data.bio, 140)
  const { frame, cover, photo, chatBg, rankBg } = data
  for (const bg of [chatBg, rankBg]) {
    check(bg === undefined || (typeof bg === 'string' && Object.hasOwn(backgrounds, bg)), 'Выберите фон')
  }
  check(typeof frame === 'string' && Object.hasOwn(frames, frame), 'Выберите рамку')
  check(typeof cover === 'string' && Object.hasOwn(covers, cover), 'Выберите обложку')
  let bytes = null
  if (photo !== undefined && photo !== null) {
    const invalid = 'Не удалось прочитать фото. Выберите другое изображение.'
    check(typeof photo === 'string' && photo.startsWith('data:image/jpeg;base64,'), invalid)
    const input = Buffer.from(photo.slice(23), 'base64')
    check(input.length <= 160 * 1024 && input[0] === 255 && input[1] === 216, invalid)
    const { default: sharp } = await import('sharp')
    try {
      // Only store a newly encoded, bounded image without the original metadata.
      bytes = await sharp(input, { limitInputPixels: 512 * 512, failOn: 'warning' })
        .rotate()
        .resize(320, 320)
        .jpeg({ quality: 87 })
        .toBuffer()
    } catch {
      check(false, invalid)
    }
  }
  check(current(req)?.id === user.id, 'Войдите в группу', 401)
  transaction(() => {
    run(
      `INSERT INTO profiles(uid,bio,frame,cover) VALUES(?,?,?,?)
         ON CONFLICT(uid) DO UPDATE SET bio=excluded.bio,frame=excluded.frame,cover=excluded.cover`,
      user.id,
      bio,
      frame,
      cover,
    )
    if (chatBg !== undefined || rankBg !== undefined)
      run(
        'UPDATE profiles SET chatBg=COALESCE(?,chatBg),rankBg=COALESCE(?,rankBg) WHERE uid=?',
        chatBg ?? null,
        rankBg ?? null,
        user.id,
      )
    // An omitted photo keeps the current one. Explicit null removes it.
    if (photo !== undefined)
      run('UPDATE profiles SET avatar=?,photo=? WHERE uid=?', bytes ? randomUUID() : null, bytes, user.id)
  })
  return state(user)
}

async function stickers(req, res, user, id, action) {
  const mine = () =>
    all('SELECT id,name,effect,sound FROM stickers WHERE owner=? AND removed=0 ORDER BY rowid DESC', user.id)
  if (!id && req.method === 'GET') return mine()
  if (!id && req.method === 'POST') {
    const { name, effect, sound, image, audio } = await body(req, true, 2 * MB)
    const title = field(name, 32, true)
    check(typeof effect === 'string' && Object.hasOwn(effects, effect), 'Выберите эффект')
    check(typeof sound === 'string' && (Object.hasOwn(sounds, sound) || sound === 'custom'), 'Выберите звук')
    check(image instanceof File && image.size && image.size <= MB, 'Выберите изображение до 1 МБ')
    let pcm = null
    if (sound === 'custom') {
      check(
        audio instanceof File &&
          audio.size > 0 &&
          audio.size % 2 === 0 &&
          audio.size <= sampleRate * maxSeconds * 2,
        'Проверьте звук',
      )
      pcm = Buffer.from(await audio.arrayBuffer())
    }
    const { default: sharp } = await import('sharp')
    let bytes
    try {
      const input = sharp(Buffer.from(await image.arrayBuffer()), { limitInputPixels: 1024 * 1024 })
      check(['png', 'jpeg', 'webp'].includes((await input.metadata()).format))
      bytes = await input
        .rotate()
        .resize(384, 384, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 90 })
        .toBuffer()
    } catch {
      check(false, 'Не удалось открыть картинку')
    }
    check(current(req)?.id === user.id, 'Войдите в группу', 401)
    const key = randomUUID()
    transaction(() => {
      check(mine().length < 48, 'В наборе уже 48 стикеров. Уберите один из них.', 409)
      checkSpace(bytes.length + (pcm?.length || 0))
      run(
        'INSERT INTO stickers(id,owner,name,effect,sound,image,audio) VALUES(?,?,?,?,?,?,?)',
        key,
        user.id,
        title,
        effect,
        sound,
        bytes,
        pcm,
      )
    })
    return mine()
  }
  if (id && !action && req.method === 'DELETE') {
    transaction(() => {
      check(
        run('UPDATE stickers SET removed=1 WHERE id=? AND owner=?', id, user.id).changes,
        'Стикер не найден',
        404,
      )
      // Keep media only while referenced by chat history.
      run('DELETE FROM stickers WHERE id=? AND NOT EXISTS(SELECT 1 FROM messages WHERE sticker=?)', id, id)
    })
    return mine()
  }
  if (id && req.method === 'GET' && ['image', 'audio'].includes(action)) {
    // Private stickers can only be loaded by their creator and actual recipients.
    const row = get(
      `SELECT ${action} AS bytes FROM stickers s WHERE s.id=? AND
      (s.owner=? OR EXISTS(SELECT 1 FROM messages m WHERE m.sticker=s.id AND
      (m.room='group' OR m.sender=? OR m.room=?||':'||m.sender OR m.room=m.sender||':'||?)))`,
      id,
      user.id,
      user.id,
      user.id,
      user.id,
    )
    check(row?.bytes, 'Стикер не найден', 404)
    res.writeHead(200, {
      'Content-Type': action === 'image' ? 'image/webp' : 'application/octet-stream',
      'Content-Length': row.bytes.length,
    })
    res.end(row.bytes)
    return
  }
  check(false, 'Стикер не найден', 404)
}

async function api(req, res, path) {
  const [resource, id, action, target] = path.split('/').map(decodeURIComponent)
  const method = req.method
  let user = current(req)
  if (resource === 'passkey' && method === 'POST') return passkey(req, res, user, id)
  if (path === 'unlock' && method === 'POST') return unlock(req, res)
  if (path === 'state' && method === 'GET') return user ? state(user) : loggedOut(req)
  if (path === 'login' && method === 'POST') return state(demo ? guest : await login(req, res))
  if (path === 'logout' && method === 'POST') {
    run('DELETE FROM sessions WHERE token=?', sessionKey(req))
    setCookie(req, res, '')
    return demo ? state(guest) : loggedOut(req)
  }
  check(user, 'Войдите в группу', 401)
  if (resource === 'stickers') return stickers(req, res, user, id, action)
  if (path === 'profile' && method === 'PUT') return updateProfile(req, user)
  if (resource === 'avatars' && id && method === 'GET') {
    const row = get('SELECT photo FROM profiles WHERE avatar=?', id)
    check(row?.photo, 'Фото не найдено', 404)
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': row.photo.length })
    res.end(row.photo)
    return
  }
  if (path === 'forget' && method === 'POST' && isuOnly) {
    run('DELETE FROM remembered WHERE uid=?', user.id)
    run('DELETE FROM sessions WHERE uid=? AND token<>?', user.id, sessionKey(req))
    rememberCookie(res, '')
    return state(user)
  }
  const manager = role(user) !== 'student'
  if (resource === 'roles' && method === 'PUT') {
    check(user.admin, 'Только для администратора', 403)
    const target = get('SELECT admin FROM users WHERE id=?', id)
    const { role: next } = await body(req)
    check(target && !target.admin && ['student', 'leader'].includes(next), 'Недоступная роль', 400)
    if (next === 'leader') run('INSERT OR IGNORE INTO leaders VALUES(?)', id)
    else run('DELETE FROM leaders WHERE uid=?', id)
    return state(user)
  }
  if (resource === 'chat' && ['GET', 'POST', 'PUT', 'HEAD', 'DELETE'].includes(method)) {
    const room = chatRoom(get, user.id, id)
    const canPin = room !== 'group' || manager
    const inRoom = (mid) =>
      Number.isSafeInteger(mid) && mid > 0 && get('SELECT id FROM messages WHERE room=? AND id=?', room, mid)
    if (action === 'media' && ['HEAD', 'GET'].includes(method)) {
      return sendAttachment(req, res, get, room, Number(target))
    }
    check(method !== 'HEAD', 'Вложение не найдено', 404)
    if (
      (method === 'PUT' && ['edit', 'pin'].includes(action)) ||
      (method === 'POST' && action === 'forward') ||
      method === 'DELETE'
    ) {
      check(method !== 'DELETE' || action === 'delete')
      const data = method === 'DELETE' ? {} : await body(req)
      const live = current(req)
      check(live?.id === user.id, 'Войдите в группу', 401)
      transaction(() =>
        changeMessage({
          get,
          run,
          checkSpace,
          room,
          user,
          canPin: room !== 'group' || role(live) !== 'student',
          action,
          mid: Number(target),
          data,
        }),
      )
    } else if (method === 'PUT') {
      check(action === 'reaction')
      const { emoji } = await body(req)
      const mid = Number(target)
      check(inRoom(mid), 'Сообщение не найдено', 404)
      check(emoji === null || reactions.includes(emoji), 'Выберите реакцию')
      if (emoji === null) run('DELETE FROM chat_reactions WHERE mid=? AND uid=?', mid, user.id)
      else
        run(
          `INSERT INTO chat_reactions(mid,uid,emoji) VALUES(?,?,?)
        ON CONFLICT(mid,uid) DO UPDATE SET emoji=excluded.emoji`,
          mid,
          user.id,
          emoji,
        )
    } else if (method === 'POST') {
      check(!action)
      const multipart = req.headers['content-type']?.startsWith('multipart/form-data') || false
      const { text, sticker, file, replyTo } = await body(req, multipart, mediaLimit)
      const parent = replyTo == null ? null : Number(replyTo)
      check(parent === null || inRoom(parent), 'Сообщение не найдено', 404)
      if (sticker !== undefined) {
        check(
          !multipart &&
            text === undefined &&
            typeof sticker === 'string' &&
            (Object.hasOwn(pack, sticker) ||
              get('SELECT id FROM stickers WHERE id=? AND owner=? AND removed=0', sticker, user.id)),
          'Стикер недоступен',
        )
      } else {
        check(
          (multipart && text === undefined) ||
            (typeof text === 'string' && text.length <= 3000 && (multipart || text.trim())),
          'Введите до 3000 символов',
        )
      }
      const media = multipart ? await attachment(file) : null
      check(current(req)?.id === user.id, 'Войдите в группу', 401)
      transaction(() => {
        check(parent === null || inRoom(parent), 'Сообщение уже удалено', 404)
        if (media) checkSpace(media.bytes.length)
        const added = run(
          'INSERT INTO messages(room,sender,content,created,sticker,replyTo) VALUES(?,?,?,?,?,?)',
          room,
          user.id,
          sticker ? 'Стикер' : text?.trim() || '',
          Date.now(),
          sticker ?? null,
          parent,
        )
        if (media)
          run(
            'INSERT INTO chat_media(mid,kind,type,bytes) VALUES(?,?,?,?)',
            added.lastInsertRowid,
            media.kind,
            media.type,
            media.bytes,
          )
      })
    }
    const before = Number(method === 'GET' && action ? action : Number.MAX_SAFE_INTEGER)
    check(Number.isSafeInteger(before) && before > 0, 'Неверный номер сообщения', 400)
    const rows = all(
      `SELECT m.id,u.name,m.sender,m.content,m.created,m.edited,m.forwardedFrom,m.parentDeleted,m.sticker,s.name AS stickerName,s.effect,s.sound,
       a.kind AS media,p.id AS parentId,pu.name AS parentName,substr(p.content,1,120) AS parentText,pa.kind AS parentMedia
       FROM messages m JOIN users u ON u.id=m.sender LEFT JOIN stickers s ON s.id=m.sticker
       LEFT JOIN chat_media a ON a.mid=m.id
       LEFT JOIN messages p ON m.replyTo=p.id AND p.room=m.room
       LEFT JOIN users pu ON pu.id=p.sender LEFT JOIN chat_media pa ON pa.mid=p.id
       WHERE m.room=? AND m.id<? ORDER BY m.id DESC LIMIT 51`,
      room,
      before,
    )
    const messages = rows.slice(0, 50).reverse()
    // Refresh reactions on older loaded messages without fetching their bodies again.
    const first = Number(req.headers['x-chat-first'])
    const oldest = messages[0]?.id ?? before
    const since = Number.isSafeInteger(first) && first > 0 ? Math.min(oldest, first) : oldest
    const counts = all(
      `SELECT r.mid,r.emoji,count(*) AS total,max(r.uid=?) AS mine
       FROM messages m JOIN chat_reactions r ON m.id=r.mid
       WHERE m.room=? AND m.id>=? AND m.id<? GROUP BY r.mid,r.emoji ORDER BY r.mid,r.emoji`,
      user.id,
      room,
      since,
      before,
    )
    return {
      more: rows.length > 50,
      messages,
      counts,
      since,
      before,
      ...chatStatus({ get, all, room, canPin, after: Number(req.headers['x-chat-revision']) }),
    }
  }
  if (method === 'GET' && resource === 'materials' && id && ['download', 'preview'].includes(action)) {
    return sendFile(id, action === 'preview', res)
  }
  if (method === 'POST' && resource === 'isu' && id && !action) {
    const secure = secureRequest(req)
    check(!isuOnly || id !== 'connect', 'Для повторного подключения войдите заново', 403)
    const queued = await sync.request(user.id, id, await body(req), secure)
    if (id === 'disconnect') {
      run('DELETE FROM passkeys WHERE uid=?', user.id)
      run('DELETE FROM remembered WHERE uid=?', user.id)
      rememberCookie(res, '')
    }
    if (id === 'ranking') return { ...state(user), queued }
  } else if (method === 'POST' && path === 'materials') {
    await addMaterial(await body(req, true), user)
  } else if (method === 'POST' && path === 'posts') {
    save('posts', postRecord(await body(req), user))
  } else if (method === 'DELETE' && ['posts', 'materials'].includes(resource) && id && !action) {
    const row = get('SELECT owner FROM records WHERE kind=? AND id=?', resource, id)
    check(row, 'Запись не найдена', 404)
    check(manager || row.owner === user.id, 'Удалить запись может автор или староста', 403)
    run('DELETE FROM records WHERE id=?', id)
  } else if (method === 'PUT' && ['favorites', 'done'].includes(resource) && id && !action) {
    const data = await body(req)
    const done = resource === 'done'
    const marked = done ? data.done : data.favorite
    check(typeof marked === 'boolean')
    check(
      get('SELECT id FROM records WHERE kind=? AND id=?', done ? 'posts' : 'materials', id),
      'Запись не найдена',
      404,
    )
    if (marked) run('INSERT OR IGNORE INTO marks VALUES (?,?)', user.id, id)
    else run('DELETE FROM marks WHERE uid=? AND id=?', user.id, id)
  } else if (method === 'PUT' && resource === 'scores' && id && !action) {
    const value = await body(req)
    const subject = scoreSubject(id)
    sync.manual(user.id, subject, value)
  } else if (method === 'PUT' && path === 'schedule') {
    check(manager, 'Редактировать расписание может только староста', 403)
    const schedule = scheduleRecord(await body(req))
    run("INSERT OR REPLACE INTO settings VALUES ('schedule',?)", JSON.stringify(schedule))
  } else check(false, 'Маршрут не найден', 404)
  return state(user)
}

const mime = {
  ...types,
  html: 'text/html; charset=utf-8',
  js: 'application/javascript',
  mjs: 'application/javascript',
  css: 'text/css',
  json: 'application/json',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  webmanifest: 'application/manifest+json',
}
function serveClient(req, res, path) {
  check(['GET', 'HEAD'].includes(req.method), 'Метод недоступен', 405)
  const name = decodeURIComponent(path)
  check(!/[\\:\0]/.test(name) && !name.split('/').includes('..'), 'Нет доступа', 403)
  let file = resolve(client, '.' + name)
  check(file === client || file.startsWith(client + sep), 'Нет доступа', 403)
  if (!existsSync(file) || !statSync(file).isFile()) {
    check(!extname(name), 'Файл не найден', 404)
    file = join(client, 'index.html')
    check(existsSync(file), 'Сначала выполните npm run build', 503)
  }
  if (/^\/assets\/[\w.-]+-[\w-]{8,}\.(?:js|css|woff2)$/.test(name)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  }
  const ext = extension(file)
  if (ext === 'html') {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; img-src 'self' blob: data:; media-src 'self' blob:; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors 'self'",
    )
  }
  res.setHeader('Content-Type', Object.hasOwn(mime, ext) ? mime[ext] : 'application/octet-stream')
  createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res)
}
function json(res, value, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Cache-Control', 'no-store')
  try {
    const target = new URL('http://' + req.headers.host)
    if (isuOnly && host === '127.0.0.1')
      check(['localhost', '127.0.0.1'].includes(target.hostname), 'Используйте 127.0.0.1', 403)
    if (demo) check(loopback.includes(target.hostname), 'Демо доступно только локально', 403)
    if (!['GET', 'HEAD'].includes(req.method)) {
      const origin = req.headers.origin
      check(
        req.headers['sec-fetch-site'] !== 'cross-site' &&
          (!origin || (URL.canParse(origin) && new URL(origin).host === target.host)),
        'Запрос с другого сайта отклонён',
        403,
      )
    }
    const path = new URL(req.url, target).pathname
    if (!path.startsWith('/api/')) return serveClient(req, res, path)
    const result = await api(req, res, path.slice(5))
    if (!res.writableEnded) json(res, result)
  } catch (error) {
    if (res.headersSent) return res.destroy()
    if (error instanceof URIError) return json(res, { error: 'Неверный адрес' }, 400)
    if (!error.status) console.error(error.message)
    json(res, { error: error.status ? error.message : 'Ошибка сервера' }, error.status || 500)
  }
})
server.listen(port, host, () => {
  console.log(
    'Мульты (' +
      (demo ? 'демо' : 'группа') +
      ') http://' +
      (host === '::1' ? '[::1]' : host) +
      ':' +
      server.address().port,
  )
})
