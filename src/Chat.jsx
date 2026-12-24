import React, { useEffect, useState, useRef } from 'react'
import { Send, Users, MessageCircle } from 'lucide-react'
export const roles = { student: 'Ученик', admin: 'Администратор', leader: 'Староста' }
export function Members({ state, mutate, go }) {
  return (
    <details className="people">
      <summary>Участники · {state.members.length}</summary>
      {state.members.map((m) => (
        <div className="row gap" key={m.id}>
          <button
            className="inline"
            disabled={m.id === state.user.id}
            onClick={() => go('chat', { peer: m.id })}
          >
            {m.name} {m.id !== state.user.id && <MessageCircle size={16} />}
          </button>
          {state.user.admin && m.role !== 'admin' ? (
            <select
              aria-label={'Роль — ' + m.name}
              value={m.role}
              onChange={(e) => mutate('/api/roles/' + m.id, 'PUT', { role: e.target.value }).catch(() => {})}
            >
              <option value="student">Ученик</option>
              <option value="leader">Староста</option>
            </select>
          ) : (
            <small>{roles[m.role]}</small>
          )}
        </div>
      ))}
    </details>
  )
}
export function Chat({ state, action, clearAction }) {
  const [peer, set] = useState(action?.peer || 'group')
  useEffect(() => {
    if (action?.peer) {
      set(action.peer)
      clearAction()
    }
  }, [action])
  return (
    <section>
      <div className="row head gap">
        <h1>Чат</h1>
      </div>
      <div className="conversations">
        <aside className="card">
          <button className={peer === 'group' ? 'chosen' : ''} onClick={() => set('group')}>
            <Users size={19} />
            Общий чат
          </button>
          <small>Личные сообщения</small>
          {state.members
            .filter((m) => m.id !== state.user.id)
            .map((m) => (
              <button key={m.id} className={peer === m.id ? 'chosen' : ''} onClick={() => set(m.id)}>
                <b>{m.name[0]}</b>
                {m.name}
              </button>
            ))}
        </aside>
        <Room key={peer} peer={peer} state={state} />
      </div>
    </section>
  )
}
function Room({ peer, state }) {
  const [items, update] = useState([]),
    [text, write] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [more, older] = useState(false),
    [loaded, ready] = useState(false)
  const box = useRef(),
    stick = useRef(true),
    first = useRef(Infinity)
  async function load(method = 'GET', before) {
    try {
      const r = await fetch('/api/chat/' + peer + (before ? '/' + before : ''), {
        method,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify({ text }) : undefined,
      })
      const d = await r.json()
      if (!r.ok) throw Error(d.error)
      if (method === 'POST') {
        write('')
        stick.current = true
      }
      if (d.messages.length && d.messages[0].id < first.current) {
        first.current = d.messages[0].id
        older(d.more)
      }
      update((prev) => {
        const seen = new Set(prev.map((m) => m.id))
        const fresh = d.messages.filter((m) => !seen.has(m.id))
        return fresh.length ? [...prev, ...fresh].sort((a, b) => a.id - b.id) : prev
      })
      ready(true)
      fail('')
    } catch (e) {
      fail(method === 'POST' ? 'Сообщение не отправлено. Повторите попытку.' : 'Не удалось загрузить чат.')
    }
  }
  useEffect(() => {
    load()
    const t = setInterval(() => {
      if (!document.hidden) load()
    }, 3500)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    if (stick.current) box.current.scrollTop = box.current.scrollHeight
  }, [items])
  return (
    <div className="card thread">
      <h2>{peer === 'group' ? 'Общий чат' : state.members.find((m) => m.id === peer)?.name}</h2>
      <div
        className="bubbles"
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
        }}
      >
        {more && (
          <button className="inline" onClick={() => load('GET', first.current)}>
            Показать предыдущие
          </button>
        )}
        {loaded && !items.length && <p>Здесь пока нет сообщений</p>}
        {items.map((m) => (
          <article key={m.id} className={m.sender === state.user.id ? 'mine' : ''}>
            <small>
              {m.sender === state.user.id ? 'Вы' : m.name} ·{' '}
              {new Date(m.created).toLocaleString('ru-RU', {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </small>
            <div>{m.content}</div>
          </article>
        ))}
      </div>
      {error && <small role="alert">{error}</small>}
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (!busy && text.trim()) {
            wait(true)
            await load('POST')
            wait(false)
          }
        }}
      >
        <textarea
          rows={2}
          placeholder="Сообщение"
          aria-label="Сообщение"
          maxLength={3000}
          value={text}
          disabled={busy}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.target.form.requestSubmit()
            }
          }}
        />
        <button className="primary" aria-label="Отправить" disabled={busy || !text.trim()}>
          <Send size={20} />
        </button>
      </form>
    </div>
  )
}
