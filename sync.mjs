import { randomUUID, createCipheriv, createDecipheriv, randomBytes, createHmac } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { PortalError, readISU } from './isu.mjs'
import { score, subjects as defaults, clean } from './src/model.mjs'
import { check, isObject } from './server-shared.mjs'
import { labels } from './src/brs.mjs'
const HOUR = 3600000
const seal = (key, uid, value) => {
  const iv = randomBytes(12)
  const box = createCipheriv('aes-256-gcm', key, iv)
  box.setAAD(Buffer.from(uid))
  return Buffer.concat([iv, box.update(JSON.stringify(value)), box.final(), box.getAuthTag()])
}
const open = (key, uid, bytes) => {
  const box = createDecipheriv('aes-256-gcm', key, bytes.slice(0, 12))
  box.setAAD(Buffer.from(uid))
  box.setAuthTag(bytes.slice(-16))
  return JSON.parse(Buffer.concat([box.update(bytes.slice(12, -16)), box.final()]).toString())
}

export function ranking(entries, subjects) {
  const rows = []
  for (const { id, name, me, values } of entries) {
    const member = id ? { id, name, me } : { name, me }
    if (
      !subjects.length ||
      !subjects.every(
        (s) => Object.hasOwn(values, s) && Number.isFinite(values[s].base) && Number.isFinite(values[s].att),
      )
    ) {
      rows.push({ ...member, average: null, place: null })
      continue
    }
    const average = clean(subjects.reduce((sum, s) => sum + score(values[s]), 0) / subjects.length)
    rows.push({ ...member, average })
  }
  rows.sort((a, b) => (b.average ?? -1) - (a.average ?? -1))
  for (let i = 0; i < rows.length && rows[i].average !== null; i++)
    rows[i].place = rows[i].average === rows[i - 1]?.average ? rows[i - 1].place : i + 1
  return rows
}

