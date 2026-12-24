import React, { useRef, useState } from 'react'
import { Camera, Check, Crown, MessageCircle, Pencil, Sparkles, Trash2 } from 'lucide-react'
import { frames, covers, backgrounds } from './profile-options.mjs'
import './profile.css'
import './backgrounds.css'

export const roles = { student: 'Ученик', admin: 'Администратор', leader: 'Староста' }

export function Avatar({ member, size = 38, preview }) {
  const { name, frame, avatar, cover } = member
  const src = preview === undefined ? avatar && '/api/avatars/' + avatar : preview
  const [failed, fail] = useState(null)
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase()
  return (
    <span
      aria-hidden="true"
      className={'portrait frame-' + (frame || 'none') + ' tone-' + (cover || 'city')}
      style={{ '--diameter': size + 'px' }}
    >
      <span className="portrait-face">
        {src && failed !== src ? <img src={src} alt="" onError={() => fail(src)} /> : initials}
      </span>
      {frame === 'gold' && <Crown fill="#ffda59" />}
      {frame === 'frost' && <Sparkles fill="white" />}
    </span>
  )
}

export function ProfileLink({ member, openProfile, size, children, className = '' }) {
  return (
    <button
      type="button"
      className={'profile-link ' + className}
      aria-label={'Профиль — ' + member.name}
      onClick={() => openProfile(member.id)}
    >
      <Avatar member={member} size={size} />
      {children}
    </button>
  )
}

function Identity({ member, preview, children }) {
  return (
    <section className={'identity tone-' + (member.cover || 'city')}>
      <div className="identity-cover" />
      <div className="identity-actions">
        <Avatar member={member} size={94} preview={preview} />
        {children}
      </div>
      <h3>{member.name}</h3>
      <div className="identity-meta">
        <span>{roles[member.role]}</span> ИСТ-25ПИШ
      </div>
      {member.bio && <p>{member.bio}</p>}
    </section>
  )
}

export function ProfileCard({ member, own, show, go }) {
  return (
    <>
      <Identity member={member}>
        {own && (
          <button className="secondary" onClick={() => show('editProfile')}>
            <Pencil size={15} /> Изменить
          </button>
        )}
      </Identity>
      {!own && (
        <button className="primary profile-message" onClick={() => go('chat', { peer: member.id })}>
          <MessageCircle size={18} /> Написать сообщение
        </button>
      )}
    </>
  )
}

// Resample locally so the original file and EXIF metadata never leave the device.
function crop(image, x, y, zoom) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 384
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 384, 384)
  const side = Math.min(image.width, image.height) / zoom
  ctx.drawImage(image, (image.width - side) * x, (image.height - side) * y, side, side, 0, 0, 384, 384)
  return canvas.toDataURL('image/jpeg', 0.88)
}

export function surface(id) {
  return id && id !== 'plain' ? ' decorated bg-' + id : ''
}

