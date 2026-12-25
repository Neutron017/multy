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
  browser = await chromium.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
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
  await friend.setViewportSize({ width: 375, height: 812 })
  const press = (name) => button(friend, name).click()
  const checkChat = async () => {
    const overflow = await friend.evaluate(() =>
      [...document.querySelectorAll('.composer,.thread,.bubbles,.voice-player')]
        .filter((e) => e.scrollWidth > e.clientWidth + 2)
        .map((e) => e.className),
    )
    assert.deepEqual(overflow, [])
  }
  await friend.locator('.message-text').first().dblclick()
  await friend.locator('.chat-reactions').first().waitFor()
  await friend.locator('.msg-more').first().click()
  await snap(friend, 'chat-menu')
  await press('Реакция 🔥')
  await friend.locator('.chat-reactions').getByText('🔥', { exact: false }).waitFor()
  await friend.locator('.msg-more').first().click()
  await press('Ответить')
  await friend.locator('.reply-bar').waitFor()
  const upload = (file) => friend.locator('.composer input[type=file]').setInputFiles(file)
  await upload({ name: 'logo.png', mimeType: 'image/png', buffer })
  await friend.locator('.pending-media img').waitFor()
  await friend.locator('.composer textarea').fill('Вот фото')
  await snap(friend, 'chat-compose')
  await press('Отправить')
  const photo = friend.locator('.bubbles .chat-photo')
  await photo.click()
  await friend.locator('.photo-view img').waitFor()
  await press('Закрыть фото')
  const groupChat = url + '/api/chat/group'
  const state = async () => await (await student.request.get(groupChat)).json()
  const groupData = await state()
  const posted = groupData.messages.at(-1)
  assert.equal(posted.parentText, 'Всем привет!')
  assert.equal(posted.media, 'photo')
  assert.equal(groupData.counts.at(-1).emoji, '🔥')
  assert.equal(
    (await student.request.get(groupChat + '/media/' + posted.id)).headers()['content-type'],
    'image/webp',
  )
  await friend.locator('.bubbles button.quoted').click()
  await friend.locator('.contact button:last-child').filter({ hasText: 'Алина' }).click()
  await friend.locator('.thread h2 .frame-gold').waitFor()
  await press('Записать голосовое')
  await friend.getByText('0:01', { exact: true }).waitFor()
  await snap(friend, 'chat-record')
  await press('Остановить запись')
  await friend.locator('.pending-media audio').waitFor({ state: 'attached' })
  await press('Слушать голосовое')
  await press('Скорость воспроизведения')
  await press('Отправить')
  await friend.locator('.bubbles audio').waitFor({ state: 'attached' })
  const voice = friend.locator('.bubbles .voice-play')
  await voice.click()
  await friend.waitForFunction(() => document.querySelector('.bubbles audio')?.currentTime > 0)
  await checkChat()
  await snap(friend, 'chat-voice')
  const friendId = (await (await friend.request.get(url + '/api/state')).json()).user.id
  const personal = url + '/api/chat/' + friendId
  const dm = async () => await (await student.request.get(personal)).json()
  const lastVoice = (await dm()).messages.at(-1)
  assert.equal(lastVoice.media, 'voice')
  assert.equal((await admin.request.get(personal + '/media/' + lastVoice.id)).status(), 404)
  assert.equal((await student.request.get(groupChat + '/media/' + lastVoice.id)).status(), 404)
  assert.equal((await student.request.get(personal + '/media/' + lastVoice.id)).status(), 200)
  await press('Записать голосовое')
  await press('Отменить запись')
  await friend.locator('.composer').waitFor()
  const video = await friend.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const ctx = canvas.getContext('2d')
    const stream = canvas.captureStream(12)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' })
    const chunks = []
    recorder.ondataavailable = (e) => chunks.push(e.data)
    const done = new Promise((resolve) => (recorder.onstop = resolve))
    recorder.start()
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = '#484bd7'
      ctx.fillRect(0, 0, 320, 180)
      ctx.fillStyle = 'white'
      ctx.font = 'bold 34px sans-serif'
      ctx.fillText('Мульты', 54 + i * 4, 100)
      await new Promise((resolve) => setTimeout(resolve, 90))
    }
    recorder.stop()
    await done
    stream.getTracks().forEach((t) => t.stop())
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()))
  })
  await upload({ name: 'video.webm', mimeType: 'video/webm', buffer: Buffer.from(video) })
  await friend.locator('.pending-media video').waitFor()
  await press('Отправить')
  await friend.locator('.bubbles video').waitFor()
  await friend.locator('.bubbles video').evaluate((e) => e.play())
  await friend.waitForFunction(() => document.querySelector('.bubbles video').currentTime > 0)
  await snap(friend, 'chat-video')
  const lastVideo = (await dm()).messages.at(-1)
  assert.equal(lastVideo.media, 'video')
  const fileURL = personal + '/media/' + lastVideo.id
  const partial = await student.request.get(fileURL, { headers: { Range: 'bytes=2-21' } })
  assert.equal(partial.status(), 206)
  assert.deepEqual(await partial.body(), Buffer.from(video.slice(2, 22)))
  assert.equal((await student.request.get(fileURL, { headers: { Range: 'bytes=90000000-' } })).status(), 416)
  assert.equal((await admin.request.get(fileURL)).status(), 404)
  await friend.setViewportSize({ width: 320, height: 640 })
  await checkChat()
  await snap(friend, 'chat-narrow')
  // Edit without losing an unsent draft, pin two items, forward and delete the source.
  const latestMenu = async () => friend.locator('.msg-more').last().click()
  await friend.locator('.composer textarea').fill('Набросок')
  await latestMenu()
  await snap(friend, 'chat-own-menu')
  await press('Изменить')
  await friend.getByLabel('Текст сообщения').fill('Разбор задачи')
  await press('Сохранить')
  await friend.locator('.message-text').filter({ hasText: 'Разбор задачи' }).waitFor()
  assert.equal(await friend.locator('.composer textarea').inputValue(), 'Набросок')
  await latestMenu()
  await press('Закрепить')
  await press('Закрепить')
  await friend.locator('.pin-strip').waitFor()
  await friend.locator('.msg-more').first().click()
  await press('Закрепить')
  await press('Закрепить')
  await friend.locator('.pin-count').filter({ hasText: '2' }).waitFor()
  await press('Все закреплённые сообщения')
  await friend.locator('.pin-entry .chat-icon').first().click()
  await friend.locator('.pin-strip').getByText('Видео · Разбор задачи').waitFor()
  await snap(friend, 'chat-pinned')
  await latestMenu()
  await press('Переслать')
  const forwardBox = friend.getByRole('dialog', { name: 'Переслать' })
  assert(await button(forwardBox, 'Переслать').isDisabled())
  await button(forwardBox, 'Общий чат').click()
  await snap(friend, 'chat-forward')
  await button(forwardBox, 'Переслать').click()
  await friend.getByText('Сообщение переслано').waitFor()
  const forwarded = (await state()).messages.at(-1)
  assert.equal(forwarded.forwardedFrom, 'Ильяс Алиев')
  assert.equal(forwarded.content, 'Разбор задачи')
  assert.equal(forwarded.media, 'video')
  await latestMenu()
  await press('Удалить')
  await press('Удалить у всех')
  await friend.locator('.bubbles video').waitFor({ state: 'detached' })
  assert.equal(await friend.locator('.pin-strip').count(), 0)
  assert.equal((await student.request.get(fileURL)).status(), 404)
  assert.deepEqual(
    await (await admin.request.get(groupChat + '/media/' + forwarded.id)).body(),
    Buffer.from(video),
  )
  // Forward a custom sticker received in a DM, without giving access to the rest of the DM.
  const adminId = (await (await admin.request.get(url + '/api/state')).json()).user.id
  const stickerSource = (await dm()).messages.find((m) => m.sticker === custom.id)
  assert.equal(
    (await student.request.post(personal + '/forward/' + stickerSource.id, { data: { peer: adminId } })).status(),
    200,
  )
  assert.equal((await admin.request.get(media + '/image')).status(), 200)
  assert.equal((await admin.request.get(personal + '/media/' + lastVoice.id)).status(), 404)
  console.log('OK: edit, draft preserved, pins, forward video and sticker, delete and access checks')
  // An old parent outside the latest page is still available through its quote.
  for (let i = 0; i < 51; i++) await student.request.post(groupChat, { data: { text: 'Строка ' + i } })
  await student.request.post(groupChat, { data: { text: 'Ответ из истории', replyTo: posted.id } })
  await friend.goto(url + '/#chat')
  await friend.locator('.conversations aside > button').click()
  await friend.locator('.bubbles .quoted').last().click()
  await friend.locator('.bubbles .chat-photo').waitFor()
  await checkChat()
  console.log('OK: chat photo and caption, quote, reactions, microphone, video, seeking and private access')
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
