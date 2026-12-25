import React, { useEffect, useRef, useState } from 'react'
import { Avatar } from './Profile'
import {
  Pin,
  PinOff,
  Forward,
  Pencil,
  Users,
  Check,
  List,
  Mic,
  Paperclip,
  Square,
  Trash2,
  X,
  Play,
  Pause,
  Reply,
  Copy,
} from 'lucide-react'
import { acceptMedia, mediaLimit, mediaNames, voiceSeconds, reactions } from './chat-options.mjs'
import './chat-media.css'

const clock = (t) =>
  Number.isFinite(t) ? Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0') : '0:00'

function Modal({ name, close, children, photo = false }) {
  const ref = useRef()
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={name}
      className={photo ? 'photo-view' : 'chat-actions'}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      {children}
    </dialog>
  )
}

export function preview(m) {
  return (m.media ? mediaNames[m.media] + (m.content ? ' · ' : '') : '') + (m.content || '')
}

export function Quoted({ name, text, onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} className="quoted" onClick={onClick}>
      <strong>{name}</strong>
      <span>{text}</span>
    </Tag>
  )
}

export function Pins({ pins, jump, unpin, canPin }) {
  const [open, toggle] = useState(false)
  const latest = pins[0]
  if (!latest) return null
  return (
    <div className="pin-strip">
      <Pin size={17} />
      <Quoted name={'Закреплено · ' + latest.name} text={preview(latest)} onClick={() => jump(latest.id)} />
      <button className="pin-count" aria-label="Все закреплённые сообщения" onClick={() => toggle(true)}>
        <List size={17} />
        {pins.length}
      </button>
      {open && (
        <Modal name="Закреплённые сообщения" close={() => toggle(false)}>
          <div className="manage-message">
            <div className="action-heading">
              <h2>Закреплённые</h2>
              <button className="chat-icon" aria-label="Закрыть" onClick={() => toggle(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="action-list">
              {pins.map((m) => (
                <div key={m.id} className="pin-entry">
                  <Quoted
                    name={m.name}
                    text={preview(m)}
                    onClick={() => {
                      toggle(false)
                      jump(m.id)
                    }}
                  />
                  {canPin && (
                    <button
                      className="chat-icon"
                      aria-label="Открепить"
                      onClick={() => {
                        toggle(false)
                        unpin(m)
                      }}
                    >
                      <PinOff size={18} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

export function MessageActions({
  message,
  counts,
  close,
  reply,
  react,
  fail,
  state,
  peer,
  pinned,
  canPin,
  perform,
}) {
  const [page, setPage] = useState('menu')
  const [text, write] = useState(message.content)
  const [recipient, choose] = useState(null)
  const [search, filter] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const own = message.sender === state.user.id
  const editable = own && !message.sticker && !message.forwardedFrom
  const targets = [{ id: 'group', name: 'Общий чат' }, ...state.members].filter(
    (m) =>
      m.id !== peer && m.id !== state.user.id && m.name.toLowerCase().includes(search.trim().toLowerCase()),
  )
  async function apply(action, data = {}) {
    if (working) return
    setWorking(true)
    setError('')
    try {
      await perform(action, message, data)
      close()
    } catch (e) {
      setError(e.message)
    } finally {
      setWorking(false)
    }
  }
  const title = {
    forward: 'Переслать',
    edit: 'Изменить сообщение',
    delete: 'Удалить сообщение?',
    pin: 'Закрепить сообщение?',
  }[page]
  if (page !== 'menu')
    return (
      <Modal name={title} close={close} key={page}>
        <div className="manage-message">
          <div className="action-heading">
            <h2>{title}</h2>
            <button className="chat-icon" aria-label="Закрыть" onClick={close}>
              <X size={20} />
            </button>
          </div>
          {page !== 'edit' && <Quoted name={message.forwardedFrom || message.name} text={preview(message)} />}
          {page === 'edit' && (
            <textarea
              aria-label="Текст сообщения"
              autoFocus
              maxLength={3000}
              rows={4}
              value={text}
              placeholder="Подпись"
              onChange={(e) => write(e.target.value)}
            />
          )}
          {page === 'delete' && <p>Сообщение исчезнет у всех в этом чате. Пересланные копии останутся.</p>}
          {page === 'pin' && <p>Сообщение увидят вверху чата все его участники.</p>}
          {page === 'forward' && (
            <>
              <input
                aria-label="Поиск получателя"
                placeholder="Поиск получателя"
                value={search}
                onChange={(e) => {
                  filter(e.target.value)
                  choose(null)
                }}
              />
              <div className="action-list">
                {targets.map((m) => (
                  <button
                    className="message-option"
                    key={m.id}
                    aria-pressed={recipient?.id === m.id}
                    onClick={() => choose(m)}
                  >
                    {m.id === 'group' ? (
                      <span className="group-icon">
                        <Users size={20} />
                      </span>
                    ) : (
                      <Avatar member={m} size={34} />
                    )}
                    <span>{m.name}</span>
                    {recipient?.id === m.id && <Check size={19} />}
                  </button>
                ))}
                {!targets.length && <p>Нет доступных чатов</p>}
              </div>
              {recipient && (
                <div className="forward-target">
                  Кому — <b>{recipient.name}</b>
                </div>
              )}
            </>
          )}
          {error && <small role="alert">{error}</small>}
          <div className="action-buttons">
            <button className="secondary" disabled={working} onClick={close}>
              Отмена
            </button>
            <button
              className={'primary' + (page === 'delete' ? ' danger' : '')}
              disabled={
                working ||
                (page === 'forward' && !recipient) ||
                (page === 'edit' && (text.trim() === message.content || (!text.trim() && !message.media)))
              }
              onClick={() =>
                apply(
                  page,
                  page === 'edit'
                    ? { text }
                    : page === 'forward'
                      ? { peer: recipient.id }
                      : page === 'pin'
                        ? { pinned: true }
                        : {},
                )
              }
            >
              {{ delete: 'Удалить у всех', edit: 'Сохранить', forward: 'Переслать', pin: 'Закрепить' }[page]}
            </button>
          </div>
        </div>
      </Modal>
    )
  return (
    <Modal name="Действия с сообщением" close={close}>
      <div>
        <div className="emoji-choices">
          {reactions.map((emoji) => (
            <button
              key={emoji}
              aria-label={'Реакция ' + emoji}
              aria-pressed={!!counts?.some((r) => r.emoji === emoji && r.mine)}
              onClick={() => {
                react(message, emoji)
                close()
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
        <Quoted name={message.name} text={preview(message)} />
        <button
          className="message-option"
          onClick={() => {
            close()
            reply(message)
          }}
        >
          <Reply size={19} />
          Ответить
        </button>
        {editable && (
          <button className="message-option" onClick={() => setPage('edit')}>
            <Pencil size={18} />
            Изменить
          </button>
        )}
        <button className="message-option" onClick={() => setPage('forward')}>
          <Forward size={19} />
          Переслать
        </button>
        {canPin && (
          <button
            className="message-option"
            disabled={working}
            onClick={() => (pinned ? apply('pin', { pinned: false }) : setPage('pin'))}
          >
            {pinned ? (
              <>
                <PinOff size={18} />
                Открепить
              </>
            ) : (
              <>
                <Pin size={18} />
                Закрепить
              </>
            )}
          </button>
        )}
        {message.content && !message.sticker && (
          <button
            className="message-option"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(message.content)
              } catch {
                fail('Не удалось скопировать текст')
              }
              close()
            }}
          >
            <Copy size={18} />
            Скопировать текст
          </button>
        )}
        {own && (
          <button className="message-option remove-message" onClick={() => setPage('delete')}>
            <Trash2 size={18} />
            Удалить
          </button>
        )}
        {error && <small role="alert">{error}</small>}
        <button className="message-option" onClick={close}>
          <X size={18} />
          Отмена
        </button>
      </div>
    </Modal>
  )
}

export function ReactionBar({ counts, react }) {
  if (!counts?.length) return null
  return (
    <div className="chat-reactions">
      {counts.map((r) => (
        <button
          type="button"
          key={r.emoji}
          aria-pressed={!!r.mine}
          aria-label={r.emoji + ' · ' + r.total}
          onClick={() => react(r.emoji)}
        >
          {r.emoji} <b>{r.total}</b>
        </button>
      ))}
    </div>
  )
}

// Only one chat recording or video plays at a time.
function exclusive(el) {
  for (const other of document.querySelectorAll('.thread audio,.thread video'))
    if (other !== el && !other.paused) other.pause()
}
function Voice({ src }) {
  const player = useRef()
  const [playing, setPlaying] = useState(false),
    [time, setTime] = useState(0),
    [length, setLength] = useState(0),
    [speed, rate] = useState(1),
    [failed, fail] = useState(false)
  const duration = (e) => {
    const media = e.currentTarget
    if (Number.isFinite(media.duration)) setLength(media.duration)
    else if (media.seekable.length) setLength(media.seekable.end(0))
  }
  if (failed)
    return (
      <a href={src} download="Голосовое">
        Скачать голосовое
      </a>
    )
  return (
    <div className="voice-player">
      <audio
        ref={player}
        src={src}
        preload="metadata"
        onLoadedMetadata={duration}
        onDurationChange={duration}
        onTimeUpdate={(e) => {
          setTime(e.currentTarget.currentTime)
          duration(e)
        }}
        onPlay={(e) => {
          exclusive(e.currentTarget)
          setPlaying(true)
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false)
          setTime(0)
        }}
        onError={() => fail(true)}
      />
      <button
        className="voice-play"
        aria-label={playing ? 'Пауза' : 'Слушать голосовое'}
        onClick={() => {
          if (playing) player.current.pause()
          else
            player.current.play().catch((e) => {
              if (e.name !== 'AbortError') fail(true)
            })
        }}
      >
        {playing ? <Pause size={17} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
      </button>
      <div>
        <input
          type="range"
          min="0"
          max={length || 1}
          step="0.05"
          disabled={!length}
          aria-label="Перемотка голосового"
          value={time}
          onChange={(e) => {
            player.current.currentTime = +e.target.value
            setTime(+e.target.value)
          }}
        />
        <span>
          {clock(time)} / {clock(length)}
        </span>
      </div>
      <button
        className="voice-speed"
        aria-label="Скорость воспроизведения"
        onClick={() => {
          const next = speed === 2 ? 1 : speed + 0.5
          player.current.playbackRate = next
          rate(next)
        }}
      >
        {speed}×
      </button>
    </div>
  )
}

export function Media({ kind, src, preview = false, onReady }) {
  const [zoom, setZoom] = useState(false)
  const [failed, fail] = useState(false)
  if (kind === 'voice') return <Voice src={src} />
  if (failed)
    return (
      <a href={src} download>
        {preview ? 'Нет предпросмотра' : 'Скачать файл'}
      </a>
    )
  if (kind === 'video')
    return (
      <video
        className="chat-video"
        controls
        playsInline
        preload="metadata"
        onLoadedMetadata={onReady}
        onPlay={(e) => exclusive(e.currentTarget)}
        onError={() => fail(true)}
        src={src}
      />
    )
  return (
    <>
      <button className="chat-photo" aria-label="Открыть фото" onClick={() => setZoom(true)}>
        <img src={src} alt="Фото" onLoad={onReady} onError={() => fail(true)} />
      </button>
      {zoom && (
        <Modal photo name="Фото" close={() => setZoom(false)}>
          <img src={src} alt="Фото целиком" />
          <button aria-label="Закрыть фото" onClick={() => setZoom(false)}>
            <X />
          </button>
        </Modal>
      )}
    </>
  )
}

export function AttachmentPreview({ file, discard, busy }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const src = URL.createObjectURL(file)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [file])
  const kind = file.type.startsWith('audio/') ? 'voice' : file.type.startsWith('video/') ? 'video' : 'photo'
  return (
    <div className="pending-media">
      {url && <Media kind={kind} src={url} preview />}
      <button aria-label="Убрать вложение" disabled={busy} className="chat-icon" onClick={discard}>
        <Trash2 size={18} />
      </button>
    </div>
  )
}

export function FileButton({ busy, choose, fail }) {
  const input = useRef()
  return (
    <>
      <input
        ref={input}
        hidden
        type="file"
        accept={acceptMedia}
        onChange={(e) => {
          const file = e.target.files[0]
          e.target.value = ''
          if (!file) return
          if (!acceptMedia.split(',').includes(file.type))
            return fail('Нужны JPG, PNG, WebP, MP4, MOV или WebM')
          if (file.size > mediaLimit) return fail('Файл больше 30 МБ')
          choose(file)
        }}
      />
      <button
        className="chat-icon"
        aria-label="Прикрепить фото или видео"
        disabled={busy}
        onClick={() => input.current.click()}
      >
        <Paperclip size={22} />
      </button>
    </>
  )
}

export function Recorder({ choose, fail, cancel }) {
  const recording = useRef()
  const [seconds, tick] = useState(null)
  useEffect(() => {
    let closed = false,
      stream,
      rec,
      timer
    const release = () => {
      clearInterval(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
    const error = (message) => {
      release()
      if (!closed) {
        fail(message)
        cancel()
      }
    }
    async function start() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
        return error('Для микрофона нужен HTTPS или localhost и браузер с поддержкой записи.')
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        if (closed) return release()
        if (document.hidden) return error('Откройте чат для записи.')
        const mimeType = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm'].find(
          (t) => MediaRecorder.isTypeSupported(t),
        )
        if (!mimeType) return error('Браузер не поддерживает запись в доступных форматах.')
        const chunks = []
        rec = recording.current = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 })
        rec.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data)
        }
        rec.onerror = () => {
          rec.onstop = null
          error('Запись прервалась. Попробуйте ещё раз.')
        }
        rec.onstop = () => {
          release()
          if (closed) return
          const kind = mimeType.split(';')[0]
          const file = new File(chunks, 'voice.' + kind.split('/')[1], { type: kind })
          if (file.size < 128 || file.size > mediaLimit)
            return error('Не удалось записать голосовое. Попробуйте ещё раз.')
          choose(file)
        }
        rec.start(1000)
        const start = Date.now()
        tick(0)
        timer = setInterval(() => {
          const elapsed = Math.floor((Date.now() - start) / 1000)
          tick(elapsed)
          if (elapsed >= voiceSeconds && rec.state === 'recording') rec.stop()
        }, 250)
      } catch (e) {
        error(
          e.name === 'NotAllowedError'
            ? 'Разрешите доступ к микрофону в браузере.'
            : 'Не удалось включить микрофон.',
        )
      }
    }
    const stopWhenHidden = () => {
      if (document.hidden && rec?.state === 'recording') rec.stop()
    }
    document.addEventListener('visibilitychange', stopWhenHidden)
    start()
    return () => {
      document.removeEventListener('visibilitychange', stopWhenHidden)
      closed = true
      if (rec?.state === 'recording') rec.stop()
      release()
    }
  }, [])
  return (
    <div className="record-line">
      <button className="chat-icon" onClick={cancel} aria-label="Отменить запись">
        <Trash2 size={19} />
      </button>
      <span>
        <Mic size={17} />
        {seconds === null ? 'Микрофон…' : clock(seconds)}
      </span>
      <button
        className="primary"
        aria-label="Остановить запись"
        disabled={seconds === null}
        onClick={() => {
          if (recording.current?.state === 'recording') recording.current.stop()
        }}
      >
        <Square size={15} fill="currentColor" /> Стоп
      </button>
    </div>
  )
}
