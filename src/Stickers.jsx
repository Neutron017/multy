import React, { useEffect, useRef, useState } from 'react'
import {
  Sticker,
  X,
  Volume2,
  VolumeX,
  Play,
  Send,
  Plus,
  Trash2,
  Maximize2,
  Music,
  ImagePlus,
  ChevronLeft,
} from 'lucide-react'
import CampusCat from './CampusCat'
import { pack, effects, sounds, bigEffect } from './stickers.mjs'
import { makeClip, playSound } from './sticker-audio.mjs'
import './stickers.css'

const original = Object.entries(pack).map(([id, item]) => ({ id, ...item }))
function Graphic({ item, active = false }) {
  return (
    <span className={'sticker-art fx-' + item.effect + (active ? ' in-motion' : '')}>
      {active && (
        <span className="sticker-particles" aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => (
            <i key={i} style={{ '--angle': (i * 360) / 14 + 'deg', '--delay': (i % 4) * 0.085 + 's' }}>
              {item.effect === 'hearts' ? '♥' : item.effect === 'sleep' ? 'z' : i % 2 ? '✦' : '●'}
            </i>
          ))}
        </span>
      )}
      {Object.hasOwn(pack, item.id) ? (
        <CampusCat {...item} />
      ) : (
        <img alt="" draggable="false" src={item.preview || '/api/stickers/' + item.id + '/image'} />
      )}
    </span>
  )
}

function Sheet({ label, close, children, stage = false }) {
  const ref = useRef()
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={stage ? 'effect-stage' : 'sticker-sheet'}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      {children}
    </dialog>
  )
}

export function useStickerPlayer() {
  const [active, setActive] = useState(null)
  const [muted, mute] = useState(() => {
    try {
      return localStorage.getItem('multy-sticker-muted') === '1'
    } catch {
      return false
    }
  })
  const [warning, warn] = useState('')
  const current = useRef(null)
  function stop() {
    current.current?.abort()
    current.current = null
    setActive(null)
    warn('')
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      current.current?.abort()
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])
  function play(item, key) {
    stop()
    const ctrl = new AbortController()
    current.current = ctrl
    const stamp = performance.now()
    setActive({ item, key, stamp })
    const duration = bigEffect(item.effect) ? 2600 : 1900
    let timer = setTimeout(stop, muted || item.sound === 'silent' ? duration : 8000)
    ctrl.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
    if (!muted && item.sound !== 'silent') {
      const end = (seconds) => {
        if (ctrl.signal.aborted) return
        clearTimeout(timer)
        timer = setTimeout(stop, Math.max(duration - (performance.now() - stamp), seconds * 1000 + 80))
      }
      playSound(item, ctrl.signal)
        .then(end)
        .catch(() => {
          if (!ctrl.signal.aborted) {
            warn('Звук недоступен')
            end(0)
          }
        })
    }
  }
  const volume = (
    <button
      type="button"
      className="sticker-icon"
      aria-label={muted ? 'Включить звук стикеров' : 'Выключить звук стикеров'}
      onClick={() => {
        stop()
        mute(!muted)
        try {
          localStorage.setItem('multy-sticker-muted', muted ? '0' : '1')
        } catch {}
      }}
    >
      {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
    </button>
  )
  const stage = active && active.key !== 'preview' && bigEffect(active.item.effect)
  return {
    active,
    play,
    stop,
    volume,
    muted,
    warning,
    overlay: stage && (
      <Sheet stage key={active.stamp} label={active.item.name} close={stop}>
        <div className={'stage-rain rain-' + active.item.effect} aria-hidden="true">
          {Array.from({ length: 28 }, (_, index) => (
            <i
              key={index}
              style={{ left: ((index * 37) % 100) + '%', animationDelay: (index % 9) * 0.088 + 's' }}
            >
              {active.item.effect === 'hearts' ? '♥' : active.item.effect === 'flight' ? '✦' : ''}
            </i>
          ))}
        </div>
        <button className="stage-close" onClick={stop} aria-label="Закрыть анимацию">
          <X />
        </button>
        <Graphic item={active.item} active />
        {warning && <span role="status">{warning}</span>}
      </Sheet>
    ),
  }
}

