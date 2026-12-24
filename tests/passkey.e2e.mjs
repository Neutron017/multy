import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { resolve, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
const root = resolve(import.meta.dirname, '..')
const tmp = mkdtempSync(join(root, '.key-test-'))
for (const f of ['server.mjs', 'sync.mjs', 'src', 'dist/client', 'server-shared.mjs'])
  cpSync(join(root, f), join(tmp, f), { recursive: true })
writeFileSync(
  join(tmp, 'isu.mjs'),
  `
export class PortalError extends Error{}
export async function readISU({credentials,subjects,onVerified}){
 const storage={test:true}
 if(credentials)onVerified('Тест',storage)
 else await new Promise(resolve=>setTimeout(resolve,3000))
 return {storage,records:subjects.map(subject=>({subject,att:100,base:credentials?25:40}))}
}`,
)
const child = spawn(process.execPath, ['server.mjs'], {
  cwd: tmp,
  windowsHide: true,
  env: {
    ...process.env,
    MULTY_DATA_DIR: join(tmp, 'data'),
    MULTY_AUTH: 'isu',
    MULTY_ADMIN_LOGIN: '12345678',
    MULTY_ISU_KEY: randomBytes(32).toString('base64'),
    PORT: '0',
    HOST: '127.0.0.1',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
})
let browser, page
try {
  const [line] = await once(child.stdout, 'data')
  const url = line
    .toString()
    .match(/http:\/\/\S+/)[0]
    .replace('127.0.0.1', 'localhost')
  browser = await chromium.launch()
  page = await browser.newPage()
  const client = await page.context().newCDPSession(page)
  await client.send('WebAuthn.enable')
  await client.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  page.setDefaultTimeout(6500)
  page.on('pageerror', (e) => console.log(e.message))
  page.on('response', (r) => {
    if (r.url().includes('/api/passkey/')) console.log(new URL(r.url()).pathname, r.status())
  })
  page.on('console', (m) => console.log(m.text().slice(0, 100)))
  page.on('requestfailed', (r) => console.log(r.failure()))
  await page.goto(url)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.fill('[name=login]', '12345678')
  await page.fill('[name=password]', 'fixture')
  await page.check('[name=consent]')
  await click('Войти')
  await click('Профиль')
  await page.waitForTimeout(500)
  await page.getByText('Настройки аккаунта').click()
  await click('Добавить ключ')
  await page.getByText('Готово.', { exact: false }).waitFor()
  await click('Выйти')
  await page.locator('[name=login]').waitFor()
  const db = new DatabaseSync(join(tmp, 'data/group.sqlite'))
  db.exec('UPDATE isu SET last=last-600000')
  db.close()
  const t = Date.now()
  await click('Войти по ключу')
  await click('БРС')
  await page.waitForFunction(() => document.querySelector('.grade-dial')?.innerText === '60')
  console.log('cached in', Date.now() - t, 'ms')
  await page.waitForFunction(() => document.querySelector('.grade-dial')?.innerText === '75')
  console.log('background complete')
  await click('Профиль')
  page.on('dialog', (d) => d.accept())
  await page.getByText('Настройки аккаунта').click()
  await click('Удалить все ключи')
  await page.getByText('Ключи удалены').waitFor()
  await click('Выйти')
  await click('Войти по ключу')
  await page.locator('form [role=alert]').waitFor()
  assert.equal((await (await page.request.get(url + '/api/state')).json()).user, null)
  console.log('revocation ok')
} catch (e) {
  console.log((await page?.locator('body').innerText())?.slice(-450))
  throw e
} finally {
  await browser?.close()
  child.kill()
  await once(child, 'exit')
  if (tmp.startsWith(join(root, '.key-test-'))) rmSync(tmp, { recursive: true, force: true })
}
