// Sites. Only use behind a gateway that supplies and authenticates
// oai-authenticated-user-id. Users begin in a private demo.
import seed from './seed.mjs'
import {
  MB,
  check,
  field,
  isObject,
  postRecord,
  materialRecord,
  fileHeaders,
  scheduleRecord,
  scoreSubject,
} from './server-shared.mjs'

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
}
const json = (value, status = 200) => Response.json(value, { status, headers })
async function viewer(request) {
  const account = request.headers.get('oai-authenticated-user-id')
  check(account, 'Войдите в аккаунт, чтобы открыть личную версию сайта', 401)
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(account))
  const id = Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('')
  return { id, name: 'Студент', admin: true }
}
function initial() {
  const data = structuredClone(seed)
  const rows = (kind) =>
    (data[kind] || [])
      .map((x) => ({
        author: 'Староста',
        authorId: 'seed',
        createdAt: new Date().toISOString(),
        ...x,
        id: String(x.id),
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return {
    materials: rows('materials'),
    posts: rows('posts'),
    scores: data.scores || {},
    schedule: data.schedule ?? null,
    done: (data.done || []).map(String),
    favorites: (data.favorites || []).map(String),
  }
}

async function readBody(request, upload) {
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  check(type === (upload ? 'multipart/form-data' : 'application/json'), 'Неверный формат данных', 415)
  const limit = upload ? 30 * MB + 65536 : 256 * 1024
  const length = Number(request.headers.get('content-length'))
  check(length <= limit, 'Слишком большой запрос', 413)
  let data
  try {
    if (upload) {
      data = Object.fromEntries(await request.formData())
    } else {
      const buffer = await request.arrayBuffer()
      check(buffer.byteLength <= limit, 'Слишком большой запрос', 413)
      data = JSON.parse(new TextDecoder().decode(buffer))
    }
  } catch (error) {
    if (error.status) throw error
    check(false, 'Не удалось прочитать данные')
  }
  check(isObject(data))
  return data
}

async function fileResponse(request, env, prefix, state, id, preview) {
  const row = state.materials.find((x) => x.id === id)
  check(row, 'Материал не найден', 404)
  const options = { headers: { ...headers, ...fileHeaders(row.filename, preview) } }
  if (seed.materials?.some((x) => String(x.id) === id)) {
    const url = new URL('/seed-files/' + encodeURIComponent(row.filename), request.url)
    const asset = await env.ASSETS.fetch(new Request(url))
    check(asset.ok && !asset.headers.get('content-type')?.includes('text/html'), 'Файл не найден', 404)
    return new Response(asset.body, options)
  }
  const file = await env.BUCKET.get(prefix + 'files/' + row.id)
  check(file, 'Файл не найден', 404)
  return new Response(file.body, options)
}

const createOnly = () => new Headers({ 'If-None-Match': '*' })
const condition = (etag) => (etag ? { etagMatches: etag } : createOnly())
const groupPath = (code) => 'multy/groups/v1/' + code + '/'
const emptyPersonal = () => ({ done: [], favorites: [], scores: {} })
const publicFields = (data) => ({ materials: data.materials, posts: data.posts, schedule: data.schedule })

async function api(request, env, url) {
  const account = await viewer(request)
  const personalPath = 'multy/v1/' + account.id + '/'
  const bucket = env.BUCKET
  const method = request.method
  const path = url.pathname.slice(5)
  const [resource, id, action] = path.split('/').map(decodeURIComponent)
  if (method !== 'GET') {
    const origin = request.headers.get('origin')
    const site = request.headers.get('sec-fetch-site')
    check(
      site !== 'cross-site' && (site === 'same-origin' || !origin || origin === url.origin),
      'Запрос с другого сайта отклонён',
      403,
    )
  }

  // The account bookmark is the sole source of current membership. Switching
  // groups never changes this account's private demo or deletes past marks.
  const bookmark = personalPath + 'group.json'
  const prior = await bucket.get(bookmark)
  let membership = prior ? await prior.json() : null
  const switching = method === 'POST' && (path === 'group' || path === 'leave')
  if (switching) {
    if (path === 'group') {
      check(!membership, 'Сначала выйдите из текущей группы', 409)
      const body = await readBody(request)
      const name = field(body.name, 64, true).replace(/\s+/gu, ' ')
      check(name.length >= 2, 'Введите имя от 2 до 64 символов')
      check(typeof body.code === 'string', 'Укажите код группы')
      let code = field(body.code, 64).toLowerCase()
      if (!code) {
        code = crypto.randomUUID()
        const group = { founder: account.id, materials: [], posts: [], schedule: null, personal: {} }
        const made = await bucket.put(groupPath(code) + 'state.json', JSON.stringify(group), {
          onlyIf: createOnly(),
        })
        check(made, 'Не удалось создать группу. Повторите попытку.', 409)
      } else {
        check(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(code), 'Неверный код группы')
        check(await bucket.head(groupPath(code) + 'state.json'), 'Группа не найдена', 404)
      }
      membership = { code, name }
    } else {
      check(membership, 'Вы уже вышли из группы', 409)
      membership = null
    }
    const changed = await bucket.put(bookmark, JSON.stringify(membership), { onlyIf: condition(prior?.etag) })
    check(changed, 'Группа изменена в другой вкладке. Обновите страницу.', 409)
  }

  const demo = !membership
  const prefix = demo ? personalPath : groupPath(membership.code)
  const key = prefix + 'state.json'
  const user = demo ? account : { ...account, name: membership.name, admin: false }
  const respond = (data) => {
    if (demo) return json({ ...data, user, demo, hosted: true })
    const { scores, favorites, done } = data.personal[user.id]
    return json({
      ...publicFields(data),
      scores,
      favorites,
      done,
      user,
      demo,
      hosted: true,
      ...(user.admin ? { groupCode: membership.code } : {}),
    })
  }
  const read = async () => {
    const object = await bucket.get(key)
    check(demo || object, 'Группа не найдена', 404)
    const data = object ? await object.json() : initial()
    if (!demo) {
      user.admin = user.id === data.founder
      data.personal[user.id] ??= emptyPersonal()
    }
    return { data, etag: object?.etag }
  }
  if (method === 'GET' || switching) {
    const { data } = await read()
    if (switching || path === 'state') return respond(data)
    if (resource === 'materials' && id && ['download', 'preview'].includes(action)) {
      return fileResponse(request, env, prefix, data, id, action === 'preview')
    }
    check(false, 'Маршрут не найден', 404)
  }

  // Parse each request once. On a conflict, apply this same change to the newer
  // state. Blobs are written before their references and removed after commit.
  let change, uploaded, removed
  if (method === 'POST' && path === 'materials') {
    const form = await readBody(request, true)
    const row = materialRecord(form, user)
    uploaded = prefix + 'files/' + row.id
    await bucket.put(uploaded, form.file)
    change = (data) => {
      const used = data.materials.reduce((sum, item) => sum + (item.size || 0), 0)
      check(used + row.size <= 2048 * MB, 'Закончилось место для материалов', 507)
      data.materials.unshift(row)
    }
  } else if (method === 'POST' && path === 'posts') {
    const row = postRecord(await readBody(request), user)
    change = (data) => data.posts.unshift(row)
  } else if (method === 'DELETE' && ['posts', 'materials'].includes(resource) && id && !action) {
    change = (data) => {
      const row = data[resource].find((x) => x.id === id)
      check(row, 'Запись не найдена', 404)
      check(user.admin || row.authorId === user.id, 'Удалить запись может автор или староста', 403)
      data[resource] = data[resource].filter((x) => x.id !== id)
      const marks = resource === 'posts' ? 'done' : 'favorites'
      for (const person of demo ? [data] : Object.values(data.personal)) {
        person[marks] = person[marks].filter((mark) => mark !== id)
      }
      if (resource === 'materials' && !seed.materials?.some((x) => String(x.id) === id)) {
        removed = prefix + 'files/' + id
      }
    }
  } else if (method === 'PUT' && ['favorites', 'done'].includes(resource) && id && !action) {
    const body = await readBody(request)
    const done = resource === 'done'
    const marked = done ? body.done : body.favorite
    check(typeof marked === 'boolean')
    change = (data, person) => {
      check(
        data[done ? 'posts' : 'materials'].some((x) => x.id === id),
        'Запись не найдена',
        404,
      )
      person[resource] = person[resource].filter((mark) => mark !== id)
      if (marked) person[resource].push(id)
    }
  } else if (method === 'PUT' && resource === 'scores' && id && !action) {
    const subject = scoreSubject(id)
    const score = await readBody(request)
    change = (data, person) => {
      person.scores[subject] = score
    }
  } else if (method === 'PUT' && path === 'schedule') {
    const schedule = scheduleRecord(await readBody(request))
    change = (data) => {
      check(user.admin, 'Редактировать расписание может только староста', 403)
      data.schedule = schedule
    }
  } else check(false, 'Маршрут не найден', 404)

  try {
    for (let attempt = 0; attempt < 6; attempt++) {
      const { data, etag } = await read()
      change(data, demo ? data : data.personal[user.id])
      const onlyIf = condition(etag)
      const stored = await bucket.put(key, JSON.stringify(data), { onlyIf })
      if (stored) {
        if (removed) await bucket.delete(removed)
        return respond(data)
      }
    }
    check(false, 'Данные меняются в другой вкладке. Повторите действие.', 409)
  } catch (error) {
    // Unknown network failures may already have committed; never remove a file
    // if the status of the write is ambiguous.
    if (uploaded && [409, 507].includes(error.status)) await bucket.delete(uploaded)
    throw error
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    try {
      return await api(request, env, url)
    } catch (error) {
      if (error instanceof URIError) return json({ error: 'Неверный адрес' }, 400)
      if (!error.status) console.error(error.message)
      return json({ error: error.status ? error.message : 'Ошибка сервера' }, error.status || 500)
    }
  },
}