export function setupSync({ db, demo, secret, fetcher = readISU, now = Date.now }) {
  const key = !demo && secret ? Buffer.from(secret, 'base64') : null
  if (key && key.length !== 32) throw Error('MULTY_ISU_KEY должен содержать 32 байта в base64')
  db.exec(
    'CREATE TABLE IF NOT EXISTS isu(uid TEXT PRIMARY KEY REFERENCES users(id), identity TEXT UNIQUE, storage BLOB, last INTEGER, due INTEGER, error TEXT, share INTEGER DEFAULT 0, snapshot TEXT, today TEXT)',
  )
  const one = (q, ...args) => db.prepare(q).get(...args)
  const run = (q, ...args) => db.prepare(q).run(...args)
  const list = (q, ...args) => db.prepare(q).all(...args)
  const roster = () =>
    JSON.parse(one("SELECT payload FROM settings WHERE key='schedule'")?.payload || 'null')?.subjects ||
    defaults
  const account = (uid) => one('SELECT * FROM isu WHERE uid=?', uid)
  const working = new Map(),
    authenticating = new Set(),
    limits = new Map()
  let auto = false

  function info(uid, admin = false) {
    const a = account(uid)
    const subjects = roster()
    const snapshot = a ? JSON.parse(a.snapshot) : {}
    const entries = list(
      'SELECT u.id,u.name,i.share,i.snapshot,i.last FROM users u LEFT JOIN isu i ON u.id=i.uid ORDER BY u.rowid',
    ).map((r) => ({
      ...(r.share || admin || r.id === uid ? { id: r.id, name: r.name } : { name: 'Имя скрыто' }),
      me: r.id === uid,
      values: r.last >= now() - 24 * HOUR ? JSON.parse(r.snapshot || '{}') : {},
    }))
    return {
      isuWeeks: JSON.parse(one("SELECT payload FROM settings WHERE key='isuWeeks'")?.payload || 'null'),
      ranking: ranking(entries, subjects),
      sync: {
        configured: !!key,
        linked: !!a?.storage,
        share: !!a?.share,
        last: a?.last || null,
        due: a?.due || null,
        error: a?.error || '',
        busy: working.has(uid),
        count: a ? subjects.filter((s) => Object.hasOwn(snapshot, s)).length : 0,
        today: a?.today ? JSON.parse(a.today) : null,
      },
    }
  }

  function manual(uid, subject, value) {
    // The client cannot create a verified grade. The ranking reads a separate,
    // server-only snapshot and retains the original average after personal edits.
    const prev = JSON.parse(
      one('SELECT payload FROM scores WHERE uid=? AND subject=?', uid, subject)?.payload || 'null',
    )
    const valid = (n, max = 100) => Number.isFinite(n) && n >= 0 && n <= max
    if ('base' in value || 'att' in value || 'goal' in value || 'details' in value) {
      check(
        valid(value.base) && valid(value.att) && valid(value.goal ?? 80, 135),
        'Проверьте баллы, цель и посещаемость',
      )
      if (value.details !== undefined) {
        check(
          isObject(value.details) &&
            Object.entries(value.details).every(
              ([k, n]) => Object.hasOwn(labels, k) && (n === null || valid(n)),
            ),
          'Проверьте разбивку БРС',
        )
      }
      value = {
        base: value.base,
        att: value.att,
        goal: value.goal ?? 80,
        ...(value.details ? { details: value.details } : {}),
      }
    } else {
      // Compatibility with old local records.
      check(valid(value.attendance) && valid(value.bonus ?? 0), 'Укажите баллы и посещаемость')
      value = {
        attendance: value.attendance,
        bonus: value.bonus,
        base: value.bonus || 0,
        att: value.attendance,
        goal: 80,
      }
    }
    if (
      prev?.source === 'isu' &&
      value.base === prev.base &&
      value.att === prev.att &&
      isDeepStrictEqual(value.details, prev.details)
    ) {
      value = { ...prev, goal: value.goal ?? prev.goal }
    }
    run('INSERT OR REPLACE INTO scores VALUES (?,?,?)', uid, subject, JSON.stringify(value))
  }

  const fingerprint = (login) => createHmac('sha256', key).update(login.toLowerCase()).digest('hex')

  async function signIn(credentials, adminLogin) {
    check(key, 'Синхронизация не настроена', 503)
    const identity = fingerprint(credentials.login)
    const loginKey = 'isu:' + identity
    const uid =
      one('SELECT id FROM users WHERE login=?', loginKey)?.id ||
      one('SELECT uid FROM isu WHERE identity=?', identity)?.uid ||
      randomUUID()
    // Release the login request as soon as the authenticated group profile is committed.
    // The same browser continues loading grades with the per-student lock held.
    check(!authenticating.has(identity), 'Проверка входа уже идёт', 409)
    check(authenticating.size < 2, 'Сервер проверяет другие входы. Повторите через минуту.', 429)
    authenticating.add(identity)
    try {
      await new Promise((resolve, reject) => {
        update(uid, credentials, {
          loginKey,
          admin: Number(credentials.login === adminLogin),
          ready: resolve,
        }).then(resolve, reject)
      })
    } finally {
      authenticating.delete(identity)
    }
    const row = one('SELECT id,name,admin FROM users WHERE id=?', uid)
    return { ...row, admin: !!row.admin }
  }

  async function update(uid, credentials, signingIn) {
    check(key, 'Синхронизация не настроена', 503)
    if (!signingIn) {
      check(!working.has(uid), 'Обновление уже выполняется', 409)
      check(working.size < 2, 'Сервер обновляет другие профили. Повторите через минуту.', 429)
    }
    const previous = account(uid)
    if (!credentials) check(previous?.storage, 'Подключите ИСУ в профиле', 409)
    const identity = credentials ? fingerprint(credentials.login) : previous.identity
    if (credentials && previous)
      check(identity === previous.identity, 'Сначала отключите прежнюю привязку.', 409)
    // Keep an existing refresh valid until the new login actually proves ownership.
    const job = new AbortController()
    function takeOwnership() {
      const previousJob = working.get(uid)
      if (previousJob === job) return
      working.set(uid, job)
      previousJob?.abort()
    }
    if (!working.has(uid)) takeOwnership()
    let admitted = false
    try {
      let storage
      if (!credentials) {
        try {
          storage = open(key, uid, previous.storage)
        } catch {
          throw new PortalError('Не удалось открыть сеанс. Подключите ИСУ заново.', true)
        }
      }
      const subjects = roster()
      // Preserve rotated portal state even if the subsequent grade read fails.
      function saveProfile(name) {
        run(
          'INSERT INTO users (id,login,name,admin) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET login=excluded.login,name=excluded.name,admin=excluded.admin,salt=NULL,hash=NULL',
          uid,
          signingIn.loginKey,
          name || 'Студент',
          signingIn.admin,
        )
      }
      const onVerified = !signingIn
        ? undefined
        : (name, state) => {
            if (job.signal.aborted) return
            check(
              !one('SELECT uid FROM isu WHERE identity=? AND uid<>?', identity, uid),
              'Аккаунт уже подключён',
              409,
            )
            db.exec('BEGIN IMMEDIATE')
            try {
              saveProfile(name)
              run(
                "INSERT INTO isu(uid,identity,storage,due,error,snapshot) VALUES(?,?,?,?,'','{}') ON CONFLICT(uid) DO UPDATE SET storage=excluded.storage,due=excluded.due,error=''",
                uid,
                identity,
                seal(key, uid, state),
                now(),
              )
              db.exec('COMMIT')
            } catch (e) {
              db.exec('ROLLBACK')
              throw e
            }
            takeOwnership()
            storage = state
            admitted = true
            signingIn.ready()
          }
      const onSession = (state) => {
        if (job.signal.aborted) return
        if ((!credentials || admitted) && !isDeepStrictEqual(state, storage)) {
          run('UPDATE isu SET storage=? WHERE uid=? AND identity=?', seal(key, uid, state), uid, identity)
          storage = state
        }
      }
      const result = await fetcher({
        credentials,
        storage,
        subjects,
        onSession,
        onVerified,
        signal: job.signal,
      })
      if (job.signal.aborted) return
      const verified = Object.fromEntries(
        result.records
          .filter((r) => subjects.includes(r.subject) && Number.isFinite(r.base) && Number.isFinite(r.att))
          .map((r) => [r.subject, { base: r.base, att: r.att }]),
      )
      const size = Object.keys(verified).length
      if (!size) throw new PortalError('Не удалось прочитать баллы. Последние данные сохранены.')
      const at = now()
      const note =
        size === subjects.length
          ? ''
          : 'Получены данные не по всем предметам. Для рейтинга нужен полный набор.'
      const sealed = seal(key, uid, result.storage)
      check(
        !one('SELECT 1 FROM isu WHERE identity=? AND uid<>?', identity, uid),
        'Аккаунт уже привязан к другому профилю.',
        409,
      )
      db.exec('BEGIN IMMEDIATE')
      try {
        if (result.weeks)
          run("INSERT OR REPLACE INTO settings VALUES ('isuWeeks',?)", JSON.stringify(result.weeks))
        if (signingIn && !admitted) saveProfile(result.displayName)
        run(
          'INSERT INTO isu(uid,identity,storage,last,due,error,snapshot,today) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET storage=excluded.storage,last=excluded.last,due=excluded.due,error=excluded.error,snapshot=excluded.snapshot,today=excluded.today',
          uid,
          identity,
          sealed,
          at,
          at + HOUR,
          note,
          JSON.stringify(verified),
          JSON.stringify(result.today || null),
        )
        for (const { subject, ...r } of result.records) {
          if (!Object.hasOwn(verified, subject)) continue
          const old = JSON.parse(
            one('SELECT payload FROM scores WHERE uid=? AND subject=?', uid, subject)?.payload || 'null',
          )
          run(
            'INSERT OR REPLACE INTO scores VALUES (?,?,?)',
            uid,
            subject,
            JSON.stringify({
              ...r,
              source: 'isu',
              updatedAt: new Date(at).toISOString(),
              goal: old?.goal ?? 80,
            }),
          )
        }
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
      if (signingIn && !admitted) takeOwnership()
    } catch (e) {
      if (job.signal.aborted) return
      if (e.status) throw e
      const message =
        e instanceof PortalError
          ? e.message
          : 'Синхронизация недоступна. Проверьте Chromium и подключение к ИСУ.'
      if (!credentials || admitted) {
        if (e.expired) run('UPDATE isu SET storage=NULL,due=NULL,error=? WHERE uid=?', message, uid)
        else run('UPDATE isu SET due=?,error=? WHERE uid=?', now() + (admitted ? 120000 : HOUR), message, uid)
      }
      check(false, message, 502)
    } finally {
      if (working.get(uid) === job) working.delete(uid)
    }
  }
  async function request(uid, op, body, secure) {
    if (op === 'ranking') {
      check(
        one('SELECT admin FROM users WHERE id=?', uid)?.admin === 1,
        'Обновить всю группу может только администратор',
        403,
      )
      check(key && secure, 'Нужен настроенный сервер с HTTPS', 403)
      const at = now()
      const last = Number(one("SELECT payload FROM settings WHERE key='rankingRefresh'")?.payload)
      check(!last || at - last >= 600000, 'Повторное обновление группы доступно через 10 минут.', 429)
      const queued = run('UPDATE isu SET due=? WHERE storage IS NOT NULL AND due>?', at, at)
      if (queued.changes) run("INSERT OR REPLACE INTO settings VALUES ('rankingRefresh',?)", String(at))
      return queued.changes
    }
    if (op === 'share') {
      check(typeof body.enabled === 'boolean' && account(uid), 'Сначала подключите ИСУ')
      run('UPDATE isu SET share=? WHERE uid=?', +body.enabled, uid)
      return
    }
    if (op === 'disconnect') {
      check(!working.has(uid), 'Дождитесь окончания обновления', 409)
      run('DELETE FROM isu WHERE uid=?', uid)
      run("DELETE FROM scores WHERE uid=? AND json_extract(payload,'$.source')='isu'", uid)
      return
    }
    check(op === 'connect' || op === 'refresh', 'Неизвестный запрос', 404)
    check(key, 'Подключение доступно на настроенном сервере группы', 503)
    check(secure, 'Для подключения нужен HTTPS', 403)
    const at = now()
    check(!limits.has(uid) || at - limits.get(uid) >= 60000, 'Повторить обновление можно через минуту.', 429)
    const creds =
      op === 'connect'
        ? { login: typeof body.login === 'string' ? body.login.trim() : '', password: body.password }
        : null
    if (creds)
      check(
        body.consent === true &&
          typeof creds.login === 'string' &&
          creds.login.length > 0 &&
          creds.login.length <= 100 &&
          typeof creds.password === 'string' &&
          creds.password.length > 0 &&
          creds.password.length <= 256,
        'Проверьте логин, пароль и согласие на синхронизацию',
      )
    limits.set(uid, at)
    await update(uid, creds)
  }
  async function step() {
    if (!key || auto || working.size >= 2) return
    auto = true
    try {
      const next = list('SELECT uid FROM isu WHERE storage IS NOT NULL AND due<=? ORDER BY due', now()).find(
        (x) => !working.has(x.uid),
      )
      if (next) await update(next.uid)
    } catch {
      /* Errors are exposed only in the affected student's profile. */
    } finally {
      auto = false
    }
  }
  function wake(uid) {
    if (!key || working.has(uid)) return
    const at = now()
    const changed = run(
      'UPDATE isu SET due=? WHERE uid=? AND storage IS NOT NULL AND (last IS NULL OR last<=?)',
      at,
      uid,
      at - 300000,
    )
    if (changed.changes) void step()
  }
  function matchesLogin(uid, login) {
    return !!login && account(uid)?.identity === fingerprint(login)
  }
  return { info, request, manual, step, signIn, wake, matchesLogin }
}
