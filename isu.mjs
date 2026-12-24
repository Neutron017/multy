// Read-only connector for a student who explicitly links their own ISU account.
import { original, parseBRS, portal } from './src/model.mjs'
const hosts = new Set(['isu.gstou.ru', 'id.gstou.ru', 'backend-isu.gstou.ru'])
export class PortalError extends Error {
  constructor(message, expired = false) {
    super(message)
    this.expired = expired
  }
}
const authHost = 'https://id.gstou.ru'
const expired = () => new PortalError('Сеанс ИСУ завершён. Подключите аккаунт заново.', true)
const isLogin = (p) => new URL(p.url()).origin === authHost
const mainText = async (p) => p.locator('main').innerText({ timeout: 8000 })
export function belongsToGroup(text) {
  // The new dashboard puts the group inside a slash-separated profile header.
  const header = text.split(/\r?\n/).slice(0, 8).join('\n')
  const compact = /(?:^|[\/|·•])\s*Группа(?:\s*:\s*|\s+)ИСТ\s*[-–‑]\s*25\s*ПИШ\s*(?=[\/|·•]|$)/imu
  return (
    compact.test(header) ||
    /(?:^|\n)\s*Группа(?:\s*:\s*|\s+)ИСТ\s*[-–‑]\s*25\s*ПИШ[ \t]*(?=\r?\n|$)/iu.test(text)
  )
}
export function todayFromText(text, list) {
  const rows = text
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  const result = []
  let slot = 0
  for (let i = 0; i < rows.length; i++) {
    const m = rows[i].match(/^(\d+)\s*[-–—]\s*(\d+)$/)
    if (m) slot = (Number(m[1]) + 1) / 2
    if (slot && list.includes(rows[i])) {
      const next = rows[i + 1] || ''
      const type = (next.match(/^(Пра|Лек|Лаб|Сем)\./i) || [])[0] || ''
      const following = rows.slice(i + 1, i + 5)
      const end = following.findIndex((v) => /^\d+\s*[-–—]\s*\d+$/.test(v) || list.includes(v))
      const room = following.slice(0, end < 0 ? following.length : end).find((v) => /^ГУК\s/iu.test(v)) || ''
      result.push({ slot, subject: rows[i], type, room })
    }
  }
  return result
}
export async function collect(page, credentials, subjects, checkpoint, authenticated) {
  const enter = async (path, timeout = 30000) => {
    const response = await page.goto(portal + path, { waitUntil: 'commit', timeout })
    if (response?.status?.() >= 500) throw new PortalError('Сервер университета временно недоступен.')
  }
  const dashboard = page.getByText(/^(?:Группа\s*:?\s*)?[А-ЯЁ]+\s*[-–‑]\s*\d{2}[А-ЯЁ0-9 -]*$/i).first()
  const username = page.getByRole('textbox', { name: /имя пользователя|логин|номер студента/i }).first()
  // Retry only before filling in credentials. Each attempt starts with a fresh
  // navigation and gets part of a single, bounded time budget.
  const deadline = Date.now() + 115000
  const remaining = (limit) => Math.max(1, Math.min(limit, deadline - Date.now()))
  for (let attempt = 0; ; attempt++) {
    let stage = 'страницу ИСУ'
    let interrupt
    const failed = new Promise((_, reject) => {
      interrupt = (request) => {
        if (!request.isNavigationRequest() || request.failure()?.errorText === 'net::ERR_ABORTED') return
        if (request.frame() === page.mainFrame()) reject(new Error('Navigation interrupted'))
      }
    })
    page.on?.('requestfailed', interrupt)
    try {
      await Promise.race([enter('', remaining(16000)), failed])
      stage = 'форму входа ИСУ'
      if (credentials && page.waitForURL) {
        await Promise.race([
          page.waitForURL((u) => u.origin === authHost && u.pathname === '/login', {
            waitUntil: 'commit',
            timeout: remaining(45000),
          }),
          failed,
        ])
      }
      await Promise.race([
        (credentials ? username : dashboard.or(username).first()).waitFor({
          state: 'visible',
          timeout: remaining(35000),
        }),
        failed,
      ])
      if (credentials && page.waitForURL) {
        await page.locator('input[type="password"]').waitFor({ state: 'visible', timeout: remaining(10000) })
        if (!isLogin(page)) throw new Error('Pending redirect')
      }
      break
    } catch (error) {
      if (process.env.MULTY_TIMING === '1') console.log('ИСУ', stage, attempt + 1, error.name)
      if (page.isClosed?.() || attempt >= 4 || deadline - Date.now() < 3500)
        throw new PortalError('Не удалось загрузить ' + stage + '. Пароль не отправлялся. Попробуйте позже.')
    } finally {
      page.off?.('requestfailed', interrupt)
    }
    await page.waitForTimeout?.(Math.min(3000, 1000 * (attempt + 1)))
  }
  if (credentials && !isLogin(page)) throw new PortalError('Не удалось открыть форму входа университета.')
  if (isLogin(page)) {
    if (!credentials) {
      // A single sign-on redirect can briefly render the login form.
      await dashboard.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {})
      if (isLogin(page) && (await username.isVisible())) throw expired()
    } else {
      if (new URL(page.url()).pathname !== '/login')
        throw new PortalError('Проверьте вход на сайте университета.')
      await username.fill(credentials.login)
      await page.locator('input[type="password"]').fill(credentials.password)
      await page.getByRole('button', { name: /^(вход|войти)$/i }).click({ noWaitAfter: true })
      // An interrupted profile read should not cause a second form submission.
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await dashboard.waitFor({ state: 'visible', timeout: attempt === 0 ? 48000 : 42000 })
          break
        } catch {
          if (isLogin(page) && (await username.isVisible()))
            throw new PortalError('Проверьте логин и пароль. Дополнительную проверку пройдите в ИСУ.')
          if (attempt === 2 || page.isClosed())
            throw new PortalError('ИСУ не загрузила профиль. Попробуйте позже.')
          await enter('').catch(() => {})
        }
      }
    }
  }
  let profile = ''
  // The profile labels are rendered before the profile data arrives.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) {
      await enter('')
      await dashboard.waitFor({ state: 'visible', timeout: 30000 })
    }
    await page
      .locator('main')
      .getByText(/ИСТ\s*[-–‑]\s*25\s*ПИШ/i)
      .first()
      .waitFor({ state: 'visible', timeout: 34000 })
      .catch(() => {})
    if (new URL(page.url()).origin !== new URL(portal).origin)
      throw new PortalError('Не удалось проверить профиль ИСУ.')
    profile = await mainText(page)
    if (belongsToGroup(profile)) break
    if (/(?:^|\n)Группа\s*:?\s+[А-ЯЁ]+[-–‑]\d{2}/iu.test(profile))
      throw new PortalError('Доступ открыт только группе ИСТ-25ПИШ.', true)
    if (attempt) throw new PortalError('ИСУ не загрузила данные группы. Повторите попытку позже.')
  }
  await checkpoint?.()
  const fullName =
    profile.match(/(?:^|\n)ФИО\s+([^\n]+)/iu)?.[1] ||
    profile.match(/^(?:Доброе утро|Добрый (?:день|вечер)|Доброй ночи|Здравствуйте),\s*([^\n!]+)/iu)?.[1]
  const parts = fullName?.trim().split(/\s+/u)
  const displayName = parts?.length >= 2 ? (parts[1] + ' ' + parts[0][0] + '.').slice(0, 64) : 'Студент'
  await authenticated?.(displayName)
  // A slow timetable must not hold up the grades. Reuse the verified browser context.
  const parallel = page.context
    ? (async () => {
        const tab = await page.context().newPage()
        let timer
        try {
          return await Promise.race([
            readTimetable(tab, subjects),
            new Promise((resolve) => {
              timer = setTimeout(() => resolve({}), 16000)
            }),
          ])
        } finally {
          clearTimeout(timer)
          await tab.close().catch(() => {})
        }
      })().catch(() => ({}))
    : null
  await enter('brs')
  await page.waitForLoadState?.('domcontentloaded', { timeout: 40000 })
  const main = page.locator('main')
  await main
    .getByText(/^(Зач[её]т|Экзамен)$/i)
    .first()
    .waitFor({ state: 'visible', timeout: 40000 })
  // Older accounts can still use the accordion layout.
  const records = []
  await main
    .getByText(subjects[0], { exact: true })
    .first()
    .waitFor({ state: 'visible', timeout: 6000 })
    .catch(() => {})
  const initial = await mainText(page)
  const cards = /из\s+100|загрузка баллов|сумма баллов с посещаемостью/iu.test(initial)
  if (cards) {
    // All ten summaries are already expanded. Do not click them or wait on analytics.
    await main
      .getByText(/загрузка баллов/i)
      .first()
      .waitFor({ state: 'hidden', timeout: 45000 })
      .catch(() => {})
    const parsed = parseBRS(await mainText(page), subjects)
    records.push(...parsed)
  } else {
    if (page.waitForLoadState) await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {})
    for (const subject of subjects) {
      const heading = main.getByText(subject, { exact: true }).first()
      if (!(await heading.isVisible())) continue
      const read = async () => parseBRS(await mainText(page), subjects).find((x) => x.subject === subject)
      let item = await read()
      if (!item || new URL(page.url()).origin !== new URL(portal).origin) continue
      if (item.att == null) await heading.click({ timeout: 3500 })
      const limit = Date.now() + 2200
      do {
        item = await read()
        if (item?.att != null && item.details && item.details.bonus != null && (item.att || item.base)) break
        await new Promise((resolve) => setTimeout(resolve, 150))
      } while (Date.now() < limit)
      if (item?.att != null) records.push(item)
    }
  }
  await checkpoint?.()
  const finalRows = parseBRS(await mainText(page), subjects)
  for (const row of finalRows) {
    const i = records.findIndex((x) => x.subject === row.subject)
    if (i >= 0 && row.att != null && row.details?.bonus != null && (row.att || row.base)) records[i] = row
  }
  if (!records.length) throw new PortalError('Не удалось прочитать БРС. Последние данные сохранены.')
  const timetable = parallel || readTimetable(page, subjects)
  return { records, displayName, ...(await timetable) }
}

