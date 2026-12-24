import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import { collect, PortalError, belongsToGroup, todayFromText } from '../isu.mjs'
import { ranking, setupSync } from '../sync.mjs'
const subjects = ['Математика', 'Программирование']
const account = { login: 'student-a', password: 'only-in-test', consent: true }
const records = [
  { subject: subjects[0], base: 32, att: 80, details: { current1: 5 } },
  { subject: subjects[1], base: 40, att: 100 },
]
function setup() {
  const db = new DatabaseSync(':memory:')
  db.exec(
    'CREATE TABLE users(id TEXT PRIMARY KEY, name TEXT); CREATE TABLE scores(uid TEXT, subject TEXT,payload TEXT,PRIMARY KEY(uid,subject));CREATE TABLE settings(key TEXT,payload TEXT)',
  )
  db.prepare('INSERT INTO settings VALUES(?,?)').run('schedule', JSON.stringify({ subjects }))
  for (const id of ['a', 'b']) db.prepare('INSERT INTO users VALUES(?,?)').run(id, 'Студент ' + id)
  const t = { db, n: Date.now(), calls: 0, records, secret: randomBytes(32).toString('base64') }
  t.fetcher = async ({ credentials, storage }) => {
    t.calls++
    if (t.error) throw t.error
    if (!credentials) assert.equal(storage.test, 'encrypted-fixture')
    return { storage: { test: 'encrypted-fixture' }, records: t.records }
  }
  t.start = () => setupSync({ db, secret: t.secret, now: () => t.n, fetcher: t.fetcher })
  t.api = t.start()
  return t
}
test('Профиль, раскрытие предметов БРС и расписание из текстовых блоков ИСУ', async () => {
  let url,
    open = new Set()
  const main = {
    innerText: async () =>
      url.endsWith('brs')
        ? 'Экзамен\n' +
          subjects
            .map(
              (s, i) =>
                s +
                '\n' +
                (i === 0 && !open.has(subjects[1]) ? 0 : records[i].base) +
                (open.has(s)
                  ? '\n1-я аттестация\nТекущая аттестация\n5\nДругое\nПосещение\n' +
                    records[i].att +
                    '%\nПремиальные\n0'
                  : ''),
            )
            .join('\n')
        : url.endsWith('time-table')
          ? 'Сегодня\n1 - 2\nМатематика\nЛек. Преподаватель\nИСТ-25ПИШ\nГУК 2-01\n3 - 4'
          : 'Группа\nИСТ-25ПИШ\nФакультет',
    first: () => main,
    or: () => main,
    waitFor: async () => {},
    getByText: (s) =>
      typeof s === 'string'
        ? {
            first: () => ({
              waitFor: async () => {},
              isVisible: async () => true,
              click: async () => open.add(s),
            }),
          }
        : main,
  }
  const page = {
    url: () => url,
    goto: async (u) => {
      url = u
    },
    getByText: () => main,
    getByRole: () => main,
    locator: () => main,
  }
  const result = await collect(page, null, subjects)
  assert.equal(result.records.length, 2)
  assert.equal(result.records[0].details.current1, 5)
  assert.equal(result.records[0].base, 32, 'Итог нужно перечитать после загрузки остальных строк')
  assert.equal(result.records[1].att, 100)
  assert.deepEqual(result.today.lessons, [{ subject: 'Математика', slot: 1, type: 'Лек.', room: 'ГУК 2-01' }])
  assert.equal(belongsToGroup('Группа\nИСТ-25ПИШ2'), false)
  assert.deepEqual(todayFromText('Суббота\n1 - 2\n3 - 4', subjects), [])
})
test('Каждый час после перезапуска, принудительное обновление, истечение сеанса и отключение', async () => {
  const t = setup(),
    a = t.api
  await assert.rejects(a.request('a', 'connect', account, false), { status: 403 })
  await assert.rejects(a.request('a', 'connect', { ...account, consent: false }, true), { status: 400 })
  await a.request('a', 'connect', account, true)
  assert.equal(t.calls, 1)
  const stored = t.db.prepare('SELECT * FROM isu').get()
  assert(!Buffer.from(stored.storage).includes('encrypted-fixture'))
  assert(!JSON.stringify(stored).includes(account.password))
  assert(!JSON.stringify(a.info('a')).includes(account.login))
  assert.equal(a.info('a').ranking.length, 2)
  const b = t.start()
  t.n += 3599999
  await b.step()
  assert.equal(t.calls, 1)
  t.n++
  await b.step()
  assert.equal(t.calls, 2)
  const last = t.n
  t.n += 60000
  await b.request('a', 'refresh', {}, true)
  assert.equal(t.calls, 3)
  await assert.rejects(b.request('a', 'refresh', {}, true), { status: 429 })
  t.error = new Error('sensitive diagnostic')
  t.n += 3600000
  await b.step()
  assert.equal(b.info('a').sync.last, last + 60000)
  assert(!JSON.stringify(b.info('a')).includes('sensitive'))
  assert.equal(b.info('a').sync.linked, true)
  t.error = new PortalError('Войдите снова', true)
  t.n += 3600000
  await b.step()
  assert.equal(b.info('a').sync.linked, false)
  assert.equal(t.db.prepare('SELECT count(*) AS n FROM scores').get().n, 2)
  t.n += 3600000
  await b.step()
  assert.equal(t.calls, 5)
  await b.request('a', 'disconnect', {}, true)
  assert.equal(t.db.prepare('SELECT count(*) AS n FROM scores').get().n, 0)
  t.db.close()
})
test('Рейтинг берёт только полный подтверждённый набор, сохраняет нули, защищён от ручных изменений', async () => {
  const t = setup(),
    a = t.api
  await a.request('a', 'connect', account, true)
  await a.request('a', 'share', { enabled: true }, true)
  assert.deepEqual(a.info('b').ranking[0], { id: 'a', name: 'Студент a', me: false, place: 1, average: 67.5 })
  const read = () =>
    JSON.parse(
      t.db.prepare("SELECT payload FROM scores WHERE uid='a' AND subject=?").get(subjects[0]).payload,
    )
  a.manual('a', subjects[0], { ...read(), goal: 95 })
  assert.equal(read().source, 'isu')
  a.manual('a', subjects[0], { base: 99, att: 100, source: 'isu' })
  assert.equal(read().source, undefined)
  assert.equal(a.info('b').ranking[0].average, 67.5)
  await assert.rejects(a.request('b', 'connect', account, true), { status: 409 })
  t.records = records.slice(0, 1)
  t.n += 60001
  await a.request('b', 'connect', { ...account, login: 'other-student' }, true)
  await a.request('b', 'share', { enabled: true }, true)
  assert.equal(a.info('a').ranking[1].place, null)
  await a.request('a', 'share', { enabled: false }, true)
  assert.deepEqual(a.info('b').ranking[0], { name: 'Имя скрыто', me: false, place: 1, average: 67.5 })
  assert.equal(a.info('b', true).ranking[0].name, 'Студент a')
  await a.request('a', 'share', { enabled: true }, true)
  t.n += 86400001
  assert(a.info('b').ranking.every((r) => r.place === null))
  const entries = [
    { name: 'А', values: { a: { base: 0, att: 0 }, b: { base: 10, att: 0 } } },
    { name: 'Б', values: { a: { base: 5, att: 0 }, b: { base: 5, att: 0 } } },
  ]
  assert.deepEqual(
    ranking(entries, ['a', 'b']).map((x) => [x.average, x.place]),
    [
      [5, 1],
      [5, 1],
    ],
  )
  t.db.close()
})
test('Не допускается одновременное обновление одного аккаунта', async () => {
  const t = setup(),
    a = t.api
  const promise = a.request('a', 'connect', account, true)
  await assert.rejects(a.request('a', 'disconnect', {}, true), { status: 409 })
  await promise
  t.db.close()
})