export function StickerMessage({ message: m, player }) {
  const item = {
    id: m.sticker,
    ...(pack[m.sticker] || { name: m.stickerName, effect: m.effect, sound: m.sound }),
  }
  const active = player.active?.key === m.id && !bigEffect(item.effect)
  return (
    <button
      type="button"
      className="play-sticker"
      aria-label={'Воспроизвести — ' + item.name}
      onClick={() => player.play(item, m.id)}
    >
      <Graphic key={active ? player.active.stamp : 'still'} item={item} active={active} />
      <span className="play-hint">
        {bigEffect(item.effect) ? <Maximize2 size={13} /> : <Play size={13} />}
        {item.sound !== 'silent' && (player.muted ? <VolumeX size={14} /> : <Volume2 size={14} />)}
      </span>
    </button>
  )
}

async function request(path = '', options = {}) {
  const r = await fetch('/api/stickers' + path, options)
  const d = await r.json()
  if (!r.ok) throw Error(d.error)
  return d
}
async function picture(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 12 * 1024 ** 2)
    throw Error('Выберите PNG, JPG или WebP до 12 МБ')
  const image = await createImageBitmap(file)
  const scale = Math.min(1, 512 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return canvas.toDataURL('image/png')
}

function Studio({ saved, player, back }) {
  const [draft, set] = useState({ name: '', effect: 'confetti', sound: 'win' })
  const [busy, wait] = useState(false),
    [error, fail] = useState('')
  const img = useRef(),
    audio = useRef()
  function change(values) {
    player.stop()
    set((d) => ({ ...d, ...values }))
  }
  async function attempt(fn) {
    wait(true)
    fail('')
    try {
      await fn()
    } catch (e) {
      fail(e.name === 'Error' ? e.message : 'Не удалось обработать файл')
    } finally {
      wait(false)
    }
  }
  async function file(e, isAudio) {
    const source = e.target.files[0]
    e.target.value = ''
    if (!source) return
    await attempt(async () => {
      if (isAudio) change({ pcm: await makeClip(source), sound: 'custom' })
      else change({ preview: await picture(source) })
    })
  }
  function save() {
    attempt(async () => {
      const data = new FormData()
      for (const k of ['name', 'sound', 'effect']) data.set(k, draft[k])
      data.set(
        'image',
        new Blob([Uint8Array.from(atob(draft.preview.split(',')[1]), (c) => c.charCodeAt(0))], {
          type: 'image/png',
        }),
        'sticker.png',
      )
      if (draft.sound === 'custom') data.set('audio', new Blob([draft.pcm]), 'clip.pcm')
      saved(await request('', { method: 'POST', body: data }))
    })
  }
  return (
    <div className="sticker-editor">
      <button className="inline" disabled={busy} onClick={back}>
        <ChevronLeft size={17} />
        Мой набор
      </button>
      <input
        type="file"
        ref={img}
        hidden
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => file(e, false)}
      />
      <input type="file" ref={audio} hidden accept="audio/*" onChange={(e) => file(e, true)} />
      <button
        type="button"
        className="draft-art"
        disabled={busy}
        onClick={() => (draft.preview ? player.play(draft, 'preview') : img.current.click())}
      >
        {draft.preview ? (
          <>
            <Graphic key={player.active?.stamp} item={draft} active={!!player.active} />
            <span>
              <Play size={14} /> Проверить
            </span>
          </>
        ) : (
          <>
            <ImagePlus size={32} />
            Выбрать картинку
          </>
        )}
      </button>
      {draft.preview && (
        <button className="inline" disabled={busy} onClick={() => img.current.click()}>
          Заменить картинку
        </button>
      )}
      <input
        aria-label="Название стикера"
        placeholder="Название стикера"
        maxLength={32}
        value={draft.name}
        onChange={(e) => change({ name: e.target.value })}
      />
      <div className="sticker-fields">
        {[
          ['effect', 'Эффект', effects],
          ['sound', 'Звук', sounds],
        ].map(([key, title, options]) => (
          <label key={key}>
            {title}
            <select value={draft[key]} onChange={(e) => change({ [key]: e.target.value })}>
              {Object.entries(options).map(([id, value]) => (
                <option key={id} value={id}>
                  {value}
                </option>
              ))}
              {key === 'sound' && draft.pcm && <option value="custom">Свой звук</option>}
            </select>
          </label>
        ))}
      </div>
      <button className="secondary" disabled={busy} onClick={() => audio.current.click()}>
        <Music size={17} />
        {draft.pcm ? 'Заменить звук' : 'Свой звук'} · первые 5 сек.
      </button>
      {error && <small role="alert">{error}</small>}
      <button className="primary" disabled={busy || !draft.preview || !draft.name.trim()} onClick={save}>
        {busy ? 'Обработка…' : 'Сохранить стикер'}
      </button>
    </div>
  )
}

