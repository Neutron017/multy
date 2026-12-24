export const labels = {
  current1: 'Текущая аттестация · 1-я',
  exam1: 'Рубежная аттестация · 1-я',
  current2: 'Текущая аттестация · 2-я',
  exam2: 'Рубежная аттестация · 2-я',
  work: 'Самостоятельная работа',
  extra: 'Досдача',
  bonus: 'Премиальные',
}

const normalize = (s) => s.trim().replace(/\s+/gu, ' ').toLowerCase().replaceAll('ё', 'е')
const decimal = /^\d+(?:[.,]\d+)?$/u
function points(s) {
  if (!s || !decimal.test(s)) return null
  const n = Number(s.replace(',', '.'))
  return n <= 100 ? n : null
}

// The new dashboard includes attendance in the displayed total. Convert the
// card to the same units as older forms before using the shared score formula.
function parseCards(lines, subjects) {
  const result = []
  const starts = lines.flatMap((line, i) => (subjects.has(line) ? [i] : []))
  for (const [j, start] of starts.entries()) {
    const card = lines.slice(start, starts[j + 1] ?? lines.length)
    const end = card.findIndex((v) => /^из\s+100$/.test(v))
    const total = points(card[end - 1])
    const match = card.join(' ').match(/посещаемость\s+(\d+(?:[.,]\d+)?)\s+из\s+35(?:\s|$)/u)
    if (end < 2 || total == null || !match) continue
    const attendance = points(match[1])
    if (attendance == null || attendance > 35 || attendance > total) continue
    const details = Object.fromEntries(Object.keys(labels).map((k) => [k, null]))
    let period
    for (let i = end + 1; i < card.length; i++) {
      const label = card[i]
      const heading = label.match(/^([12])\s*[-–—]?\s*(?:я|ая)?\s+аттестация$/)
      if (heading) {
        period = heading[1]
        continue
      }
      const key =
        label === 'текущая'
          ? 'current' + period
          : label === 'рубежная'
            ? 'exam' + period
            : { 'самостоятельная работа': 'work', досдача: 'extra', премиальные: 'bonus' }[label]
      if (key && Object.hasOwn(details, key)) details[key] = points(card[i + 1]?.split('/')[0].trim())
    }
    result.push({
      subject: subjects.get(card[0]),
      base: Math.round((total - attendance) * 100) / 100,
      att: Math.round((attendance * 10000) / 35) / 100,
      details,
    })
  }
  return result
}

// Chromium copies table cells with tabs and blocks with line breaks.
// Keep boundaries so a collapsed course never borrows the next course's percentage.
export function parseBRS(input, list) {
  const subjects = new Map(list.map((s) => [normalize(s), s]))
  const lines = input
    .split(/[\r\n\t]+/u)
    .map(normalize)
    .filter(Boolean)
  if (lines.includes('из 100') || lines.includes('загрузка баллов')) return parseCards(lines, subjects)
  const found = new Map()
  let row, period
  function finish() {
    if (!row) return
    const old = found.get(row.subject)
    if (
      !old ||
      (old.att == null && row.att != null) ||
      (old.att === row.att && old.base === row.base && !old.details && row.details)
    ) {
      found.set(row.subject, row)
    }
    row = null
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const joined = line.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)$/u)
    const subject = subjects.get(line) || (joined && subjects.get(joined[1]))
    if (subject) {
      finish()
      const base = points(subjects.has(line) ? lines[i + 1] : joined[2])
      if (base != null) {
        row = { subject, base, att: null }
        period = null
        if (subjects.has(line)) i++
      }
      continue
    }
    if (!row) continue
    if (/^(?:экзамен|зачет|дифференцированный зачет|курсовая работа|курсовой проект)$/u.test(line)) {
      finish()
      continue
    }
    const header = line.match(/^([12])\s*[-–—]?\s*(?:я|ая)?\s*аттестация$/u)
    if (header) {
      period = header[1]
      continue
    }
    if (line === 'посмотреть посещение') continue
    if (line === 'другое') {
      period = null
      continue
    }
    if (/^посещ(?:ение|аемость)(?:$|[ :])/u.test(line)) {
      const match = lines
        .slice(i, i + 4)
        .join(' ')
        .match(/^посещ(?:ение|аемость)\s*:?\s*(?:посмотреть посещение\s*)?(\d+(?:[.,]\d+)?)\s*%/u)
      if (match) row.att = points(match[1])
      continue
    }
    const field = line.match(
      /^(текущая(?: аттестация)?|рубежная(?: аттестация)?|с\s*\/\s*р|самостоятельная работа|досдача|премиальные(?: баллы)?)\s*:?\s*(\d+(?:[.,]\d+)?)?$/u,
    )
    if (field) {
      const name = field[1]
      let key
      if (name.startsWith('текущая')) key = period && 'current' + period
      else if (name.startsWith('рубежная')) key = period && 'exam' + period
      else if (name === 'досдача') key = 'extra'
      else if (name.startsWith('премиальные')) key = 'bonus'
      else key = 'work'
      const value = points(field[2] ?? lines[i + 1])
      if (key && value != null) {
        row.details ??= Object.fromEntries(Object.keys(labels).map((k) => [k, null]))
        row.details[key] = value
      }
      continue
    }
    // A heading followed by a bare total can also belong to a course
    // missing from the local schedule (e.g. an elective).
    if (/^[а-яa-z]/u.test(line) && decimal.test(lines[i + 1])) finish()
  }
  finish()
  return [...found.values()]
}