async function readTimetable(page, subjects) {
  const main = page.locator('main')
  let today = null
  try {
    await page.goto(portal + 'time-table', { waitUntil: 'commit', timeout: 12000 })
    await main
      .getByText(/^1\s*[-–—]\s*2$/)
      .first()
      .waitFor({ timeout: 6500 })
    const lessons = todayFromText(await mainText(page), subjects)
    if (lessons.length) today = { date: new Date(Date.now() + 10800000).toISOString().slice(0, 10), lessons }
  } catch {
    return { today, weeks: null }
  }
  let weeks = null
  if (page.evaluate) {
    try {
      await main.getByText('На неделю', { exact: true }).click()
      await main.getByText('Понедельник', { exact: true }).first().waitFor()
      const grid = await main.locator('h5').evaluateAll(
        (hs, names) =>
          hs
            .filter((h) => names.includes(h.innerText.trim()))
            .map((h) => {
              const part = h.parentElement.parentElement
              const cell = part.parentElement
              const rect = part.getBoundingClientRect(),
                box = cell.getBoundingClientRect()
              return {
                subject: h.innerText.trim(),
                block: cell.parentElement.getBoundingClientRect().top,
                x: box.left,
                y: box.top,
                offset: rect.top - box.top,
                height: rect.height,
                full: box.height,
              }
            }),
        subjects,
      )
      weeks = gridWeeks(grid)
    } catch {
      /* Do not replace a known timetable with a partial grid. */
    }
  }
  return { today, weeks }
}