export function StickerPicker({ player, busy, send }) {
  const [tab, choose] = useState('')
  const [mine, update] = useState(null),
    [selected, select] = useState(null),
    [error, fail] = useState('')
  const [pending, setPending] = useState(false)
  function switchTo(next) {
    player.stop()
    choose(next)
    select(null)
    fail('')
  }
  function close() {
    if (!busy && !pending) switchTo('')
  }
  useEffect(() => {
    if (tab !== 'mine' || mine) return
    let cancel = false
    request()
      .then((data) => {
        if (!cancel) update(data)
      })
      .catch(() => {
        if (!cancel) fail('Не удалось загрузить набор')
      })
    return () => {
      cancel = true
    }
  }, [tab, mine])
  async function remove() {
    if (!confirm('Убрать из набора? Отправленные стикеры останутся в чатах.')) return
    setPending(true)
    try {
      update(await request('/' + selected.id, { method: 'DELETE' }))
      switchTo('mine')
    } catch {
      fail('Не удалось убрать стикер')
    } finally {
      setPending(false)
    }
  }
  const items = tab === 'pack' ? original : mine || []
  return (
    <>
      <button
        type="button"
        className="sticker-toggle"
        aria-label="Стикеры"
        disabled={busy}
        onClick={() => switchTo('pack')}
      >
        <Sticker size={24} />
      </button>
      {tab && (
        <Sheet label="Стикеры" close={close}>
          <div className="sticker-pane">
            <div className="sticker-top">
              <h2>{tab === 'create' ? 'Новый стикер' : 'Стикеры'}</h2>
              {player.volume}
              <button
                aria-label="Закрыть стикеры"
                className="sticker-icon"
                disabled={busy || pending}
                onClick={close}
              >
                <X size={21} />
              </button>
            </div>
            {tab === 'create' ? (
              <Studio
                player={player}
                back={() => switchTo('mine')}
                saved={(data) => {
                  update(data)
                  switchTo('mine')
                }}
              />
            ) : (
              <>
                <div className="editor-tabs">
                  <button aria-pressed={tab === 'pack'} onClick={() => switchTo('pack')}>
                    Мульты
                  </button>
                  <button aria-pressed={tab === 'mine'} onClick={() => switchTo('mine')}>
                    Мои
                  </button>
                </div>
                <div className="sticker-grid">
                  {tab === 'mine' && (
                    <button className="new-sticker" onClick={() => switchTo('create')}>
                      <Plus size={28} />
                      Создать
                    </button>
                  )}
                  {items.map((item) => (
                    <button
                      key={item.id}
                      aria-label={item.name}
                      aria-pressed={item.id === selected?.id}
                      onClick={() => {
                        select(item)
                        player.play(item, 'preview')
                      }}
                    >
                      <Graphic item={item} active={false} />
                      {tab === 'mine' && <span>{item.name}</span>}
                    </button>
                  ))}
                </div>
                {selected ? (
                  <div className="selection-bar">
                    <button
                      className="replay"
                      aria-label="Повторить"
                      onClick={() => player.play(selected, 'preview')}
                    >
                      <Graphic key={player.active?.stamp} item={selected} active={!!player.active} />
                    </button>
                    {tab === 'mine' && (
                      <button
                        aria-label="Убрать из набора"
                        className="sticker-icon"
                        disabled={pending || busy}
                        onClick={remove}
                      >
                        <Trash2 size={18} />
                      </button>
                    )}
                    <button
                      className="primary"
                      disabled={busy || pending}
                      onClick={async () => {
                        player.stop()
                        if (await send(selected.id)) switchTo('')
                        else fail('Не удалось отправить стикер')
                      }}
                    >
                      <Send size={17} />
                      Отправить
                    </button>
                  </div>
                ) : (
                  <small>Нажми на стикер для предпросмотра</small>
                )}
              </>
            )}
            {error && <small role="alert">{error}</small>}
            {player.warning && <small role="status">{player.warning}</small>}
          </div>
        </Sheet>
      )}
    </>
  )
}
