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
  page.setDefaultTimeout(7500)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const submit = async (password, login = '12345678') => {
    await page.fill('[name=login]', login)
    await page.fill('[name=password]', password)
    await click('Войти')
  }
  const logout = async () => {
    await click('Профиль')
    await click('Выйти')
    await page.locator('[name=login]').waitFor()
  }
  let online = 0
  let leaked = false
  page.on('request', (req) => {
    if (req.url().endsWith('/api/login')) online++
    if (req.url().endsWith('/api/unlock') && req.postData().includes('fixture')) leaked = true
  })
  await page.goto(url)
  await page.check('[name=consent]')
  await page.check('[name=remember]')
  await submit('fixture')
  await logout()
  const db = new DatabaseSync(join(tmp, 'data/group.sqlite'))
  db.exec('UPDATE isu SET last=last-600000')
  const query = async () => await (await page.request.get(url + '/api/state')).json()
  assert.equal((await query()).user, null)
  await page.reload()
  await page.getByText('Войти через ИСУ').waitFor()
  const other = await browser.newContext()
  assert.equal((await (await other.request.get(url + '/api/state')).json()).deviceSalt, undefined)
  await other.close()
  for (const [password, login] of [
    ['nope', '12345678'],
    ['fixture', '12345679'],
  ]) {
    const rejected = page.waitForResponse((r) => r.url().endsWith('/api/unlock'))
    await submit(password, login)
    assert.equal((await rejected).status(), 403)
    assert.equal((await query()).user, null)
  }
  const start = Date.now()
  await submit('fixture')
  await click('БРС')
  await page.waitForFunction(() => document.querySelector('.grade-dial')?.innerText === '60')
  console.log('cached in', Date.now() - start, 'ms')
  assert((await query()).user.admin)
  assert((await query()).sync.busy)
  await page.waitForFunction(() => document.querySelector('.grade-dial')?.innerText === '75')
  console.log('background complete')
  assert.equal(leaked, false)
  assert.equal(online, 1)
  await page.setViewportSize({width:375,height:812})
  await click('Профиль')
  await page.locator('.score-update').waitFor()
  if(process.env.PROFILE_SCREEN) await page.screenshot({path:join(process.env.PROFILE_SCREEN,'account.png')})
  page.on('dialog', (d) => d.accept())
  await page.getByText('Настройки аккаунта').click()
  await click('Забыть браузер')
  await page.getByText('Быстрый вход отключён').waitFor()
  await click('Выйти')
  await page.locator('[name=consent]').waitFor()
  assert.equal((await query()).deviceSalt, undefined)
  console.log('forget ok')
  await page.check('[name=consent]')
  await submit('fixture')
  await logout()
  db.exec('UPDATE remembered SET expires=0')
  await page.reload()
  await page.locator('[name=consent]').waitFor()
  assert.equal((await query()).deviceSalt, undefined)
  console.log('expiration ok')
  db.close()
} catch (e) {
  console.log((await page?.locator('body').innerText())?.slice(-450))
  throw e
} finally {
  await browser?.close()
  child.kill()
  await once(child, 'exit')
  if (tmp.startsWith(join(root, '.key-test-'))) rmSync(tmp, { recursive: true, force: true })
}