// Cell content can stretch the upper half to more than 50% of its parent.
// Use the gaps at its edges rather than the ratio of the two heights.
export function gridWeeks(grid) {
  if (grid.length !== original.length) return null
  const sorted = grid
    .slice()
    .sort((a, b) => a.block - b.block || a.x - b.x || a.y - b.y || a.offset - b.offset)
  const weeks = []
  for (const [i, r] of sorted.entries()) {
    if (original[i].subject !== r.subject || !(r.height > 0 && r.full >= r.height)) return null
    const top = r.offset <= 4,
      bottom = r.full - r.offset - r.height <= 4
    if (!top && !bottom) return null
    weeks.push(top && bottom ? 0 : top ? 1 : 2)
  }
  return weeks
}

// The university web client owns its OAuth grant. Let it handle 401 and
// retry a failed read once in the same context after its redirects settle.
export async function withPortalRenewal(page, read, linked) {
  if (!linked) return read()
  let challenged = false
  const observe = (response) => {
    if (response.status() === 401 && new URL(response.url()).origin === 'https://backend-isu.gstou.ru')
      challenged = true
  }
  page.on('response', observe)
  try {
    return await read()
  } catch (error) {
    if (!challenged || page.isClosed() || error.expired) throw error
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
    if (isLogin(page) && (await page.locator('input[type="password"]').isVisible())) throw expired()
    return await read()
  } finally {
    page.off('response', observe)
  }
}

