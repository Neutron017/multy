import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import './main.css'
import {
  House,
  Trophy,
  CalendarDays,
  FolderOpen,
  Megaphone,
  ChartNoAxesColumn,
  Search,
  Bell,
  ChevronDown,
  GraduationCap,
  Plus,
  X,
  ExternalLink,
  CalendarClock,
  Pin,
  Code2,
  SquareFunction,
  Monitor,
  BookOpen,
  BarChart3,
  Languages,
  Wallet,
  Brain,
  Dumbbell,
  Cpu,
  Check,
  FileText,
  ChevronRight,
  Upload,
  ClipboardList,
  University,
  ArrowUpRight,
  LogOut,
} from 'lucide-react'
import { Chat, Members } from './Chat'
import { Avatar, EditProfile, ProfileCard, roles } from './Profile'
import { MessagesSquare } from 'lucide-react'
import Schedule from './Schedule'
import Scores from './Scores'
import { Ranking, SyncPanel } from './Ranking'
import Board from './Board'
import Library from './Library'
import {
  shouldRefreshOnOpen,
  savedAt,
  subjects as course,
  original,
  keyDay,
  shift,
  dateText,
  score,
  fmt,
} from './model.mjs'

const pages = [
  ['home', 'Главная', House],
  ['schedule', 'Расписание', CalendarDays],
  ['library', 'Материалы', FolderOpen],
  ['board', 'Объявления', Megaphone],
  ['scores', 'БРС', ChartNoAxesColumn],
  ['ranking', 'Рейтинг', Trophy],
]

