import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBRS } from '../src/brs.mjs'

const subjects = ['Математика', 'Философия', 'Программирование']
const sample = [
  '/',
  'БРС',
  'Экзамен',
  'Математика',
  '32',
  'Преподаватель:Иванов Иван',
  '1-я аттестация',
  'Текущая аттестация',
  '5',
  'Рубежная аттестация',
  '7',
  '2-я аттестация',
  'Текущая аттестация',
  '10',
  'Рубежная аттестация',
  '0',
  'Другое',
  'Посещение',
  '100%',
  'С/Р',
  '5',
  'Досдача',
  '2',
  'Премиальные',
  '3',
  'Зачет',
  'Философия',
  '0',
]
test('Полный блок БРС и следующий свёрнутый предмет', () => {
  const expected = [
    {
      subject: 'Математика',
      base: 32,
      att: 100,
      details: { current1: 5, exam1: 7, current2: 10, exam2: 0, work: 5, extra: 2, bonus: 3 },
    },
    { subject: 'Философия', base: 0, att: null },
  ]
  for (const sep of ['\n\n', '\r\n', '\t']) assert.deepEqual(parseBRS(sample.join(sep), subjects), expected)
})

test('Нет повторного сложения, ноль отличается от пропуска, сохраняется общая сумма', () => {
  const text =
    'МАТЕМАТИКА 42,75\n2-я аттестация\nРубежная аттестация 0\nТекущая аттестация\n–\nС / Р\n2.5\nПосещение\nПосмотреть посещение\n72,5 %'
  assert.deepEqual(parseBRS(text, subjects), [
    {
      subject: 'Математика',
      base: 42.75,
      att: 72.5,
      details: { current1: null, exam1: null, current2: null, exam2: 0, work: 2.5, extra: null, bonus: null },
    },
  ])
})

test('Проценты постороннего предмета не присваиваются свёрнутому', () => {
  const text = 'Математика\n0\nИстория\n30\nПосещаемость 90%\nФилософия\n1\nЗачёт\nИстория\nПосещение\n100%'
  assert.deepEqual(parseBRS(text, subjects), [
    { subject: 'Математика', base: 0, att: null },
    { subject: 'Философия', base: 1, att: null },
  ])
})

test('Отбрасываем ошибки и дубликаты, выбираем раскрытый вариант', () => {
  const text =
    'Математика\n17\nПрограммирование\n101\nПосещение\n40%\nФилософия\n30\nПосещение\n101%\nМатематика\n17\nПосещаемость 0%'
  assert.deepEqual(parseBRS(text, subjects), [
    { subject: 'Математика', base: 17, att: 0 },
    { subject: 'Философия', base: 30, att: null },
  ])
})
test('Modern cards include attendance once, distinguish actual zero from a pending mark', () => {
  const card = [
    'Математика',
    'Экзамен',
    'Преподаватель',
    '60',
    'из 100',
    '1-Я АТТЕСТАЦИЯ',
    'Текущая',
    '2 / 10',
    'Рубежная',
    '6 / 15',
    '2-Я АТТЕСТАЦИЯ',
    'Текущая',
    '8 / 15',
    'Рубежная',
    '5 / 15',
    'ДОПОЛНИТЕЛЬНО',
    'Самостоятельная работа',
    '8 / 10',
    'Досдача',
    '0 / 20',
    'Премиальные',
    '1 / 20',
    'Посещаемость',
    '30 из 35 б.',
    'Журнал посещений',
    'Философия',
    'Зачет',
    '—',
    'из 100',
    'Загрузка баллов',
    'Программирование',
    'Зачет',
    '0',
    'из 100',
    'Посещаемость',
    '0 из 35 б.',
  ].join('\n')
  const parsed = parseBRS(card, subjects)
  assert.equal(parsed.length, 2)
  assert.equal(parsed[0].base, 30)
  assert.equal(parsed[0].att, 85.71)
  assert.deepEqual(parsed[0].details, {
    current1: 2,
    exam1: 6,
    current2: 8,
    exam2: 5,
    work: 8,
    extra: 0,
    bonus: 1,
  })
  assert.equal(parsed[1].base, 0)
  assert.equal(parsed[1].att, 0)
})
