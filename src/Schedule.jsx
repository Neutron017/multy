import React, { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  MapPin,
  Megaphone,
  Pencil,
  Plus,
  SlidersHorizontal,
} from 'lucide-react'
import { original, days, dateText, indexDay, keyDay, shift } from './model.mjs'
import './schedule.css'

const defaultMonday = '2026-12-14'
const mondayOf = (date) => shift(date, -indexDay(date))
const frequency = ['Обе недели', 'Только 1-я неделя', 'Только 2-я неделя']
const fullDate = (date) => date.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })

export function weekNumber(date, weekOne = defaultMonday) {
  // Считаем календарные недели по датам без локального сдвига часового пояса.
  const delta = Date.parse(keyDay(mondayOf(date))) - Date.parse(weekOne)
  return (Math.abs(delta / 604800000) % 2) + 1
}

export function withWeeks(lessons) {
  return lessons.map((l) => {
    const ref = original.find(
      (x) => x.day === l.day && x.slot === l.slot && x.subject === l.subject && x.type === l.type,
    )
    return { ...l, week: l.week ?? ref?.week ?? 0 }
  })
}

export function lessonsOn(lessons, day, week) {
  return lessons.filter((l) => l.day === day && (!l.week || l.week === week)).sort((a, b) => a.slot - b.slot)
}

