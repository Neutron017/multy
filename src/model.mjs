export const subjects = [
  'Программирование',
  'Математика',
  'Операционные системы и среды',
  'Информационные технологии (ИТ)',
  'Статистические методы анализа данных',
  'Иностранный язык',
  'Основы финансовой грамотности',
  'Философия',
  'Прикладная физическая культура и спорт',
  'Вычислительные машины, сети и телекоммуникации',
]
export const days = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
export const original = [
  [0, 1, 8, 'Практика', ''],
  [0, 3, 3, 'Лабораторная', '4-04', 1],
  [0, 3, 9, 'Лекция', '4-49', 2],
  [0, 4, 3, 'Лабораторная', '4-04', 1],
  [1, 1, 5, 'Практика', '3-17'],
  [1, 2, 3, 'Лекция', '4-01а'],
  [1, 3, 7, 'Практика', '0-31', 1],
  [1, 4, 0, 'Лекция', '4-04', 1],
  [2, 1, 4, 'Лекция', '2-08'],
  [2, 2, 2, 'Лекция', '4-01а'],
  [2, 3, 9, 'Лабораторная', '4-19'],
  [3, 1, 6, 'Практика', '4-41', 1],
  [3, 2, 0, 'Лабораторная', '4-01'],
  [3, 3, 4, 'Лабораторная', '2-08'],
  [4, 1, 2, 'Лабораторная', '4-01'],
  [4, 2, 1, 'Лекция', '4-01а'],
  [4, 3, 1, 'Практика', '2-29'],
].map(([day, slot, i, type, r, week = 0]) => ({
  day,
  slot,
  week,
  subject: subjects[i],
  type,
  room: r ? 'ГУК ' + r : '',
  teacher: day === 0 ? { 8: 'Хамагамедов Р. Ш.', 3: 'Джабраилова Т. Р.', 9: 'Хаджиева Л. К.' }[i] || '' : '',
}))
export const portal = 'https://isu.gstou.ru/'
export const services = [
  ['Главная и рейтинг', ''],
  ['Балльно-рейтинговая система', 'brs'],
  ['Зачётная книжка', 'grade-book'],
  ['Расписание занятий', 'time-table'],
  ['Расписание экзаменов', 'time-table-exams'],
]
export const keyDay = (d) =>
  [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
export const shift = (d, i) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, 12)
export const dateText = (d, full = false) =>
  d.toLocaleDateString('ru', {
    day: 'numeric',
    month: full ? 'long' : 'short',
    ...(full ? { weekday: 'long' } : {}),
  })
export const indexDay = (d) => (d.getDay() + 6) % 7
export const clean = (n) => Math.round((Number(n) + 1e-8) * 100) / 100
export const score = (s) => clean((+s.base || 0) + (+s.att || 0) * 0.35)
export const fmt = (n) => clean(n).toLocaleString('ru')
import { parseBRS as parse } from './brs.mjs'
export const parseBRS = (input, list = subjects) => parse(input, list)

// The authenticated server snapshot is always rendered first.
export function shouldRefreshOnOpen(state, now = Date.now()) {
  const sync = state?.sync
  if (!state?.user || state.demo || !sync?.linked || sync.busy) return false
  if (sync.error && sync.due && sync.due > now) return false
  return !sync.last || now - sync.last >= 5 * 60000
}

export function savedAt(last) {
  return new Date(last).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}