test('При истечении входа нет повторных попыток с паролем и нет перехода к БРС', async () => {
  const mock = { isVisible: async () => true, first: () => mock, or: () => mock, waitFor: async () => {} }
  const page = {
    goto: async (path) => assert.equal(path, 'https://isu.gstou.ru/'),
    getByRole: () => mock,
    getByText: () => mock,
    url: () => 'https://id.gstou.ru/login',
  }
  await assert.rejects(collect(page, null, subjects), (e) => e instanceof PortalError && e.expired)
  page.url = () => 'https://id.gstou.ru/verify'
  await assert.rejects(collect(page, account, subjects), (e) => e instanceof PortalError && !e.expired)
})

test('Групповая очередь учитывает согласие, проверяет права и работает без паролей', async () => {
  const t = setup(),
    a = t.api
  t.db.exec("ALTER TABLE users ADD COLUMN admin INTEGER DEFAULT 0; UPDATE users SET admin=1 WHERE id='a'")
  await a.request('a', 'connect', account, true)
  await a.request('b', 'connect', { ...account, login: 'another' }, true)
  await a.request('b', 'share', { enabled: true }, true)
  await assert.rejects(a.request('b', 'ranking', {}, true), { status: 403 })
  assert.equal(await a.request('a', 'ranking', {}, true), 2)
  await assert.rejects(a.request('a', 'ranking', {}, true), { status: 429 })
  await a.step()
  await a.step()
  assert.equal(t.calls, 4)
  t.n += 600001
  await a.request('a', 'share', { enabled: true }, true)
  assert.equal(await a.request('a', 'ranking', {}, true), 2)
  await a.step()
  await a.step()
  assert.equal(t.calls, 6)
  t.db.close()
})
test('Вход по ИСУ проверяет пароль заново, сохраняет профиль и не запоминает пароль', async () => {
  const t = setup()
  t.db.exec(
    'ALTER TABLE users ADD COLUMN login TEXT;ALTER TABLE users ADD COLUMN admin INTEGER;ALTER TABLE users ADD COLUMN salt TEXT;ALTER TABLE users ADD COLUMN hash BLOB',
  )
  const creds = { ...account, login: '12345678' }
  const first = await t.api.signIn(creds, creds.login)
  assert.equal(first.admin, true)
  await t.api.request(first.id, 'share', { enabled: true }, true)
  const again = await t.api.signIn(creds, '00000000')
  assert.equal(again.id, first.id)
  assert.equal(again.admin, false)
  assert.equal(t.api.info(first.id).sync.share, true)
  assert.equal(t.calls, 2)
  const user = t.db.prepare('select * from users where id=?').get(first.id)
  assert.equal(user.hash, null)
  assert(!JSON.stringify(user).includes(creds.password))
  t.error = new PortalError('Вход отклонён')
  await assert.rejects(t.api.signIn(creds, creds.login), { status: 502 })
  assert.equal(t.db.prepare('select admin from users where id=?').get(first.id).admin, 0)
  t.db.close()
})
test('Рейтинг учитывает 35 баллов за полную посещаемость', () => {
  const rows = ranking(
    [0, 50, 100].map((att) => ({
      name: String(att),
      values: { a: { base: 20, att }, b: { base: 40, att } },
    })),
    ['a', 'b'],
  )
  assert.deepEqual(
    rows.map((x) => x.average),
    [65, 47.5, 30],
  )
})
import { EventEmitter } from 'node:events'
import { withPortalRenewal } from '../isu.mjs'