const icons = [Code2, SquareFunction, Monitor, BookOpen, BarChart3, Languages, Wallet, Brain, Dumbbell, Cpu]
const colors = ['purple', 'blue', 'teal', 'orange', 'purple', 'teal', 'orange', 'pink', 'blue', 'teal']
function Icon({ subject, I, color }) {
  const j = course.indexOf(subject),
    C = I || icons[j] || BookOpen
  return (
    <span className={'tile ' + (color || colors[j] || 'blue')}>
      <C size={22} />
    </span>
  )
}
function Dialog({ title, close, children }) {
  const ref = useRef()
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      className="dialog"
      ref={ref}
      onCancel={close}
      onClick={(e) => e.target === ref.current && close()}
    >
      <div>
        <div className="row gap">
          <h2>{title}</h2>
          <button className="circle" aria-label="Закрыть" onClick={close}>
            <X size={21} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function Section({ name, link, on }) {
  return (
    <div className="row section">
      <h2>{name}</h2>
      <button className="inline" onClick={on}>
        {link}
        <ChevronRight size={16} />
      </button>
    </div>
  )
}
function App() {
  const [state, set] = useState(null),
    [err, error] = useState(''),
    [page, setPage] = useState(location.hash.slice(1) || 'home'),
    [action, act] = useState(null),
    [modal, show] = useState(null),
    [msg, say] = useState(''),
    [now, tick] = useState(new Date())
  const writes = useRef(0),
    timer = useRef(),
    generation = useRef(0)
  const toast = (t) => {
    say(t)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => say(''), 3400)
  }
  async function mutate(url = '/api/state', method = 'GET', body) {
    if (method !== 'GET') writes.current++
    const n = ++generation.current,
      file = body instanceof FormData
    try {
      const r = await fetch(url, {
        method,
        headers: file ? {} : { 'Content-Type': 'application/json' },
        body: file ? body : JSON.stringify(body),
        cache: 'no-store',
      })
      const result = await r.json()
      if (!r.ok || result.error) throw Error(result.error || 'Ошибка сервера')
      if (n === generation.current) {
        set(result)
        error('')
      }
      return result
    } catch (e) {
      const t =
        e instanceof TypeError || e instanceof SyntaxError
          ? 'Нет связи с сервером. Повторите попытку.'
          : e.message
      toast(t)
      error(t)
      throw e
    } finally {
      if (method !== 'GET') writes.current--
    }
  }
  // The slow ISU request is independent of page navigation and normal UI writes.
  // Never apply its full response over newer user edits or another account.
  const background = useRef(null)
  async function checkOnOpen(snapshot) {
    if (!shouldRefreshOnOpen(snapshot) || background.current || writes.current) return
    const uid = snapshot.user.id
    background.current = uid
    const version = generation.current
    set((current) =>
      current?.user?.id === uid ? { ...current, sync: { ...current.sync, busy: true } } : current,
    )
    try {
      const response = await fetch('/api/isu/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        cache: 'no-store',
      })
      const result = await response.json()
      if (version === generation.current && response.ok && result.user?.id === uid) set(result)
      else if (!writes.current) await mutate().catch(() => {})
    } catch {
      if (version === generation.current)
        set((current) =>
          current?.user?.id === uid
            ? {
                ...current,
                sync: { ...current.sync, busy: false, error: 'Нет связи. Показаны сохранённые баллы.' },
              }
            : current,
        )
    } finally {
      background.current = null
    }
  }
  useEffect(() => {
    if (!state?.user) return
    const refresh = (event) => {
      if (
        document.hidden ||
        writes.current ||
        background.current === state.user.id ||
        (!state.sync?.busy && document.querySelector('dialog[open]'))
      )
        return
      mutate()
        .then((snapshot) => {
          if (event?.type === 'visibilitychange') return checkOnOpen(snapshot)
        })
        .catch(() => {})
    }
    const interval = setInterval(refresh, state.sync?.busy ? 2500 : 60000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [state?.user?.id, state?.sync?.busy])
  useEffect(() => {
    const refresh = () =>
        mutate()
          .then(checkOnOpen)
          .catch(() => {}),
      hash = () => {
        setPage(location.hash.slice(1) || 'home')
        show(null)
        window.scrollTo(0, 0)
      },
      key = (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault()
          if (!document.querySelector('dialog[open]')) show('search')
        }
      }
    refresh()
    const t = setInterval(() => {
      tick(new Date())
    }, 60000)
    addEventListener('keydown', key)
    addEventListener('hashchange', hash)
    return () => {
      clearInterval(t)
      removeEventListener('keydown', key)
      removeEventListener('hashchange', hash)
    }
  }, [])
  const go = (p, a = null) => {
    show(null)
    act(a)
    setPage(p)
    location.hash = p
    window.scrollTo(0, 0)
  }
  if (!state)
    return (
      <div className="center">
        {err || 'Загружаем Мульты…'}
        {err && (
          <button className="primary" onClick={() => location.reload()}>
            Повторить
          </button>
        )}
      </div>
    )
  if (!state.user && state.auth === 'isu')
    return <IsuLogin mutate={mutate} go={go} passkeys={state.passkeys} deviceSalt={state.deviceSalt} />
  if (!state.user)
    return (
      <div className="center">
        <form
          className="card fields"
          onSubmit={async (e) => {
            e.preventDefault()
            try {
              await mutate('/api/login', 'POST', Object.fromEntries(new FormData(e.target)))
              go('home')
            } catch {}
          }}
        >
          <Brand />
          <h2>Вход в группу</h2>
          <p>При первом входе придумайте личный пароль для «Мультов». Не используйте пароль от ИСУ.</p>
          <label>
            Имя и фамилия
            <input required name="name" minLength="2" maxLength="64" />
          </label>
          <label>
            Код приглашения
            <input type="password" required name="code" />
          </label>
          <label>
            Личный пароль
            <input type="password" required name="pin" minLength="6" />
          </label>
          {err && <p role="alert">{err}</p>}
          <button className="primary">Войти или зарегистрироваться</button>
        </form>
      </div>
    )
  const subjects = state.schedule?.subjects || course,
    lessons =
      state.schedule?.lessons || original.map((l, i) => ({ ...l, week: state.isuWeeks?.[i] ?? l.week })),
    close = () => show(null)
  const pending = state.posts
    .filter((p) => !state.done.includes(p.id) && (p.kind !== 'notice' || p.due))
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
  const self = state.members?.find((m) => m.id === state.user.id) || state.user
  const selected = modal?.memberId && state.members?.find((m) => m.id === modal.memberId)
  const openProfile = (id) => show(id === state.user.id ? 'profile' : { memberId: id })
  const props = {
    openProfile,
    components: { Icon, Section, Dialog, Meter },
    state,
    subjects,
    lessons,
    mutate,
    toast,
    action,
    clearAction: () => act(null),
    go,
    show,
    close,
    now,
    pending,
  }
  return (
    <>
      <header className="top">
        <div className="wrap row">
          <Brand />
          <nav>
            {(state.members ? [...pages, ['chat', 'Чат', MessagesSquare]] : pages).map(([key, title, I]) => (
              <button
                aria-label={title}
                key={key}
                className={page === key ? 'current' : ''}
                onClick={() => go(key)}
              >
                <I size={19} />
                <span>{title}</span>
              </button>
            ))}
          </nav>
          <div className="tools">
            <button className="circle" title="Поиск (Ctrl + K)" onClick={() => show('search')}>
              <Search />
            </button>
            <button className="circle" aria-label="Ближайшие сроки" onClick={() => show('deadlines')}>
              <Bell />
              {!!pending.length && <i />}
            </button>
            <button className="account" aria-label="Профиль" onClick={() => show('profile')}>
              <Avatar member={self} />
              <ChevronDown size={16} />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {page === 'chat' && state.members ? (
          <Chat {...props} />
        ) : page === 'library' ? (
          <Library {...props} />
        ) : page === 'board' ? (
          <Board {...props} />
        ) : page === 'scores' ? (
          <Scores {...props} />
        ) : page === 'ranking' ? (
          <Ranking {...props} />
        ) : page === 'schedule' ? (
          <Schedule {...props} />
        ) : (
          <Home {...props} />
        )}
      </main>
      <footer className="wrap row foot">
        <span>Мульты · ИСТ-25ПИШ {state.demo ? '· Демо' : ''}</span>
      </footer>
      {selected && (
        <Dialog title="Профиль" close={close}>
          <ProfileCard member={selected} {...props} />
        </Dialog>
      )}
      {modal === 'editProfile' && state.members && (
        <Dialog title="Оформление" close={() => show('profile')}>
          <EditProfile member={self} mutate={mutate} close={() => show('profile')} />
        </Dialog>
      )}
      {modal === 'profile' && (
        <Dialog title={state.members ? 'Мой профиль' : state.user.name} close={close}>
          {state.members ? (
            <>
              <ProfileCard member={self} own {...props} />
              <Members {...props} />
            </>
          ) : (
            <p>ИСТ-25ПИШ · {roles[state.user.role] || 'Ученик'}</p>
          )}
          {state.hosted && <Group {...props} />}
          <SyncPanel {...props}>
            {state.rememberUntil || supportsKeys(state) ? (
              <>
                {state.auth === 'isu' && state.rememberUntil && (
                  <div className="remember-panel">
                    <small>Быстрый вход до {new Date(state.rememberUntil).toLocaleDateString('ru-RU')}</small>
                    <button
                      type="button"
                      className="inline"
                      onClick={async () => {
                        if (!confirm('Отключить быстрый вход по паролю и завершить другие сеансы?')) return
                        try {
                          await mutate('/api/forget', 'POST', {})
                          toast('Быстрый вход отключён')
                        } catch {}
                      }}
                    >
                      Забыть браузер
                    </button>
                  </div>
                )}
                <FastLogin {...props} />
              </>
            ) : null}
          </SyncPanel>
          {!state.demo && !state.hosted && (
            <button
              className="secondary profile-exit"
              onClick={async () => {
                await mutate('/api/logout', 'POST', {})
                go('home')
              }}
            >
              <LogOut size={18} />
              Выйти
            </button>
          )}
        </Dialog>
      )}
      {modal === 'search' && <Find {...props} />}
      {modal === 'add' && (
        <Dialog title="Добавить" close={close}>
          <button className="entry" onClick={() => go('library', { type: 'add' })}>
            <Icon I={Upload} color="blue" />
            Загрузить материал
          </button>
          <button className="entry" onClick={() => go('board', { type: 'add' })}>
            <Icon I={Megaphone} color="orange" />
            Объявление, задание или опрос
          </button>
        </Dialog>
      )}
      {modal === 'deadlines' && (
        <Dialog title="Ближайшие сроки" close={close}>
          {pending.map((p) => (
            <button key={p.id} className="entry" onClick={() => go('board', { type: 'open', id: p.id })}>
              <Icon I={CalendarClock} color="orange" />
              <span>
                {p.title}
                <small>{due(p, now)}</small>
              </span>
            </button>
          ))}
          {!pending.length && <p>Все дела выполнены</p>}
        </Dialog>
      )}
      {msg && (
        <div role="status" className="toast">
          {msg}
        </div>
      )}
    </>
  )
}
function Brand() {
  return (
    <a className="brand" href="#home">
      <img src="/mark.svg" width="38" alt="" />
      Мульты
    </a>
  )
}
function Find({ state, subjects, go, close }) {
  const [q, set] = useState('')
  const results = [
    ...subjects.map((title) => ({
      title,
      caption: 'Материалы предмета',
      run: () => go('library', { type: 'subject', subject: title }),
    })),
    ...['posts', 'materials'].flatMap((k) =>
      state[k].map((p) => ({
        ...p,
        caption: (k === 'posts' ? 'Объявление' : 'Материал') + (p.subject ? ' · ' + p.subject : ''),
        run: () => go(k === 'posts' ? 'board' : 'library', { type: 'open', id: p.id }),
      })),
    ),
  ]
  const list = results.filter((p) =>
    [p.title, p.caption, p.filename, p.description, p.body]
      .join(' ')
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  )
  return (
    <Dialog title="Поиск" close={close}>
      <input
        className="wide"
        autoFocus
        placeholder="Предмет, файл или объявление"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      {list.map((p, i) => (
        <button className="entry" key={i} onClick={p.run}>
          <span>
            {p.title}
            <small>{p.caption}</small>
          </span>
        </button>
      ))}
      {!list.length && <p>Ничего не найдено</p>}
    </Dialog>
  )
}
function due(p, now) {
  return !p.due
    ? 'Без срока'
    : p.due === keyDay(now)
      ? 'Сегодня'
      : p.due === keyDay(shift(now, 1))
        ? 'Завтра'
        : (p.due < keyDay(now) ? 'Просрочено · ' : 'до ') + dateText(new Date(p.due + 'T12:00'))
}
function Home(props) {
  const { now, pending, go, state, show, lessons, subjects } = props

  const posts = [...state.posts]
    .sort(
      (a, b) =>
        Number(state.done.includes(a.id)) - Number(state.done.includes(b.id)) ||
        Number(!!b.pinned) - Number(!!a.pinned),
    )
    .slice(0, 3)
  return (
    <>
      <section className="hero">
        <div className="eyebrow">
          <GraduationCap size={20} /> ИСТ-25ПИШ <b>·</b> ГГНТУ{' '}
          {state.demo && (
            <button className="demo" onClick={() => show('profile')}>
              Демо
            </button>
          )}
        </div>
        <h1>{dateText(now, true)}</h1>
        <div className="quick">
          <button className="primary" onClick={() => show('add')}>
            <Plus size={19} />
            Добавить
          </button>
        </div>
      </section>
      <div className="grid">
        <Schedule {...props} home />
        <div className="card notices">
          <Section name="Объявления" link="Все" on={() => go('board')} />
          {posts.map((p) => {
            const poll = p.kind === 'poll',
              task = p.kind === 'task',
              done = state.done.includes(p.id)
            return (
              <button className="post" key={p.id} onClick={() => go('board', { type: 'open', id: p.id })}>
                <span className={'badge ' + (done ? 'teal' : poll ? 'purple' : task ? 'orange' : 'blue')}>
                  {done ? (
                    <Check size={14} />
                  ) : poll ? (
                    <ClipboardList size={14} />
                  ) : task ? (
                    <CalendarClock size={14} />
                  ) : (
                    <Megaphone size={14} />
                  )}
                  {done ? 'Готово' : poll ? 'Опрос' : task ? 'Задание' : 'Новость'}
                </span>
                <span className="meta">
                  {p.pinned && <Pin size={14} />}{' '}
                  {p.due
                    ? due(p, now)
                    : keyDay(new Date(p.createdAt)) === keyDay(now)
                      ? 'Сегодня'
                      : dateText(new Date(p.createdAt))}
                </span>
                <strong>{p.title}</strong>
              </button>
            )
          })}
          {!posts.length && (
            <button className="empty" onClick={() => go('board', { type: 'add' })}>
              Добавить первое объявление
            </button>
          )}
        </div>
        <div className="card">
          <Section name="Новые материалы" link="Все файлы" on={() => go('library')} />
          {state.materials.slice(0, 3).map((m) => (
            <button className="entry" key={m.id} onClick={() => go('library', { type: 'open', id: m.id })}>
              <Icon I={FileText} color={m.type === 'work' ? 'purple' : 'pink'} />
              <span>
                {m.title}
                <small>
                  {m.subject} ·{' '}
                  {{
                    lecture: 'Лекция',
                    work: 'Самостоятельная',
                    attestation: 'К аттестации',
                    exam: 'К экзамену / зачёту',
                  }[m.type] || 'Другое'}{' '}
                </small>
              </span>
              <ChevronRight size={18} />
            </button>
          ))}
          {!state.materials.length && (
            <button className="empty" onClick={() => go('library', { type: 'add' })}>
              Загрузить первый файл
            </button>
          )}
        </div>
        <div className="card">
          <Section name="Мои баллы" link="Подробнее" on={() => go('scores')} />
          {subjects
            .filter((s) => state.scores[s])
            .slice(0, 3)
            .map((s, i) => (
              <button key={s} className="mini" onClick={() => go('scores', { subject: s })}>
                <span>{s}</span>
                <b>{fmt(score(state.scores[s]))}</b>
                <Meter s={state.scores[s]} i={i} />
              </button>
            ))}
          {state.sync?.last && <small className="snapshot-time">Обновлено {savedAt(state.sync.last)}</small>}
          {state.sync?.busy && (
            <p className="loading-mark" role="status">
              Обновляем баллы
            </p>
          )}
          {!state.sync?.busy && state.sync?.error && (
            <button className="inline" onClick={() => show('profile')}>
              {state.sync.error}
            </button>
          )}
          {!state.sync?.busy && !Object.keys(state.scores).length && (
            <button className="empty" onClick={() => go('scores')}>
              Рассчитать баллы по предметам
            </button>
          )}
          {Object.values(state.scores).some((s) => s.example) && <small>Показаны примеры расчёта</small>}
        </div>
      </div>
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)

function Meter({ s, i }) {
  return (
    <span className="meter">
      <i
        style={{ width: Math.min(100, score(s)) + '%', background: ['#486af4', '#9a72f5', '#28b792'][i % 3] }}
      />
    </span>
  )
}
function Group({ state, mutate, go, toast }) {
  const [mode, choose] = useState(''),
    [err, fail] = useState(''),
    [busy, wait] = useState(false)
  const send = async (e) => {
    e.preventDefault()
    wait(true)
    try {
      const body = Object.fromEntries(new FormData(e.target))
      if (mode === 'join' && !body.code.trim()) throw Error('Введите код группы')
      const result = await mutate(mode === 'leave' ? '/api/leave' : '/api/group', 'POST', {
        code: '',
        ...body,
      })
      choose('')
      fail('')
      if (!result.groupCode) go('home')
    } catch (e) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <div className="group">
      {!state.demo && state.groupCode && (
        <>
          <label>
            Код для одногруппников
            <input className="wide" readOnly value={state.groupCode} onFocus={(e) => e.target.select()} />
          </label>
          <p>
            Доступ к сайту настраивается отдельно. Сохраните код, чтобы вернуться в эту группу после выхода.
          </p>
        </>
      )}
      {!mode ? (
        state.demo ? (
          <div className="quick">
            <button className="primary" onClick={() => choose('create')}>
              Создать группу
            </button>
            <button onClick={() => choose('join')}>Ввести код</button>
          </div>
        ) : (
          <button className="secondary" onClick={() => choose('leave')}>
            Выйти из группы
          </button>
        )
      ) : (
        <form className="fields" onSubmit={send}>
          {mode === 'leave' ? (
            <p>Вернуться в демо? Для повторного входа потребуется код группы.</p>
          ) : (
            <>
              <label>
                Имя для публикаций
                <input required name="name" minLength="2" maxLength="64" />
              </label>
              {mode === 'join' ? (
                <label>
                  Код от старосты
                  <input name="code" required />
                </label>
              ) : (
                <p>Вы станете старостой новой группы. Демо-данные останутся отдельно.</p>
              )}
            </>
          )}
          {err && <p role="alert">{err}</p>}
          <div className="quick">
            <button className="primary" disabled={busy}>
              {mode === 'leave' ? 'Выйти' : mode === 'create' ? 'Создать' : 'Вступить'}
            </button>
            <button
              type="button"
              onClick={() => {
                fail('')
                choose('')
              }}
            >
              Отмена
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

function LoginProgress() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(id)
  }, [])
  return (
    <span className="loading-mark">
      {seconds < 10 ? 'Проверяем вход…' : 'Ждём ответ ИСУ · ' + seconds + ' с'}
    </span>
  )
}
async function passkeyAction(register, mutate) {
  const { startRegistration, startAuthentication } = await import('@simplewebauthn/browser')
  const response = await fetch('/api/passkey/' + (register ? 'register' : 'options'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
  const optionsJSON = await response.json()
  if (!response.ok) throw Error(optionsJSON.error)
  const result = await (register ? startRegistration : startAuthentication)({ optionsJSON })
  return mutate('/api/passkey/' + (register ? 'add' : 'verify'), 'POST', result)
}
function keyError(e) {
  if (e.name === 'NotAllowedError') return 'Подтверждение отменено или ключ не найден.'
  if (e.name === 'InvalidStateError') return 'На этом устройстве ключ уже добавлен.'
  return e.name === 'Error' ? e.message : 'Не удалось подтвердить ключ. Войдите через ИСУ.'
}
function supportsKeys(state) {
  return state.passkeyCount != null && location.hostname !== '127.0.0.1' && !!window.PublicKeyCredential
}
function FastLogin({ state, mutate }) {
  const [pending, setPending] = useState(false),
    [note, setNote] = useState('')
  if (!supportsKeys(state)) return null
  async function manage(remove) {
    if (remove && !confirm('Удалить все ключи и завершить другие сеансы «Мультов»?')) return
    setPending(true)
    setNote('')
    try {
      if (remove) await mutate('/api/passkey/remove', 'POST', {})
      else await passkeyAction(true, mutate)
      setNote(remove ? 'Ключи удалены' : 'Готово. Теперь можно входить по ключу.')
    } catch (e) {
      setNote(keyError(e))
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="fast-login">
      <h3>Ключи доступа · {state.passkeyCount}</h3>
      <button className="secondary" disabled={pending} onClick={() => manage(false)}>
        Добавить ключ
      </button>
      {!!state.passkeyCount && (
        <button className="inline" disabled={pending} onClick={() => manage(true)}>
          Удалить все ключи
        </button>
      )}
      {note && <p role="status">{note}</p>}
    </div>
  )
}
async function unlockProof(login, password, salt) {
  const encoder = new TextEncoder()
  const source = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode('multy-v1:' + salt + ':' + login),
      iterations: 600000,
      hash: 'SHA-256',
    },
    source,
    256,
  )
  return Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
function IsuLogin({ mutate, go, passkeys, deviceSalt }) {
  const [online, setOnline] = useState(false)
  const quick = !!deviceSalt && !online && !!window.crypto?.subtle
  const [busy, wait] = useState(false),
    [error, fail] = useState('')
  const secure = window.isSecureContext
  const [keyBusy, setKeyBusy] = useState(false)
  return (
    <div className="center">
      <form
        className="card fields"
        method="post"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || keyBusy || !secure) return
          const data = new FormData(e.target)
          e.target.elements.password.value = ''
          wait(true)
          fail('')
          try {
            const login = data.get('login').trim()
            const password = data.get('password')
            if (quick) {
              const proof = await unlockProof(login, password, deviceSalt)
              await mutate('/api/unlock', 'POST', { login, proof })
            } else {
              await mutate('/api/login', 'POST', {
                login,
                password,
                consent: data.has('consent'),
                remember: data.has('remember'),
              })
            }
            go('home')
          } catch (err) {
            fail(err.message)
          } finally {
            wait(false)
          }
        }}
      >
        <Brand />
        <h2>Вход в ИСТ-25ПИШ</h2>
        <label>
          Номер студента{' '}
          <input
            required
            name="login"
            autoComplete="off"
            inputMode="numeric"
            pattern="[0-9]{5,16}"
            placeholder="Номер студента"
          />
        </label>
        <label>
          Пароль <input required name="password" type="password" autoComplete="off" maxLength="256" />
        </label>
        {!quick && (
          <>
            <label className="remember-option">
              <input type="checkbox" required name="consent" />
              Разрешаю хранить зашифрованный сеанс.
            </label>
            {window.crypto?.subtle && (
              <label className="remember-option">
                <input type="checkbox" name="remember" defaultChecked />
                Запомнить этот браузер на 14 дней
              </label>
            )}
          </>
        )}
        {(!secure || error) && <p role="alert">{error || 'Откройте сайт через HTTPS.'}</p>}
        <button disabled={busy || keyBusy || !secure} className="primary">
          {busy ? quick ? 'Открываем…' : <LoginProgress /> : 'Войти'}
        </button>
        {deviceSalt && (
          <button
            type="button"
            className="inline login-switch"
            disabled={busy || keyBusy}
            onClick={() => {
              fail('')
              setOnline(!online)
            }}
          >
            {quick ? 'Войти через ИСУ' : 'Вернуться к быстрому входу'}
          </button>
        )}
        {passkeys && location.hostname !== '127.0.0.1' && window.PublicKeyCredential && (
          <button
            type="button"
            className="inline login-switch"
            disabled={busy || keyBusy}
            onClick={async () => {
              setKeyBusy(true)
              fail('')
              try {
                await passkeyAction(false, mutate)
                go('home')
              } catch (e) {
                fail(keyError(e))
              } finally {
                setKeyBusy(false)
              }
            }}
          >
            {keyBusy ? 'Подтвердите вход…' : 'Войти по ключу'}
          </button>
        )}
      </form>
    </div>
  )
}