const times = ['09:00–10:20', '10:30–11:50', '13:00–14:20', '14:30–15:50']
const fullDays = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']
function DayGrid({ day, all, week, view, edit, compact }) {
  const entries = all.filter((x) => x.day === day)
  const slots = Math.min(10, Math.max(0, ...entries.map((x) => +x.slot || 0)))
  if (!slots) return <p className="day-free">Нет занятий</p>
  return (
    <div className="slot-stack">
      {Array.from({ length: slots }, (_, i) => {
        const slot = i + 1,
          rows = entries.filter((x) => x.slot === slot)
        const halves = rows.some((x) => x.week) ? [1, 2] : [0]
        return (
          <section className="slot-unit" key={slot}>
            <div className="slot-title">
              <b>
                {2 * slot - 1}–{2 * slot} пара
              </b>
              <time>{rows.find((x) => x.time)?.time || times[i]}</time>
            </div>
            {halves
              .filter((w) => !compact || !w || w === week)
              .map((w) => {
                const visible = rows.filter((x) => !x.week || x.week === w)
                return (
                  <div key={w} className={'slot-part ' + (w === week ? 'focus-part' : '')}>
                    {visible.length ? (
                      visible.map((x, j) => (
                        <div key={j} className="class-box" data-type={x.type}>
                          <button onClick={() => view(x)}>
                            <strong>{x.subject}</strong>
                            <span>
                              <em>{x.type}</em>
                              {w > 0 && <small>{w}-я неделя</small>}
                            </span>
                            {(x.room || x.teacher) && (
                              <span className="class-room">
                                {x.room && <MapPin size={13} />}
                                {[x.room, x.teacher].filter(Boolean).join(' · ')}
                              </span>
                            )}
                          </button>
                          {edit && (
                            <button
                              className="edit-slot"
                              aria-label={'Изменить пару ' + x.subject}
                              onClick={() => edit(x)}
                            >
                              <Pencil size={14} />
                            </button>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="slot-gap">{w > 0 && <small>{w}-я неделя</small>}Окно</div>
                    )}
                  </div>
                )
              })}
          </section>
        )
      })}
    </div>
  )
}

export default function Schedule({
  state,
  now,
  lessons,
  subjects,
  go,
  home,
  mutate,
  toast,
  action,
  clearAction,
  components: { Icon, Section, Link, Dialog },
}) {
  const [overview, setOverview] = useState(() => !home && globalThis.innerWidth > 900)
  const [chosen, select] = useState(null),
    [edit, setEdit] = useState(null),
    [item, view] = useState(null),
    [settings, configure] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState('')

  useEffect(() => {
    if (!home && action?.type === 'date') {
      setOverview(false)
      select(action.date)
      clearAction()
    }
  }, [action, home, clearAction])

  const date = chosen || now,
    day = indexDay(date),
    monday = mondayOf(date),
    weekOne = state.schedule?.weekOne || defaultMonday,
    week = weekNumber(date, weekOne),
    all = useMemo(() => withWeeks(lessons), [lessons]),
    canEdit = state.user.admin || state.user.role === 'leader'

  const update = async (data, nextDate) => {
    if (busy) return
    wait(true)
    fail('')
    try {
      await mutate('/api/schedule', 'PUT', { subjects, lessons: all, weekOne, ...data })
      if (nextDate) select(nextDate)
      setEdit(null)
      configure(false)
      toast('Расписание группы обновлено')
    } catch (e) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  const setAnchor = (e) => {
    e.preventDefault()
    const number = +new FormData(e.currentTarget).get('week')
    update({ weekOne: keyDay(shift(monday, (1 - number) * 7)) })
  }
  const save = async (e, remove = false) => {
    e.preventDefault()
    const next = all.filter((l) => l !== edit)
    let updated = subjects,
      nextDate = date
    if (!remove) {
      const data = Object.fromEntries(new FormData(e.currentTarget))
      data.day = day
      data.slot = +data.slot
      data.week = +data.week
      data.subject = data.subject.trim()
      if (!data.subject) return fail('Введите предмет')
      if (!subjects.includes(data.subject)) updated = [...subjects, data.subject]
      next.push(data)
      if (data.week) nextDate = shift(date, (data.week - week) * 7)
    }
    await update({ subjects: updated, lessons: next }, nextDate)
  }
  return (
    <div className="sch-root">
      {!home && (
        <>
          <div className="row gap head">
            <h1>Расписание</h1>
            {(state.user.admin || state.user.role === 'leader') && (
              <button
                className="primary"
                onClick={() => {
                  fail('')
                  setEdit({})
                }}
              >
                <Plus size={19} />
                Добавить пару
              </button>
            )}
          </div>
          <div className="links">
            {(state.user.admin || state.user.role === 'leader') && (
              <button
                className="inline"
                onClick={() => {
                  fail('')
                  configure(true)
                }}
              >
                <SlidersHorizontal size={16} />
                Настроить недели
              </button>
            )}
          </div>
        </>
      )}
      <section className="card schedule">
        {home ? (
          <Section name="Расписание" link="Вся неделя" on={() => go('schedule', { type: 'date', date })} />
        ) : (
          <div className="row section">
            <h2>
              {dateText(monday)} — {dateText(shift(monday, 6))}
            </h2>
            <div className="tools">
              <button
                aria-label="Предыдущая неделя"
                className="circle"
                onClick={() => select(shift(date, -7))}
              >
                <ChevronLeft />
              </button>
              <button className="inline" onClick={() => select(null)}>
                Сегодня
              </button>
              <button aria-label="Следующая неделя" className="circle" onClick={() => select(shift(date, 7))}>
                <ChevronRight />
              </button>
            </div>
          </div>
        )}
        <div className="sch-weekbar">
          <div className="sch-cycle" role="group" aria-label="Учебная неделя">
            {[1, 2].map((n) => (
              <button key={n} aria-pressed={week === n} onClick={() => select(shift(date, (n - week) * 7))}>
                {n}-я неделя
              </button>
            ))}
          </div>
          <span aria-live="polite">
            {home
              ? dateText(monday) + ' — ' + dateText(shift(monday, 6))
              : keyDay(monday) === keyDay(mondayOf(now))
                ? 'Текущая неделя'
                : fullDate(monday)}
          </span>
        </div>
        {!home && (
          <div className="sch-cycle layout-switch">
            <button aria-pressed={!overview} onClick={() => setOverview(false)}>
              День
            </button>
            <button aria-pressed={overview} onClick={() => setOverview(true)}>
              Вся неделя
            </button>
          </div>
        )}
        {!overview && (
          <div className="days">
            {days.map((name, i) => {
              const d = shift(monday, i)
              return (
                <button
                  key={i}
                  aria-pressed={day === i}
                  aria-label={dateText(d, true)}
                  className={day === i ? 'selected' : keyDay(d) === keyDay(now) ? 'today' : ''}
                  onClick={() => select(d)}
                >
                  {name}
                  <strong>{d.getDate()}</strong>
                </button>
              )
            })}
          </div>
        )}
        <div
          className={overview ? 'week-layout' : 'one-day'}
          style={{ '--slots': Math.min(10, Math.max(1, ...all.map((x) => +x.slot || 0))) }}
        >
          {(overview
            ? days.map((_, i) => i).filter((i) => i < 5 || all.some((x) => x.day === i))
            : [day]
          ).map((i) => (
            <section key={i}>
              {!home && (
                <button
                  className="weekday-title"
                  onClick={() => {
                    select(shift(monday, i))
                    setOverview(false)
                  }}
                >
                  {fullDays[i]} <span>{shift(monday, i).getDate()}</span>
                </button>
              )}
              <DayGrid
                day={i}
                all={all}
                week={week}
                view={view}
                compact={home}
                edit={
                  !home && canEdit
                    ? (x) => {
                        select(shift(monday, i))
                        fail('')
                        setEdit(x)
                      }
                    : null
                }
              />
            </section>
          ))}
        </div>
      </section>
      {item && (
        <Dialog title={item.subject} close={() => view(null)}>
          <p>
            {item.type} · {item.slot} пара {item.room && ' · ' + item.room} · {frequency[item.week]}
          </p>
          {[
            ['library', 'Материалы', FolderOpen],
            ['board', 'Объявления по предмету', Megaphone],
            ['scores', 'Мои баллы', ChartNoAxesColumn],
          ].map(([p, title, I]) => (
            <button
              key={p}
              className="entry"
              onClick={() => go(p, { type: 'subject', subject: item.subject })}
            >
              <Icon I={I} />
              {title}
            </button>
          ))}
        </Dialog>
      )}
      {settings && (
        <Dialog title="Настроить недели" close={() => configure(false)}>
          <form className="fields" onSubmit={setAnchor}>
            <label>
              Неделя с понедельника, {fullDate(monday)}
              <select name="week" defaultValue={week}>
                <option value="1">1-я неделя</option>
                <option value="2">2-я неделя</option>
              </select>
            </label>
            <small>
              Сейчас за 1-ю неделю принята неделя с {fullDate(new Date(weekOne + 'T12:00'))}. Изменение
              сдвинет чередование на всех датах для всей группы.
            </small>
            {error && <p role="alert">{error}</p>}
            <button disabled={busy} className="primary">
              Сохранить для группы
            </button>
          </form>
        </Dialog>
      )}
      {edit && (
        <Dialog
          title={days[day] + ' · ' + (edit.subject ? 'Изменить пару' : 'Добавить пару')}
          close={() => setEdit(null)}
        >
          <form className="fields" onSubmit={save}>
            <label>
              Предмет
              <input list="subjects" name="subject" required maxLength={160} defaultValue={edit.subject} />
              <datalist id="subjects">
                {subjects.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </datalist>
            </label>
            <div className="pair">
              <label>
                Номер пары
                <input name="slot" required type="number" min="1" max="10" defaultValue={edit.slot || 1} />
              </label>
              <label>
                Начало
                <input type="time" name="time" defaultValue={edit.time} />
              </label>
            </div>
            <label>
              Повторение
              <select name="week" defaultValue={edit.week ?? week}>
                {frequency.map((name, i) => (
                  <option value={i} key={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Вид занятия
              <select name="type" defaultValue={edit.type}>
                {['Лекция', 'Практика', 'Лабораторная', 'Семинар', 'Консультация', 'Экзамен'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Аудитория
              <input name="room" maxLength="40" defaultValue={edit.room} />
            </label>
            <label>
              Преподаватель
              <input name="teacher" maxLength="90" defaultValue={edit.teacher || ''} />
            </label>
            {error && <p role="alert">{error}</p>}
            <button disabled={busy} className="primary">
              Сохранить
            </button>
            {edit.subject && (
              <button
                className="secondary"
                disabled={busy}
                type="button"
                onClick={(e) => {
                  if (confirm('Убрать эту пару из расписания группы? ' + frequency[edit.week] + '.'))
                    save(e, true)
                }}
              >
                Убрать пару
              </button>
            )}
          </form>
        </Dialog>
      )}
    </div>
  )
}