test('Portal renewal retries once in the same context after a 401', async () => {
  const page = Object.assign(new EventEmitter(), {
    url: () => 'https://isu.gstou.ru/',
    isClosed: () => false,
    waitForLoadState: async () => {},
  })
  let attempts = 0
  const read = async () => {
    attempts++
    page.emit('response', { status: () => 401, url: () => 'https://backend-isu.gstou.ru/' })
    if (attempts === 2) return records
    throw new Error('pending')
  }
  assert.equal(await withPortalRenewal(page, read, true), records)
  await assert.rejects(withPortalRenewal(page, read, true))
  assert.equal(attempts, 4)
  assert.equal(page.listenerCount('response'), 0)
})

test('Rotated state survives BRS outage and restart, isolated per student', async () => {
  const t = setup()
  for (const login of ['a', 'b']) await t.api.request(login, 'connect', { ...account, login }, true)
  const seen = []
  t.fetcher = async ({ credentials, storage, onSession }) => {
    assert(!credentials)
    seen.push(storage.test)
    if (seen.length === 1) {
      await onSession({ test: 'changed-session' })
      throw new PortalError('BRS unavailable')
    }
    return { storage, records }
  }
  const api = t.start()
  t.n += 3600000
  await api.step()
  await api.step()
  assert.equal(['a', 'b'].filter((id) => api.info(id).sync.last === t.n).length, 1)
  assert(
    !t.db
      .prepare('select storage from isu')
      .all()
      .some((r) => Buffer.from(r.storage).includes('changed-session')),
  )
  t.n += 3600000
  const restarted = t.start()
  await restarted.step()
  await restarted.step()
  assert.deepEqual(seen.slice(2).sort(), ['changed-session', 'encrypted-fixture'])
  for (const id of ['a', 'b']) assert.equal(restarted.info(id).sync.last, t.n)
  t.db.close()
})
test('Initial navigation retries only before credentials are submitted', async () => {
  let visits = 0,
    submits = 0
  const locator = {
    first: () => locator,
    or: () => locator,
    waitFor: async () => {},
    fill: async () => {},
    click: async () => {
      submits++
      throw Error('after submit')
    },
  }
  const page = {
    goto: async () => {
      if (++visits === 1) throw Error('timeout')
    },
    getByText: () => locator,
    getByRole: () => locator,
    locator: () => locator,
    url: () => 'https://id.gstou.ru/login',
  }
  await assert.rejects(collect(page, account, subjects), /after submit/)
  assert.equal(visits, 2)
  assert.equal(submits, 1)
})

