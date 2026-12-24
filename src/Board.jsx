import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  CalendarClock,
  CalendarPlus,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  Circle,
  CircleCheck,
  ClipboardList,
  Megaphone,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import './board.css'

const kinds = {
  notice: { label: 'Объявление', plural: 'Объявления', icon: Megaphone },
  task: { label: 'Задание', plural: 'Задания', icon: ClipboardList },
  poll: { label: 'Опрос', plural: 'Опросы', icon: ChartNoAxesColumn },
}
const dateKey = (date = new Date()) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
const localDate = (key) => new Date(key + 'T12:00:00')
const shortDate = (date) =>
  date
    .toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
      year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    })
    .replace('.', '')
    .replace(' г.', '')
const normalize = (str) => str.toLowerCase().replaceAll('ё', 'е')

function deadline(key) {
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (key === dateKey()) return 'Сегодня'
  if (key === dateKey(tomorrow)) return 'Завтра'
  return shortDate(localDate(key))
}

// Keep calendar days independent of the time zone used by a calendar app.
function exportDates(posts) {
  const escape = (value) => value.replace(/([\\;,])/g, '\\$1').replace(/\r\n?|\n/g, '\\n')
  const fold = (line) => {
    let bytes = 0,
      folded = ''
    const encoder = new TextEncoder()
    for (const char of line) {
      const size = encoder.encode(char).length
      if (bytes + size > 75) {
        folded += '\r\n '
        bytes = 1
      }
      bytes += size
      folded += char
    }
    return folded
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Multy//Group//RU']
  posts.forEach((p) => {
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + p.id + '@multy.local',
      'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + p.due.replaceAll('-', ''),
      'SUMMARY:' + escape(p.title),
      'DESCRIPTION:' + escape([p.subject, p.body, p.url].filter(Boolean).join('\n')),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    )
  })
  lines.push('END:VCALENDAR', '')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([lines.map(fold).join('\r\n')], { type: 'text/calendar;charset=utf-8' }),
  )
  link.download = 'multy-deadlines.ics'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

function Dialog({ title, children, close, busy }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = previous
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className="board-dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (!busy && e.target === ref.current) close()
      }}
    >
      <div className="board-inside">
        <div className="board-row">
          <h2>{title}</h2>
          <button type="button" className="board-icon" disabled={busy} onClick={close} aria-label="Закрыть">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

