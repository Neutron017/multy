import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'
import assert from 'node:assert/strict'

const root = resolve(import.meta.dirname, '..')
const dir = mkdtempSync(join(tmpdir(), 'multy-profile-'))
const proc = spawn(process.execPath, ['server.mjs'], {
  cwd: root,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'inherit'],
  env: {
    ...process.env,
    MULTY_DATA_DIR: dir,
    HOST: '127.0.0.1',
    PORT: '0',
    MULTY_AUTH: 'local',
    MULTY_ISU_KEY: '',
    MULTY_CODE: 'group',
    MULTY_ADMIN_CODE: 'admin',
  },
})
let browser
try {
  const [line] = await once(proc.stdout, 'data')
  const url = new URL(line.toString().match(/http:\/\/\S+/)[0]).origin
  browser = await chromium.launch()
  const errors = []
  async function login(name, code = 'group') {
    const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
    page.setDefaultTimeout(5000)
    page.on('pageerror', (e) => errors.push(e.message))
    const r = await page.request.post(url + '/api/login', { data: { name, code, pin: 'fixture' } })
    assert(r.ok())
    return page
  }
  const student = await login('Алина Магомедова')
  const friend = await login('Ильяс Алиев')
  const admin = await login('Староста Тест', 'admin')
  const button = (page, name) => page.getByRole('button', { name, exact: true })
  const snap = async (page, name) => {
    if (process.env.PROFILE_SCREEN)
      await page.screenshot({ path: join(process.env.PROFILE_SCREEN, name + '.png') })
    assert(
      await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('dialog[open]')].every(
          (e) => e.scrollWidth <= e.clientWidth + 1,
        ),
      ),
    )
  }
  await student.goto(url)
  await button(student, 'Профиль').click()
  await button(student, 'Изменить').click()
  const buffer = await sharp(join(root, 'public', 'mark.svg'))
    .resize(450, 450)
    .png()
    .toBuffer()
  await student.locator('input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer })
  await student.locator('.identity img').waitFor()
  await button(student, 'Корона').click()
  await button(student, 'Космос').click()
  await student.locator('.profile-edit textarea').fill('Изучаю Python и люблю горы')
  await snap(student, 'edit')
  await button(student, 'Фоны').click()
  await button(student, 'Сообщения — Звёзды').click()
  await button(student, 'Рейтинг — Вершины').click()
  await snap(student, 'backgrounds')
  await student.setViewportSize({ width: 320, height: 640 })
  await snap(student, 'small')
  await student.setViewportSize({ width: 375, height: 812 })
  await button(student, 'Сохранить').click()
  await student.locator('.account .frame-gold img').waitFor()
  await student.reload()
  const source = await student.locator('.account img').getAttribute('src')
  const picture = await friend.request.get(url + source)
  assert.equal(picture.headers()['content-type'], 'image/jpeg')
  assert.equal((await sharp(await picture.body()).metadata()).width, 320)
  assert.equal((await fetch(url + source)).status, 401)
  const me = (await (await student.request.get(url + '/api/state')).json()).user
  const data = { frame: 'none', cover: 'mint', bio: 'Тест', uid: me.id }
  for (const extra of [
    { frame: 'unknown' },
    { bio: 'А'.repeat(141) },
    { photo: 'data:image/jpeg;base64,/9gAAA==' },
  ]) {
    assert.equal(
      (await friend.request.put(url + '/api/profile', { data: { ...data, ...extra } })).status(),
      400,
    )
  }
  assert.ok((await friend.request.put(url + '/api/profile', { data })).ok())
  await student.request.post(url + '/api/chat/group', { data: { text: 'Всем привет!' } })
  await friend.goto(url + '/#ranking')
  await friend.locator('.rating-row .profile-link').waitFor()
  assert.equal(await friend.locator('.rating-row .profile-link').count(), 1)
  assert.equal(await friend.locator('.rating-row.bg-alpine').count(), 0)
  await friend.goto(url + '/#chat')
  await friend.locator('.bubbles .frame-gold img').waitFor()
  await friend.locator('.bubbles article.bg-nebula').waitFor()
  await snap(friend, 'chat')
  await friend.locator('.bubbles .profile-link').click()
  await friend.getByText('Изучаю Python и люблю горы').waitFor()
  await snap(friend, 'card')
  await button(friend, 'Написать сообщение').click()
  await friend.locator('.thread h2 .frame-gold img').waitFor()
  await friend.locator('.thread textarea').fill('Привет!')
  await button(friend, 'Отправить').click()
  await friend.locator('.bubbles .own').waitFor()
  assert.equal((await (await student.request.get(url + '/api/chat/group')).json()).messages.length, 1)
  await admin.setViewportSize({ width: 1280, height: 850 })
  await admin.goto(url + '/#ranking')
  await admin.locator('.rating-row .frame-gold img').waitFor()
  await admin.locator('.rating-row.bg-alpine').waitFor()
  await snap(admin, 'rating')
  await admin.setViewportSize({ width: 375, height: 812 })
  await snap(admin, 'rating-mobile')
  await admin.locator('.rating-row .frame-gold').click()
  await admin.getByText('Изучаю Python и люблю горы').waitFor()
  await snap(admin, 'desktop')
  await student.request.put(url + '/api/profile', { data })
  assert.equal((await student.request.get(url + source)).status(), 200)
  await student.request.put(url + '/api/profile', { data: { ...data, photo: null } })
  assert.equal((await student.request.get(url + source)).status(), 404)
  assert.deepEqual(errors, [])
  console.log('OK: editor, avatar persistence, access, chat, DM, ranking, privacy, removal')
} finally {
  await browser?.close()
  if (proc.exitCode === null) {
    proc.kill()
    await once(proc, 'exit')
  }
  rmSync(dir, { force: true, recursive: true })
}