test('Verified group can enter before BRS, no password replay or loss of session on BRS failure', async () => {
  const t = setup()
  t.db.exec(
    'ALTER TABLE users ADD COLUMN login TEXT;ALTER TABLE users ADD COLUMN admin INTEGER;ALTER TABLE users ADD COLUMN salt TEXT;ALTER TABLE users ADD COLUMN hash BLOB',
  )
  let finish
  const pause = new Promise((resolve) => {
    finish = resolve
  })
  t.fetcher = async ({ onVerified }) => {
    onVerified('Student', { test: 'encrypted-fixture' })
    await pause
    throw new PortalError('BRS unavailable')
  }
  const api = t.start()
  const u = await api.signIn(account, account.login)
  assert(u.admin)
  assert.equal(api.info(u.id).sync.busy, true)
  assert.equal(api.info(u.id).sync.count, 0)
  assert.equal(api.info(u.id).sync.linked, true)
  finish()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(api.info(u.id).sync.busy, false)
  assert.equal(api.info(u.id).sync.error, 'BRS unavailable')
  assert.equal(api.info(u.id).sync.linked, true)
  assert.equal(api.info(u.id).sync.due, t.n + 120000)
  t.db.close()
})
test('The new profile header supports separators without admitting other groups', () => {
  assert.equal(belongsToGroup('Профиль\n\nКурс, факультет /Группа ИСТ-25ПИШ/Очная форма · 1'), true)
  assert.equal(belongsToGroup('Профиль\nГруппа: ИСТ–25ПИШ'), true)
  assert.equal(belongsToGroup('Профиль /Группа ИСТ-25ПИШ2/Очная форма'), false)
  assert.equal(belongsToGroup('Профиль /Группа ИСТ-25/Очная форма\nЗанятия\nИСТ-25ПИШ'), false)
})
for (const stale of ['late-result', 'expired']) {
  test('Повторный вход при занятом профиле · ' + stale, async () => {
    const t = setup()
    t.db.exec(
      'ALTER TABLE users ADD COLUMN login TEXT;ALTER TABLE users ADD COLUMN admin INTEGER;ALTER TABLE users ADD COLUMN salt TEXT;ALTER TABLE users ADD COLUMN hash BLOB',
    )
    const old = Promise.withResolvers(),
      fresh = Promise.withResolvers()
    let signal,
      n = 0
    t.fetcher = async ({ credentials, onVerified, onSession, signal: controller }) => {
      if (credentials?.password === 'invalid') throw new PortalError('Вход отклонён')
      if (!credentials) {
        signal = controller
        await old.promise
        onSession({ test: 'must not replace new session' })
        if (stale === 'expired') throw new PortalError('Expired', true)
        return { storage: { test: 'stale' }, records: [{ ...records[0], base: 5 }] }
      }
      const storage = { test: 'session-' + ++n }
      onVerified('Student', storage)
      if (n === 2) await fresh.promise
      return { storage, records }
    }
    const api = t.start()
    const u = await api.signIn(account, account.login)
    await new Promise((resolve) => setImmediate(resolve))
    t.n += 3600000
    const syncing = api.step()
    assert(api.info(u.id).sync.busy)
    await assert.rejects(api.signIn({ ...account, password: 'invalid' }, account.login), { status: 502 })
    assert.equal(signal.aborted, false)
    const again = await api.signIn(account, account.login)
    assert.equal(again.id, u.id)
    assert(again.admin)
    assert(signal.aborted)
    const saved = () => t.db.prepare('select storage from isu where uid=?').get(u.id).storage
    const current = saved()
    old.resolve()
    await syncing
    assert.deepEqual(saved(), current)
    assert(api.info(u.id).sync.busy)
    assert.equal(api.info(u.id).sync.count, 2)
    fresh.resolve()
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(api.info(u.id).sync.busy, false)
    assert.equal(api.info(u.id).sync.error, '')
    t.db.close()
  })
}
test('Выход сразу после проверки группы не блокирует следующий вход', async () => {
  const t = setup()
  t.db.exec(
    'ALTER TABLE users ADD COLUMN login TEXT;ALTER TABLE users ADD COLUMN admin INTEGER;ALTER TABLE users ADD COLUMN salt TEXT;ALTER TABLE users ADD COLUMN hash BLOB',
  )
  const delayed = Promise.withResolvers()
  let first
  t.fetcher = async ({ onVerified, signal }) => {
    const storage = { test: 'session' }
    onVerified('Student', storage)
    if (!first) {
      first = signal
      await delayed.promise
    }
    return { storage, records }
  }
  const api = t.start()
  const a = await api.signIn(account, account.login)
  const b = await api.signIn(account, account.login)
  assert.equal(a.id, b.id)
  assert(first.aborted)
  delayed.resolve()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(api.info(a.id).sync.count, 2)
  assert.equal(api.info(a.id).sync.busy, false)
  t.db.close()
})
test('Временный сбой ИСУ до появления формы не повторяет отправку данных', async () => {
  let visits = 0,
    submits = 0,
    fields = 0
  const locator = {
    first: () => locator,
    waitFor: async () => {},
    fill: async () => {
      fields++
    },
    click: async () => {
      submits++
      throw Error('form submitted')
    },
  }
  const page = {
    goto: async () => {
      if (++visits <= 3) throw Error('network timeout')
    },
    getByText: () => locator,
    getByRole: () => locator,
    locator: () => locator,
    url: () => 'https://id.gstou.ru/login',
  }
  await assert.rejects(collect(page, account, subjects), /form submitted/)
  assert.equal(visits, 4)
  assert.equal(submits, 1)
  assert.equal(fields, 2)
  page.goto = async () => {
    throw Error('offline')
  }
  await assert.rejects(collect(page, account, subjects), /Пароль не отправлялся/)
  assert.equal(submits, 1)
  assert.equal(fields, 2)
})
