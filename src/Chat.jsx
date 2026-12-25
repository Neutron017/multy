import React, { useEffect, useLayoutEffect, useState, useRef } from 'react'
import { StickerMessage, StickerPicker, useStickerPlayer } from './Stickers.jsx'
import {
  AttachmentPreview,
  FileButton,
  Media,
  MessageActions,
  Pins,
  Quoted,
  ReactionBar,
  Recorder,
  preview,
} from './ChatMedia'
import { mediaNames } from './chat-options.mjs'
import { Forward, Pin, Mic, MoreHorizontal, X, Send, Users, MessageCircle } from 'lucide-react'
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
export function Chat({ state, action, clearAction, openProfile, toast }) {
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
        <Room toast={toast} openProfile={openProfile} key={peer} peer={peer} state={state} />
      </div>
    </section>
  )
}
function Room({ peer, state, openProfile, toast }) {
  const members = new Map(state.members.map((m) => [m.id, m]))
  const recipient = members.get(peer)
  const [items, update] = useState([]),
    [text, write] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [more, older] = useState(false),
    [loaded, ready] = useState(false)
  const [reply, replyTo] = useState(null),
    [menu, actions] = useState(null),
    [file, attach] = useState(null),
    [recording, record] = useState(false),
    [counts, setCounts] = useState({})
  const [pins, setPins] = useState([]),
    [canPin, allowPin] = useState(false)
  const pinned = new Set(pins.map((m) => m.id))
  const revision = useRef(null)
  const box = useRef(),
    stick = useRef(true),
    first = useRef(Infinity),
    input = useRef(),
    touch = useRef(),
    generation = useRef(0),
    lastCounts = useRef(0),
    jumping = useRef(false),
    anchor = useRef()
  const player = useStickerPlayer()
  const room = '/api/chat/' + peer
  function bottom() {
    if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight
  }
  async function load({ before, sticker, change, send = false, operation } = {}) {
    const sequence = ++generation.current
    const headers = {}
    if (revision.current !== null) headers['X-Chat-Revision'] = String(revision.current)
    if (Number.isFinite(first.current)) headers['X-Chat-First'] = String(first.current)
    let body = operation?.body
    if (change) body = { emoji: change.emoji }
    if (send) {
      if (file && !sticker) {
        body = new FormData()
        body.set('file', file)
        body.set('text', text)
        if (reply) body.set('replyTo', String(reply.id))
      } else body = { ...(sticker ? { sticker } : { text }), replyTo: reply?.id }
    }
    if (body && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(body)
    }
    try {
      const path = operation ? operation.path : change ? '/reaction/' + change.id : before ? '/' + before : ''
      const r = await fetch(room + path, {
        method: operation?.method || (change ? 'PUT' : send ? 'POST' : 'GET'),
        cache: 'no-store',
        headers,
        body,
      })
      const d = await r.json()
      if (!r.ok) {
        if (operation) throw Error(d.error || 'Действие не выполнено')
        fail(d.error || 'Ошибка чата')
        return false
      }
      if (send) {
        if (!sticker) {
          write('')
          attach(null)
        }
        replyTo(null)
        stick.current = true
      }
      if (revision.current !== null && d.revision < revision.current) return true
      revision.current = d.revision
      if (sequence >= lastCounts.current) {
        setPins(d.pins)
        allowPin(d.canPin)
      }
      const changes = new Map(d.changes.map((c) => [c.mid, c]))
      if (changes.size) {
        actions((current) => (current && changes.get(current.id)?.content === null ? null : current))
        replyTo((current) => {
          const change = current && changes.get(current.id)
          if (!change) return current
          return change.content === null ? null : { ...current, content: change.content }
        })
      }
      if (d.messages.length && d.messages[0].id < first.current) {
        first.current = d.messages[0].id
        older(d.more)
      }
      if (before && box.current) anchor.current = box.current.scrollHeight - box.current.scrollTop
      update((prev) => {
        // Changes can refer to an older page or to a parent outside the loaded range.
        const byId = new Map(prev.map((m) => [m.id, m]))
        for (const m of d.messages) byId.set(m.id, m)
        if (changes.size)
          for (const m of byId.values()) {
            const change = changes.get(m.id)
            const parent = changes.get(m.parentId)
            if (change?.content === null) {
              byId.delete(m.id)
              continue
            }
            if (change || parent)
              byId.set(m.id, {
                ...m,
                ...(change ? { content: change.content, edited: change.edited } : {}),
                ...(parent?.content === null
                  ? {
                      parentDeleted: 1,
                      parentId: null,
                      parentText: null,
                      parentName: null,
                      parentMedia: null,
                    }
                  : parent
                    ? { parentText: parent.content.slice(0, 120) }
                    : {}),
              })
          }
        return [...byId.values()].sort((a, b) => a.id - b.id)
      })
      if (before || sequence >= lastCounts.current) {
        if (!before) lastCounts.current = sequence
        setCounts((prev) => {
          const next = { ...prev }
          for (const id of Object.keys(next)) if (+id >= d.since && +id < d.before) delete next[id]
          for (const row of d.counts) (next[row.mid] ??= []).push(row)
          return next
        })
      }
      ready(true)
      fail((prev) => (send || change || prev === 'Не удалось загрузить чат' ? '' : prev))
      return true
    } catch (e) {
      if (operation) throw Error(e instanceof TypeError ? 'Нет связи с сервером' : e.message)
      fail(
        change
          ? 'Не удалось сохранить реакцию'
          : send
            ? 'Не удалось отправить сообщение'
            : 'Не удалось загрузить чат',
      )
      return false
    }
  }
  async function perform(action, message, data) {
    await load({
      operation: {
        path: '/' + action + '/' + message.id,
        method: action === 'delete' ? 'DELETE' : action === 'forward' ? 'POST' : 'PUT',
        body: action === 'delete' ? undefined : { ...data, version: message.edited },
      },
    })
    if (action === 'forward') toast('Сообщение переслано')
    if (action === 'delete' && player.active?.key === message.id) player.stop()
  }
  async function submit(sticker) {
    if (busy || recording || (!sticker && !text.trim() && !file)) return false
    wait(true)
    try {
      return await load({ send: true, sticker })
    } finally {
      wait(false)
    }
  }
  function react(m, emoji) {
    const mine = counts[m.id]?.find((r) => r.mine)
    return load({ change: { id: m.id, emoji: mine?.emoji === emoji ? null : emoji } })
  }
  function choose(f) {
    attach(f)
    record(false)
    fail('')
    stick.current = true
  }
  function answer(m) {
    replyTo(m)
    requestAnimationFrame(() => input.current?.focus())
  }
  async function jump(id) {
    if (jumping.current) return
    jumping.current = true
    try {
      while (id < first.current && box.current) {
        const prior = first.current
        if (!(await load({ before: prior })) || first.current >= prior) break
      }
      requestAnimationFrame(() => {
        const el = box.current?.querySelector('[data-mid="' + id + '"]')
        if (!el) return
        el.scrollIntoView({ block: 'center', behavior: 'smooth' })
        el.animate([{ backgroundColor: '#cad3ff' }, { backgroundColor: 'transparent' }], { duration: 1600 })
      })
    } finally {
      jumping.current = false
    }
  }
  useEffect(() => {
    load()
    const t = setInterval(() => {
      if (!document.hidden) load()
    }, 3500)
    return () => clearInterval(t)
  }, [])
  useLayoutEffect(() => {
    if (anchor.current != null) {
      box.current.scrollTop = box.current.scrollHeight - anchor.current
      anchor.current = null
    } else bottom()
  }, [items, file, reply, recording, counts])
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
      <Pins
        pins={pins}
        jump={jump}
        canPin={canPin}
        unpin={(m) => perform('pin', m, { pinned: false }).catch((e) => fail(e.message))}
      />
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
          <button className="inline" onClick={() => load({ before: first.current })}>
            Показать предыдущие
          </button>
        )}
        {loaded && !items.length && <p>Здесь пока нет сообщений</p>}
        {items.map((m) => {
          const mine = m.sender === state.user.id
          const author = members.get(m.sender)
          return (
            <div
              key={m.id}
              data-mid={m.id}
              className={'message' + (mine ? ' own' : '')}
              onTouchStart={(e) => {
                touch.current =
                  e.touches.length === 1 && !e.target.closest('video,input,.voice-player')
                    ? e.touches[0]
                    : null
              }}
              onTouchEnd={(e) => {
                const start = touch.current,
                  end = e.changedTouches[0]
                touch.current = null
                if (
                  start &&
                  start.clientX - end.clientX > 55 &&
                  Math.abs(start.clientY - end.clientY) < 35 &&
                  !busy
                )
                  answer(m)
              }}
            >
              {author && <ProfileLink member={author} openProfile={openProfile} size={34} />}
              <article
                onContextMenu={(e) => {
                  if (!busy && !e.target.closest('video,input,.voice-player')) {
                    e.preventDefault()
                    actions(m)
                  }
                }}
                className={m.sticker ? 'sticker-post' : (mine ? 'mine' : '') + surface(author?.chatBg)}
              >
                <div className="msg-top">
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
                    {m.edited ? ' · изм.' : ''}
                    {pinned.has(m.id) && <Pin size={12} aria-label="Закреплено" />}
                  </small>
                  <button
                    className="msg-more"
                    aria-label="Действия с сообщением"
                    disabled={busy}
                    onClick={() => actions(m)}
                  >
                    <MoreHorizontal size={17} />
                  </button>
                </div>
                {m.forwardedFrom && (
                  <div className="forward-label">
                    <Forward size={14} />
                    Переслано от {m.forwardedFrom}
                  </div>
                )}
                {!!m.parentDeleted && <div className="gone-parent">Сообщение удалено</div>}
                {m.parentId && (
                  <Quoted
                    name={m.parentName}
                    text={
                      (mediaNames[m.parentMedia] || '') +
                      (m.parentMedia && m.parentText ? ' · ' : '') +
                      (m.parentText || '')
                    }
                    onClick={() => jump(m.parentId)}
                  />
                )}
                {m.media && <Media kind={m.media} src={room + '/media/' + m.id} onReady={bottom} />}
                {m.sticker ? (
                  <StickerMessage message={m} player={player} />
                ) : (
                  m.content && (
                    <div
                      className="message-text"

                      onDoubleClick={() => react(m, '❤️')}
                    >
                      {m.content}
                    </div>
                  )
                )}
                <ReactionBar counts={counts[m.id]} react={(emoji) => react(m, emoji)} />
              </article>
            </div>
          )
        })}
      </div>
      {menu && (
        <MessageActions
          message={menu}
          state={state}
          peer={peer}
          pinned={pinned.has(menu.id)}
          canPin={canPin}
          perform={perform}
          close={() => actions(null)}
          reply={answer}
          counts={counts[menu.id]}
          react={react}
          fail={fail}
        />
      )}
      {error && (
        <small role="alert" className="chat-error">
          {error}
          <button aria-label="Скрыть ошибку" onClick={() => fail('')}>
            <X size={16} />
          </button>
        </small>
      )}
      {player.warning && !player.overlay && player.active?.key !== 'preview' && (
        <small role="status">{player.warning}</small>
      )}
      {reply && (
        <div className="reply-bar">
          <Quoted name={reply.name} text={preview(reply)} onClick={() => jump(reply.id)} />
          <button
            className="chat-icon"
            aria-label="Отменить ответ"
            disabled={busy}
            onClick={() => replyTo(null)}
          >
            <X size={18} />
          </button>
        </div>
      )}
      {busy && file && (
        <small className="upload-hint" role="status">
          Отправляем вложение…
        </small>
      )}
      {file && <AttachmentPreview file={file} busy={busy} discard={() => choose(null)} />}
      {recording ? (
        <Recorder choose={choose} cancel={() => record(false)} fail={fail} />
      ) : (
        <div className="composer">
          {!file && (
            <>
              <StickerPicker player={player} busy={busy} send={submit} />
              <FileButton busy={busy} choose={choose} fail={fail} />
            </>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <textarea
              ref={input}
              rows={1}
              placeholder={file ? 'Подпись' : 'Сообщение'}
              aria-label="Сообщение"
              maxLength={3000}
              value={text}
              disabled={busy}
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  !matchMedia('(pointer:coarse)').matches
                ) {
                  e.preventDefault()
                  e.target.form.requestSubmit()
                }
              }}
            />
            {text.trim() || file ? (
              <button className="primary" aria-label="Отправить" disabled={busy}>
                <Send size={20} />
              </button>
            ) : (
              <button
                className="primary"
                key="mic"
                type="button"
                aria-label="Записать голосовое"
                disabled={busy}
                onClick={() => {
                  player.stop()
                  fail('')
                  record(true)
                }}
              >
                <Mic size={21} />
              </button>
            )}
          </form>
        </div>
      )}
    </div>
  )
}