function Composer({ subjects, subject, submit, busy, error }) {
  const [kind, setKind] = useState('notice')
  const [due, setDue] = useState('')
  function publish(e) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    submit({
      ...data,
      kind,
      pinned: !!data.pinned,
      title: data.title.trim(),
      body: data.body.trim(),
      url: data.url.trim(),
    })
  }
  return (
    <form className="board-compose" onSubmit={publish}>
      <div className="board-switch">
        {Object.entries(kinds).map(([key, { icon: Icon, label }]) => (
          <button key={key} type="button" aria-pressed={kind === key} onClick={() => setKind(key)}>
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>
      <label>
        Заголовок
        <input
          name="title"
          autoFocus
          maxLength={160}
          required
          pattern=".*\S.*"
          placeholder={
            kind === 'poll' ? 'О чём опрос?' : kind === 'task' ? 'Что нужно сделать?' : 'Тема объявления'
          }
        />
      </label>
      <label>
        Описание
        <textarea name="body" maxLength={5000} rows={3} placeholder="Подробности для группы" />
      </label>
      <div className="board-pair">
        <label>
          Предмет
          <select name="subject" defaultValue={subject || ''}>
            <option value="">Без предмета</option>
            {subjects.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Срок
          <input
            type="date"
            name="due"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            min={dateKey()}
            max="9999-12-31"
          />
        </label>
      </div>
      <div className="board-quick">
        {['Сегодня', 'Завтра', 'Через неделю'].map((text, i) => (
          <button
            key={text}
            type="button"
            onClick={() => {
              const d = new Date()
              d.setDate(d.getDate() + [0, 1, 7][i])
              setDue(dateKey(d))
            }}
          >
            {text}
          </button>
        ))}
        {due && (
          <button type="button" onClick={() => setDue('')}>
            Убрать срок
          </button>
        )}
      </div>
      <label>
        {kind === 'poll' ? 'Ссылка на опрос' : 'Ссылка'}
        <input
          name="url"
          type="url"
          maxLength={2048}
          pattern="https?://.+"
          required={kind === 'poll'}
          placeholder="https://"
          title="Адрес со схемой https:// или http://"
        />
      </label>
      <label className="board-checkbox">
        <input type="checkbox" name="pinned" />
        Закрепить вверху доски
      </label>
      {error && (
        <div role="alert" className="board-error">
          {error}
        </div>
      )}
      <button className="board-primary" disabled={busy}>
        {busy ? 'Публикация…' : 'Опубликовать для группы'}
      </button>
    </form>
  )
}

export default function Board({ state, subjects, mutate, toast, action, clearAction }) {
  const { posts, done, user } = state
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [subject, setSubject] = useState('')
  const [activeOnly, setActiveOnly] = useState(false)
  const [modal, setModal] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [today, setToday] = useState(dateKey)
  const allSubjects = [
    ...new Set([...subjects, ...posts.map((p) => p.subject), subject, modal?.subject].filter(Boolean)),
  ]
  const selected = posts.find((p) => p.id === modal?.id)
  const complete = new Set(done)
  const dates = posts.filter((p) => p.due && !complete.has(p.id)).sort((a, b) => a.due.localeCompare(b.due))
  const needle = normalize(query.trim())
  const filtered = posts
    .filter(
      (p) =>
        (!kind || p.kind === kind) &&
        (!subject || p.subject === subject) &&
        (!activeOnly || !complete.has(p.id)) &&
        normalize([p.title, p.body, p.author, p.subject].join(' ')).includes(needle),
    )
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.createdAt.localeCompare(a.createdAt))
  function reset() {
    setSubject('')
    setQuery('')
    setKind('')
    setActiveOnly(false)
  }
  function show(next) {
    setError('')
    setModal(next)
  }
  useEffect(() => {
    const timer = setInterval(() => setToday(dateKey()), 60000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!action) return
    if (action.type === 'add' || action.type === 'open') show(action)
    if (action.type === 'subject') {
      reset()
      setSubject(action.subject || '')
    }
    clearAction()
  }, [action, clearAction])

  async function save(path, method, data, message) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await mutate(path, method, data)
      if (method === 'POST') reset()
      if (method !== 'PUT') show(null)
      if (message) toast(message)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  function card(p, full = false) {
    const { icon: Icon, label } = kinds[p.kind]
    const marked = complete.has(p.id)
    const late = !marked && p.due && p.due < today
    const text =
      p.kind === 'notice'
        ? marked
          ? 'Прочитано'
          : 'Отметить прочитанным'
        : marked
          ? 'Выполнено'
          : 'Отметить выполненным'
    return (
      <article key={p.id} className={'board-card board-' + p.kind + (full ? ' board-full' : '')}>
        <div className="board-meta">
          <span className="board-type">
            <Icon size={15} />
            {label}
          </span>
          {p.pinned && (
            <span className="board-pin" title="Закреплено">
              <Pin size={15} />
              Закреплено
            </span>
          )}
          {p.due && (
            <span className={late ? 'board-late' : ''}>
              <CalendarClock size={15} />
              {late ? 'Просрочено · ' : 'Срок · '}
              {deadline(p.due)}
            </span>
          )}
          {(user.admin || user.role==='leader' || user.id === p.authorId) && (
            <button
              className="board-icon board-trash"
              aria-label="Удалить публикацию"
              disabled={busy}
              onClick={() => show({ type: 'delete', id: p.id })}
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
        {p.subject && (
          <button
            className="board-subject"
            onClick={() => {
              reset()
              setSubject(p.subject)
              show(null)
            }}
          >
            {p.subject}
          </button>
        )}
        <h3>{p.title}</h3>
        {p.body && <p>{p.body}</p>}
        <div className="board-actions">
          {p.url && /^https?:\/\//i.test(p.url) && (
            <a className="board-link" href={p.url} target="_blank" rel="noopener noreferrer">
              {p.kind === 'poll' ? 'Пройти опрос' : 'Открыть ссылку'}
              <ArrowUpRight size={16} />
            </a>
          )}
          <button
            className="board-check"
            disabled={busy}
            aria-pressed={marked}
            title={marked ? 'Снять свою отметку' : 'Видно только вам'}
            onClick={() => save('/api/done/' + encodeURIComponent(p.id), 'PUT', { done: !marked })}
          >
            {marked ? <CircleCheck size={17} /> : <Circle size={17} />}
            {text}
          </button>
        </div>
        <div className="board-author">
          <span>{p.author}</span>
          <time dateTime={p.createdAt}>
            {shortDate(new Date(p.createdAt))} в{' '}
            {new Date(p.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
          </time>
        </div>
      </article>
    )
  }

  return (
    <div className="board-root">
      <div className="board-heading board-row">
        <h1>Доска объявлений</h1>
        <button className="board-primary" onClick={() => show({ type: 'add', subject })}>
          <Plus size={19} />
          Добавить
        </button>
      </div>
      <div className="board-grid">
        <section className="board-feed" aria-label="Публикации группы">
          <div className="board-filters">
            <label className="board-search">
              <Search size={17} />
              <input
                aria-label="Поиск по доске"
                type="search"
                placeholder="Поиск по доске"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <select
              aria-label="Фильтр по предмету"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            >
              <option value="">Все предметы</option>
              {allSubjects.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="board-tabs">
            {['', ...Object.keys(kinds)].map((key) => (
              <button key={key} aria-pressed={kind === key} onClick={() => setKind(key)}>
                {key ? kinds[key].plural : 'Все'}
              </button>
            ))}
            <button aria-pressed={activeOnly} onClick={() => setActiveOnly(!activeOnly)}>
              {activeOnly && <Check size={14} />}Без отметки
            </button>
          </div>
          {filtered.map((p) => card(p))}
          {!filtered.length && (
            <div className="board-empty">
              <Megaphone size={30} />
              <h3>{posts.length ? 'Публикаций не найдено' : 'На доске пока пусто'}</h3>
              {posts.length ? (
                <button className="board-link" onClick={reset}>
                  Сбросить фильтры
                </button>
              ) : (
                <p>Добавьте первое объявление, задание или опрос для группы.</p>
              )}
            </div>
          )}
        </section>
        <aside className={'board-dates' + (expanded ? ' board-expanded' : '')}>
          <h2>
            Мои сроки <span>{dates.length}</span>
          </h2>
          <button className="board-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            Мои сроки <span>{dates.length}</span>
            <ChevronDown size={18} />
          </button>
          <div className="board-agenda">
            {dates.length ? (
              <>
                <div className="board-list">
                  {dates.map((p) => (
                    <button
                      key={p.id}
                      className="board-item"
                      onClick={() => show({ type: 'open', id: p.id })}
                    >
                      <span className={p.due < today ? 'board-late' : ''}>
                        {p.due < today ? 'Просрочено · ' : ''}
                        {deadline(p.due)}
                      </span>
                      <strong>{p.title}</strong>
                    </button>
                  ))}
                </div>
                <button type="button" className="board-calendar" onClick={() => exportDates(dates)}>
                  <CalendarPlus size={17} />
                  Скачать календарь (.ics)
                </button>
              </>
            ) : (
              <p>Ближайших сроков нет.</p>
            )}
            <p>Ваши отметки видны только вам.</p>
          </div>
        </aside>
      </div>
      {modal && (
        <Dialog
          key={modal.type}
          title={
            modal.type === 'add'
              ? 'Новая публикация'
              : modal.type === 'delete'
                ? 'Удалить публикацию?'
                : 'Публикация'
          }
          close={() => show(null)}
          busy={busy}
        >
          {modal.type === 'add' ? (
            <Composer
              subject={modal.subject}
              subjects={allSubjects}
              busy={busy}
              error={error}
              submit={(data) => save('/api/posts', 'POST', data, 'Опубликовано на доске')}
            />
          ) : !selected ? (
            <p>Публикация уже удалена.</p>
          ) : modal.type === 'delete' ? (
            <>
              <p>«{selected.title}» исчезнет с доски у всей группы.</p>
              <div className="board-actions">
                <button className="board-calendar" disabled={busy} onClick={() => show(null)}>
                  Отмена
                </button>
                <button
                  className="board-primary board-danger"
                  disabled={busy}
                  onClick={() =>
                    save(
                      '/api/posts/' + encodeURIComponent(selected.id),
                      'DELETE',
                      undefined,
                      'Публикация удалена',
                    )
                  }
                >
                  Удалить
                </button>
              </div>
            </>
          ) : (
            card(selected, true)
          )}
          {error && modal.type !== 'add' && (
            <p role="alert" className="board-error">
              {error}
            </p>
          )}
        </Dialog>
      )}
    </div>
  )
}
