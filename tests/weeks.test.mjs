import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { original, subjects } from '../src/model.mjs'
import { scheduleRecord } from '../server-shared.mjs'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const {
  default: Schedule,
  weekNumber,
  withWeeks,
  lessonsOn,
} = await vite.ssrLoadModule('/src/Schedule.jsx').finally(() => vite.close())

const date = (value) => new Date(value + 'T12:00')
test('Отсчёт с 14 декабря, смена в понедельник, даты до начала и на границе года', () => {
  for (const [key, number] of [
    ['2026-11-30', 1],
    ['2026-12-13', 2],
    ['2026-12-14', 1],
    ['2026-12-20', 1],
    ['2026-12-21', 2],
    ['2027-01-03', 1],
    ['2027-01-04', 2],
  ])
    assert.equal(weekNumber(date(key)), number, key)
})

test('Староста может сменить первую неделю, сервер принимает только понедельник и номера 0–2', () => {
  const data = { subjects, lessons: withWeeks(original), weekOne: '2026-12-07' }
  const schedule = scheduleRecord(data)
  assert.equal(weekNumber(date('2026-12-14'), schedule.weekOne), 2)
  assert.equal(weekNumber(date('2026-12-21'), schedule.weekOne), 1)
  assert.throws(() => scheduleRecord({ ...data, weekOne: '2026-12-08' }))
  assert.throws(() => scheduleRecord({ ...data, lessons: [{ ...original[0], week: 3 }] }))
})

test('Варианты третьей пары чередуются, четвёртая только на первой', () => {
  const all = withWeeks(original)
  assert.deepEqual(
    lessonsOn(all, 0, 1).map((l) => l.subject),
    [subjects[8], subjects[3], subjects[3]],
  )
  assert.deepEqual(
    lessonsOn(all, 0, 2).map((l) => l.subject),
    [subjects[8], subjects[9]],
  )
  assert.deepEqual(
    lessonsOn(all, 1, 2).map((l) => l.slot),
    [1, 2],
  )
  assert.deepEqual(
    lessonsOn(all, 3, 2).map((l) => l.slot),
    [2, 3],
  )
  assert.deepEqual(lessonsOn(all, 2, 1), lessonsOn(all, 2, 2))
  assert.deepEqual(lessonsOn(all, 4, 1), lessonsOn(all, 4, 2))
})

test('Настройки старосты не перезаписываются, остальные старые пары идут каждую неделю', () => {
  const lessons = [
    { ...original[1], week: 0 },
    { ...original[2], week: 1 },
    { day: 0, slot: 2, subject: 'Алгебра' },
  ]
  const all = withWeeks(lessons)
  assert.deepEqual(
    all.map((l) => l.week),
    [0, 1, 0],
  )
  assert.equal(lessonsOn(all, 0, 1).length, 3)
  assert.equal(lessonsOn(all, 0, 2).length, 2)
  assert.equal(lessons[2].week, undefined)
})

test('Главная показывает активную неделю, расписание — обе недели с окнами', () => {
  const blank = () => null
  for (const home of [true, false]) {
    const markup = renderToStaticMarkup(
      React.createElement(Schedule, {
        now: date('2026-12-14'),
        state: { user: { admin: false } },
        subjects,
        lessons: original,
        components: { Icon: blank, Section: blank, Dialog: blank, Link: blank },
        home,
      }),
    )
    assert.ok(markup.includes('ГУК 4-04'))
    assert.equal(markup.includes('ГУК 4-49'), !home)
    assert.equal(markup.split('slot-gap').length - 1, home ? 1 : 2)
    assert.ok(markup.includes('10:30–11:50'))
    assert.ok(!markup.includes('Настроить недели'))
    assert.equal(markup.split(subjects[9]).length - 1, home ? 0 : 1)
  }
})

import { gridWeeks } from '../isu.mjs'
test('Размеры ячеек ИСУ: полная, верхняя и нижняя с пустой противоположной половиной', () => {
  const cells = original.map((l, i) => ({
    subject: l.subject,
    block: 0,
    x: l.day,
    y: l.slot,
    full: 198,
    height: l.week ? 124 : 196,
    offset: l.week === 2 ? 73 : 1,
  }))
  assert.deepEqual(
    gridWeeks(cells),
    original.map((x) => x.week),
  )
  cells[3].offset = 73
  assert.equal(gridWeeks(cells)[3], 2)
  assert.equal(gridWeeks(cells.slice(1)), null)
})
