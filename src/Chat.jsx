import React, { useEffect, useState, useRef } from 'react'
import { StickerMessage, StickerPicker, useStickerPlayer } from './Stickers.jsx'
import { Send, Users, MessageCircle } from 'lucide-react'
import { ProfileLink, roles, surface } from './Profile'
export function Members({ state, mutate, go, openProfile }) {
  return (
    <details className="people">
      <summary>Участники · {state.members.length}</summary>
      {state.members.map((m) => (
        <div className="row gap" key={m.id}>
          <ProfileLink member={m} openProfile={openProfile} size={33}>
            {m.name}
          </ProfileLink>
          {m.id !== state.user.id && (
            <button
              className="circle"
              aria-label={'Написать — ' + m.name}
              onClick={() => go('chat', { peer: m.id })}
            >
              <MessageCircle size={17} />
            </button>
          )}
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
export function Chat({ state, action, clearAction, openProfile }) {
  const [peer, set] = useState(action?.peer || 'group')
  useEffect(() => {
    if (action?.peer) {
      set(action.peer)
      clearAction()
    }
  }, [action])
  return (
    <section className="chat-page">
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
              <div key={m.id} className={'contact' + (peer === m.id ? ' chosen' : '')}>
                <ProfileLink member={m} openProfile={openProfile} size={34} />
                <button onClick={() => set(m.id)}>{m.name}</button>
              </div>
            ))}
        </aside>
        <Room openProfile={openProfile} key={peer} peer={peer} state={state} />
      </div>
    </section>
  )
}
function Room({ peer, state, openProfile }) {
  const members = new Map(state.members.map((m) => [m.id, m]))
  const recipient = members.get(peer)
  const [items, update] = useState([]),
    [text, write] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [more, older] = useState(false),
    [loaded, ready] = useState(false)
  const box = useRef(),
    stick = useRef(true),
    first = useRef(Infinity)
  const player = useStickerPlayer()
  async function sendSticker(sticker) {
    if (busy) return false
    wait(true)
    try {
      return await load('POST', undefined, sticker)
    } finally {
      wait(false)
    }
  }
  async function load(method = 'GET', before, sticker) {
    try {
      const r = await fetch('/api/chat/' + peer + (before ? '/' + before : ''), {
        method,
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify(sticker ? { sticker } : { text }) : undefined,
      })
      const d = await r.json()
      if (!r.ok) throw Error(d.error)
      if (method === 'POST') {
        if (!sticker) write('')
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
      return true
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
      <div className="thread-title">
        <h2>
          {recipient ? (
            <ProfileLink member={recipient} openProfile={openProfile}>
              {recipient.name}
            </ProfileLink>
          ) : (
            'Общий чат'
          )}
        </h2>
        {player.volume}
      </div>
      {player.overlay}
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
        {items.map((m) => {
          const mine = m.sender === state.user.id
          const author = members.get(m.sender)
          return (
            <div key={m.id} className={'message' + (mine ? ' own' : '')}>
              {author && <ProfileLink member={author} openProfile={openProfile} size={34} />}
              <article
                className={m.sticker ? 'sticker-post' : (mine ? 'mine' : '') + surface(author?.chatBg)}
              >
                <small>
                  {author ? (
                    <button onClick={() => openProfile(author.id)}>{mine ? 'Вы' : author.name}</button>
                  ) : (
                    m.name
                  )}{' '}
                  ·{' '}
                  {new Date(m.created).toLocaleString('ru-RU', {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </small>
                <div>{m.sticker ? <StickerMessage message={m} player={player} /> : m.content}</div>
              </article>
            </div>
          )
        })}
      </div>
      {error && <small role="alert">{error}</small>}
      {player.warning && !player.overlay && player.active?.key !== 'preview' && (
        <small role="status">{player.warning}</small>
      )}
      <div className="composer">
        <StickerPicker player={player} busy={busy} send={sendSticker} />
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
    </div>
  )
}
