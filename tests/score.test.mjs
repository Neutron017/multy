import test from 'node:test'
import assert from 'node:assert/strict'
import { score, parseBRS } from '../src/model.mjs'
test('Посещение, дробные значения и границы', () => {
  assert.equal(score({ base: 32, att: 80 }), 60)
  assert.equal(score({ base: 0, att: 100 }), 35)
  assert.equal(score({ base: 10, att: 0 }), 10)
  assert.equal(score({ base: 23, att: 73.3 }), 48.66)
})
test('Общая сумма без повторения аттестаций, пропуск свёрнутого раздела', () => {
  const rows = parseBRS(
    'БРС\nЭкзамен\nМатематика\n32\n1-я аттестация\nТекущая аттестация\n12\nДругое\nПосещение\n80%\nС/Р\n10\nФилософия\n0\nПрограммирование\n46\nПосещение\n92,5%',
  )
  assert.deepEqual(
    rows.map((x) => x.att),
    [80, null, 92.5],
  )
  assert.equal(score(rows[0]), 60)
  assert.equal(score(rows[2]), 78.38)
})
import { shouldRefreshOnOpen } from '../src/model.mjs'
test('Повторное открытие обновляет только устаревшие данные активного профиля', () => {
  const now = 1000000
  const state = { user: { id: 'a' }, sync: { linked: true, last: now - 300000 } }
  assert(shouldRefreshOnOpen(state, now))
  assert(!shouldRefreshOnOpen(state, now - 1))
  for (const overrides of [
    { user: null },
    { demo: true },
    { sync: { ...state.sync, busy: true } },
    { sync: { linked: false } },
    { sync: { ...state.sync, error: 'temporary', due: now + 100 } },
  ]) {
    assert(!shouldRefreshOnOpen({ ...state, ...overrides }, now))
  }
})