export async function readISU({ credentials, storage, subjects, onSession, onVerified, signal }) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({ headless: true, timeout: 20000 })
  const stop = () => browser.close().catch(() => {})
  const timeout = setTimeout(stop, 300000)
  signal?.addEventListener('abort', stop, { once: true })
  let page
  try {
    signal?.throwIfAborted()
    const context = await browser.newContext({
      locale: 'ru-RU',
      timezoneId: 'Europe/Moscow',
      storageState: storage,
      serviceWorkers: 'block',
      acceptDownloads: false,
    })
    context.setDefaultTimeout(7500)
    // Routing disables Chromium's HTTP cache. Reuse only versioned JS bundles
    // inside this student's isolated context, never API data or cookies.
    const scripts = new Map()
    const bundle = (url) =>
      url.origin === 'https://isu.gstou.ru' &&
      !url.search &&
      /^\/static\/js\/[\w.-]+\.[a-f0-9]{8,}\.chunk\.js$/.test(url.pathname)
    context.on('response', async (response) => {
      const url = new URL(response.url())
      if (
        response.status() === 200 &&
        bundle(url) &&
        response.request().resourceType() === 'script' &&
        /javascript/.test(response.headers()['content-type'] || '') &&
        !scripts.has(url.href)
      ) {
        const bytes = await response.body().catch(() => null)
        if (bytes?.length) scripts.set(url.href, bytes)
      }
    })
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (['image', 'media', 'font'].includes(route.request().resourceType())) return route.abort()
      if (scripts.has(url.href) && route.request().resourceType() === 'script')
        return route.fulfill({ contentType: 'application/javascript', body: scripts.get(url.href) })
      if (
        url.href === portal &&
        route.request().resourceType() === 'document' &&
        route.request().method() === 'GET'
      ) {
        try {
          const response = await route.fetch({ timeout: 6500, maxRedirects: 0 })
          if (response.status() === 200 && response.headers()['content-type']?.includes('text/html'))
            return route.fulfill({ response })
          if (response.status() < 500) return route.fulfill({ response })
        } catch {
          /* Let the browser load the public page normally. */
        }
      }
      // Public static scripts are safe to retry independently of the login flow.
      if (bundle(url) && route.request().method() === 'GET' && route.request().resourceType() === 'script') {
        try {
          const response = await route.fetch({ timeout: 12000, maxRedirects: 0 })
          if (response.ok()) return route.fulfill({ response })
        } catch {
          /* Let Chromium perform the normal download. */
        }
      }
      return url.protocol === 'https:' && hosts.has(url.host) ? route.continue() : route.abort()
    })
    page = await context.newPage()
    const checkpoint = async () => {
      if (onSession) await onSession(await context.storageState())
    }
    const data = await withPortalRenewal(
      page,
      () =>
        collect(
          page,
          credentials,
          subjects,
          checkpoint,
          onVerified ? async (name) => onVerified(name, await context.storageState()) : undefined,
        ),
      !!storage,
    )
    return { ...data, storage: await context.storageState() }
  } catch (e) {
    if (e instanceof PortalError) throw e
    if (
      !credentials &&
      page &&
      !page.isClosed() &&
      isLogin(page) &&
      (await page
        .locator('input[type="password"]')
        .isVisible()
        .catch(() => false))
    )
      throw expired()
    throw new PortalError('ИСУ не ответила или изменила формат. Повторите обновление позже.')
  } finally {
    signal?.removeEventListener('abort', stop)
    clearTimeout(timeout)
    await browser.close().catch(() => {})
  }
}