function BackgroundPicker({ title, value, onChange, children }) {
  return (
    <fieldset className="bg-picker">
      <legend>
        {title}
        <small>{backgrounds[value]}</small>
      </legend>
      {children}
      <div className="bg-options">
        {Object.entries(backgrounds).map(([id, label]) => (
          <button
            key={id}
            aria-pressed={value === id}
            type="button"
            title={label}
            aria-label={title + ' — ' + label}
            className={'swatch' + surface(id)}
            onClick={() => onChange(id)}
          >
            {value === id && <Check size={17} />}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function EditProfile({ member, mutate, close }) {
  const file = useRef()
  const [showBackgrounds, setShowBackgrounds] = useState(false)
  const [chatBg, setChatBg] = useState(member.chatBg || 'plain')
  const [rankBg, setRankBg] = useState(member.rankBg || 'plain')
  const [bio, setBio] = useState(member.bio || '')
  const [frame, setFrame] = useState(member.frame || 'none')
  const [cover, setCover] = useState(member.cover || 'city')
  const [image, setImage] = useState()
  const [area, setArea] = useState([0.5, 0.5, 1])
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const photo = React.useMemo(() => (image ? crop(image, ...area) : image), [image, area])
  const draft = { ...member, cover, frame, bio: '' }
  const hasPhoto = photo || (photo !== null && member.avatar)
  async function pick(event) {
    const source = event.target.files[0]
    event.target.value = ''
    if (!source) return
    fail('')
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(source.type) || source.size > 12 * 1024 ** 2)
      return fail('Выберите JPG, PNG или WebP до 12 МБ.')
    setBusy(true)
    try {
      const img = new Image()
      img.src = URL.createObjectURL(source)
      try {
        await img.decode()
        setArea([0.5, 0.5, 1])
        setImage(img)
      } finally {
        URL.revokeObjectURL(img.src)
      }
    } catch {
      fail('Не удалось открыть фото. Попробуйте другое.')
    } finally {
      setBusy(false)
    }
  }
  async function save(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    fail('')
    try {
      await mutate('/api/profile', 'PUT', { bio, frame, cover, photo, chatBg, rankBg })
      close()
    } catch (e) {
      fail(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="profile-edit" onSubmit={save}>
      <div className="editor-tabs">
        <button type="button" aria-pressed={!showBackgrounds} onClick={() => setShowBackgrounds(false)}>
          Профиль
        </button>
        <button type="button" aria-pressed={showBackgrounds} onClick={() => setShowBackgrounds(true)}>
          Фоны
        </button>
      </div>
      {showBackgrounds ? (
        <>
          <BackgroundPicker title="Сообщения" value={chatBg} onChange={setChatBg}>
            <div className="message-preview">
              <article className={'mine' + surface(chatBg)}>
                <small>
                  <b>Вы</b> · 12:45
                </small>
                Всем привет!
              </article>
              <Avatar member={draft} size={34} preview={photo} />
            </div>
          </BackgroundPicker>
          <BackgroundPicker title="Рейтинг" value={rankBg} onChange={setRankBg}>
            <div className={'rating-row rating-me rank-preview' + surface(rankBg)}>
              <strong className="rating-n place1">1</strong>
              <div className="rating-name">
                <Avatar member={draft} preview={photo} />
                <b>{member.name}</b>
              </div>
              <strong>85,5</strong>
            </div>
          </BackgroundPicker>
        </>
      ) : (
        <>
          <Identity member={draft} preview={photo}>
            <input type="file" ref={file} hidden accept="image/jpeg,image/png,image/webp" onChange={pick} />
            <button type="button" className="secondary" disabled={busy} onClick={() => file.current.click()}>
              <Camera size={17} /> {hasPhoto ? 'Заменить' : 'Загрузить'}
            </button>
            {hasPhoto && (
              <button
                type="button"
                aria-label="Удалить фото"
                className="circle"
                disabled={busy}
                onClick={() => {
                  setImage(null)
                  fail('')
                }}
              >
                <Trash2 size={17} />
              </button>
            )}
          </Identity>
          {image && (
            <div className="profile-crop">
              {['По горизонтали', 'По вертикали', 'Масштаб'].map((title, i) => (
                <label key={title}>
                  {title}
                  <input
                    type="range"
                    min={i === 2 ? 1 : 0}
                    max={i === 2 ? 3 : 1}
                    step="0.01"
                    value={area[i]}
                    onChange={(e) => setArea(area.map((v, j) => (i === j ? +e.target.value : v)))}
                  />
                </label>
              ))}
            </div>
          )}
          <fieldset>
            <legend>
              Рамка <small>{frames[frame]}</small>
            </legend>
            <div className="frame-list">
              {Object.entries(frames).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={frame === id}
                  onClick={() => setFrame(id)}
                >
                  <Avatar member={{ ...draft, frame: id }} size={36} preview={photo} />
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>
              Обложка <small>{covers[cover]}</small>
            </legend>
            <div className="cover-list">
              {Object.entries(covers).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={'identity-cover tone-' + id}
                  title={label}
                  aria-label={label}
                  aria-pressed={cover === id}
                  onClick={() => setCover(id)}
                >
                  {cover === id && <Check size={18} />}
                </button>
              ))}
            </div>
          </fieldset>
          <label>
            О себе <small>{bio.length}/140</small>
            <textarea
              rows={2}
              placeholder="Увлечения, проекты или статус"
              maxLength={140}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
            />
          </label>
        </>
      )}
      {error && <div role="alert">{error}</div>}
      <div className="profile-save">
        <button type="button" className="secondary" onClick={close} disabled={busy}>
          Отмена
        </button>
        <button className="primary" disabled={busy}>
          Сохранить
        </button>
      </div>
    </form>
  )
}
