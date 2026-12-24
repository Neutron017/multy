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
  // Only test accounts in this temporary group ever receive these stickers.
  // Observe the signal at the Web Audio output in this isolated browser.
  await friend.evaluate(() => {
    const connect = AudioNode.prototype.connect
    window.peak = 0
    AudioNode.prototype.connect = function (target, ...args) {
      if (target instanceof AudioDestinationNode) {
        const meter = this.context.createAnalyser()
        connect.call(this, meter)
        const samples = new Float32Array(meter.fftSize)
        const interval = setInterval(() => {
          meter.getFloatTimeDomainData(samples)
          window.peak = Math.max(window.peak, ...samples)
        }, 20)
        setTimeout(() => clearInterval(interval), 1300)
      }
      return connect.call(this, target, ...args)
    }
  })
  const sheet = friend.locator('.sticker-sheet')
  const pick = (name) => button(sheet, name).click()
  const openPack = () => button(friend, 'Стикеры').click()
  await friend.locator('.composer textarea').fill('черновик')
  await openPack()
  await pick('Зачёт!')
  await friend.waitForFunction(() => window.peak > 0.005)
  await snap(friend, 'stickers')
  await pick('Отправить')
  await friend.locator('.sticker-post').waitFor()
  assert.equal(await friend.locator('.composer textarea').inputValue(), 'черновик')
  await button(friend, 'Воспроизвести — Зачёт!').click()
  await friend.locator('.effect-stage .in-motion').waitFor()
  await friend.waitForFunction(() =>
    [...document.querySelectorAll('.effect-stage i')].some((i) => Number(getComputedStyle(i).opacity) > 0.6),
  )
  await snap(friend, 'sticker-stage')
  await button(friend, 'Закрыть анимацию').click()
  await button(friend, 'Воспроизвести — Зачёт!').click()
  await friend.locator('.effect-stage').waitFor({ state: 'detached' })
  await openPack()
  await pick('Мои')
  await pick('Создать')
  await sheet
    .locator('input[accept^="image"]')
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer })
  await sheet.locator('.draft-art img').waitFor()
  await sheet.locator('input[placeholder]').fill('Мой стикер')
  await sheet.locator('select').first().selectOption('pulse')
  const wave = Buffer.alloc(44 + 16000)
  wave.write('RIFF')
  wave.writeUInt32LE(wave.length - 8, 4)
  wave.write('WAVEfmt ', 8)
  wave.writeUInt32LE(16, 16)
  wave.writeUInt16LE(1, 20)
  wave.writeUInt16LE(1, 22)
  wave.writeUInt32LE(16000, 24)
  wave.writeUInt32LE(32000, 28)
  wave.writeUInt16LE(2, 32)
  wave.writeUInt16LE(16, 34)
  wave.write('data', 36)
  wave.writeUInt32LE(16000, 40)
  for (let i = 0; i < 8000; i++) wave.writeInt16LE(2000 * Math.sin(i * 0.17), 44 + i * 2)
  await sheet
    .locator('input[accept^="audio"]')
    .setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wave })
  await sheet.getByText('Заменить звук', { exact: false }).waitFor()
  await snap(friend, 'sticker-studio')
  await pick('Сохранить стикер')
  await pick('Мой стикер')
  const [custom] = await (await friend.request.get(url + '/api/stickers')).json()
  const media = url + '/api/stickers/' + custom.id
  assert.equal((await student.request.get(media + '/image')).status(), 404)
  await pick('Отправить')
  await friend.locator('.sticker-post img').waitFor()
  await snap(friend, 'sticker-chat')
  assert.equal((await student.request.get(media + '/image')).status(), 200)
  assert.equal((await admin.request.get(media + '/audio')).status(), 404)
  assert.equal((await admin.request.get(media + '/image')).status(), 404)
  assert.equal(
    (await admin.request.post(url + '/api/chat/group', { data: { sticker: custom.id } })).status(),
    400,
  )
  await friend.evaluate(() => {
    window.peak = 0
  })
  const played = friend.waitForResponse((r) => r.url() === media + '/audio')
  await button(friend, 'Воспроизвести — Мой стикер').click()
  assert.equal((await played).status(), 200)
  await friend.waitForFunction(() => window.peak > 0.005)
  await friend.locator('.sticker-post .in-motion').waitFor()
  await friend.locator('.sticker-post .in-motion').waitFor({ state: 'detached' })
  await button(friend, 'Выключить звук стикеров').click()
  await friend.reload()
  await button(friend, 'Включить звук стикеров').waitFor()
  await friend.setViewportSize({ width: 320, height: 640 })
  await openPack()
  await pick('Работает!')
  await snap(friend, 'sticker-small')
  await pick('Отправить')
  await friend.locator('.sticker-post').waitFor()
  assert.equal(
    (await admin.request.get(url + '/api/chat/group').then((r) => r.json())).messages.at(-1).sticker,
    'code',
  )
  assert.equal((await friend.request.delete(media)).status(), 200)
  assert.equal((await student.request.get(media + '/audio')).status(), 200)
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
  console.log(
    'OK: editor, avatar persistence, access, chat, DM, ranking, privacy, removal, custom stickers and audio playback',
  )
} finally {
  await browser?.close()
  if (proc.exitCode === null) {
    proc.kill()
    await once(proc, 'exit')
  }
  rmSync(dir, { force: true, recursive: true })
}
