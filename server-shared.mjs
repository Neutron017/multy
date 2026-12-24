// Shared by Node and the authenticated Sites preview.
const MB = 1024 * 1024
function check(test, message = 'Проверьте заполненные поля', status = 400) {
  if (!test) throw Object.assign(new Error(message), { status })
}
function field(value, max, required = false) {
  const text = value ?? ''
  check(typeof text === 'string' && !text.includes('\0'))
  check(text.trim().length <= max, 'В поле допускается до ' + max + ' символов')
  check(!required || text.trim(), 'Заполните обязательные поля')
  return text.trim()
}
const isObject = (obj) => obj && typeof obj === 'object' && !Array.isArray(obj)

const allowed = new Set(
  'pdf doc docx xls xlsx ppt pptx odt ods odp rtf csv md txt jpg jpeg png webp gif zip rar 7z heic mp4 mp3'.split(
    ' ',
  ),
)
const types = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  png: 'image/png',
  webp: 'image/webp',
  txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  csv: 'text/plain; charset=utf-8',
}
const extension = (name) => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '')
const metadata = (user) => ({
  id: crypto.randomUUID(),
  authorId: user.id,
  author: user.name,
  createdAt: new Date().toISOString(),
})
function postRecord(data, user) {
  const { kind } = data
  check(['notice', 'task', 'poll'].includes(kind))
  const title = field(data.title, 160, true)
  const subject = field(data.subject, 160)
  const body = field(data.body, 5000)
  const url = field(data.url, 2048)
  const due = field(data.due, 10)
  check(
    !url || (/^https?:\/\//i.test(url) && URL.canParse(url)),
    'Ссылка должна начинаться с https:// или http://',
  )
  check(
    !due ||
      (/^\d{4}-\d{2}-\d{2}$/.test(due) &&
        !isNaN(Date.parse(due)) &&
        new Date(due).toISOString().startsWith(due)),
    'Неверная дата',
  )
  return { ...metadata(user), kind, title, body, subject, url, due, pinned: data.pinned === true }
}
function materialRecord(data, user) {
  const { file, type } = data
  check(['lecture', 'work','attestation','exam', 'other'].includes(type))
  check(file instanceof File && file.size, 'Прикрепите непустой файл')
  check(file.size <= 30 * MB, 'Максимальный размер файла — 30 МБ', 413)
  const filename = field(file.name, 240, true)
  check(
    !/[\\/:\x00-\x1f\x7f]/.test(filename) && allowed.has(extension(filename)),
    'Недопустимое имя или расширение файла',
  )
  const title = field(data.title, 160, true)
  const subject = field(data.subject, 160, true)
  const description = field(data.description, 3000)
  return { ...metadata(user), type, title, subject, description, filename, size: file.size }
}
function fileHeaders(filename, preview) {
  const ext = extension(filename)
  const type = Object.hasOwn(types, ext) && types[ext]
  check(!preview || type, 'Предпросмотр недоступен', 415)
  return {
    'Content-Type': type || 'application/octet-stream',
    'Content-Disposition':
      (preview ? 'inline' : 'attachment') +
      "; filename*=UTF-8''" +
      encodeURIComponent(filename).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16)),
    'Content-Security-Policy':
      "script-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'none'",
  }
}
function scheduleRecord({ subjects, lessons, weekOne }) {
  check(Array.isArray(subjects) && Array.isArray(lessons) && lessons.every(isObject))
  if (weekOne !== undefined) {
    const d = new Date(weekOne + 'T00:00:00Z')
    check(
      typeof weekOne === 'string' && d.getUTCDay() === 1 && d.toISOString().slice(0, 10) === weekOne,
      'Укажите понедельник первой недели',
    )
  }
  check(
    lessons.every((l) => [undefined, 0, 1, 2].includes(l.week)),
    'Неверный номер недели',
  )
  const unique = [...new Set(subjects.map((s) => field(s, 160, true)))]
  check(unique.length > 0 && unique.length <= 80, 'Проверьте предметы')
  return { subjects: unique, lessons, ...(weekOne ? { weekOne } : {}) }
}
function scoreSubject(id) {
  const subject = field(id, 160, true)
  check(!['__proto__', 'constructor', 'prototype'].includes(subject))
  return subject
}

export {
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
}
