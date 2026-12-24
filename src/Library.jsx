import React, { useEffect, useRef, useState } from 'react'
import {
  Bookmark,
  ChevronDown,
  Download,
  File,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Plus,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react'
import './library.css'

const Pdf = React.lazy(() => import('./Pdf'))
const kinds = {
  lecture: 'Лекции',
  work: 'Самостоятельные',
  attestation: 'Вопросы к аттестации',
  exam: 'Вопросы к экзамену / зачёту',
  other: 'Другое',
}
const accepts =
  'pdf doc docx xls xlsx ppt pptx odt ods odp rtf csv md txt jpg jpeg png webp gif zip rar 7z heic mp4 mp3'.split(
    ' ',
  )
const extension = (name) => name.split('.').pop().toLowerCase()
const sizeOf = (n) =>
  !n
    ? '0 Б'
    : n < 1048576
      ? Math.ceil(n / 1024) + ' КБ'
      : (n / 1048576).toLocaleString('ru', { maximumFractionDigits: 1 }) + ' МБ'
const dateOf = (s) =>
  new Date(s).toLocaleDateString('ru', { day: 'numeric', month: 'short', year: 'numeric' })
const normalize = (text) => text.toLowerCase().replaceAll('ё', 'е')
const apiPath = (m) => '/api/materials/' + encodeURIComponent(m.id)

function FileIcon({ name }) {
  const ext = extension(name)
  const [Icon, kind] = /^(jpg|jpeg|webp|gif|png|heic)$/.test(ext)
    ? [FileImage, 'image']
    : /^(csv|xlsx?|ods)$/.test(ext)
      ? [FileSpreadsheet, 'sheet']
      : /^(rar|zip|7z)$/.test(ext)
        ? [FileArchive, 'archive']
        : /^(mp4|mp3)$/.test(ext)
          ? [File, 'image']
          : [FileText, ext]
  return (
    <span className={'lib-icon lib-ext-' + kind}>
      <Icon size={22} strokeWidth={1.8} />
    </span>
  )
}

function Dialog({ title, onClose, wide, children }) {
  const ref = useRef()
  useEffect(() => {
    const node = ref.current
    node.showModal()
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      node.close()
      document.body.style.overflow = previous
    }
  }, [])
  return (
    <dialog
      className={'lib-dialog' + (wide ? ' lib-wide' : '')}
      ref={ref}
      aria-labelledby="lib-title"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      <div className="lib-inner">
        <header className="lib-head">
          <h2 id="lib-title">{title}</h2>
          <button type="button" className="lib-square" onClick={onClose} aria-label="Закрыть">
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

function Upload({ subjects, initialSubject, initialType, onClose, onUploaded, mutate, toast }) {
  const [file, setFile] = useState(null)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const [subject, setSubject] = useState(initialSubject)
  const pick = (chosen) => {
    if (!chosen || busy) return
    if (!accepts.includes(extension(chosen.name)) || !chosen.name.includes('.'))
      return setError('Этот формат не поддерживается. Можно упаковать файл в ZIP.')
    if (!chosen.size || chosen.size > 30 * 1024 * 1024)
      return setError('Выберите непустой файл размером до 30 МБ.')
    if (!title || title === file?.name.replace(/\.[^.]+$/, '').slice(0, 160))
      setTitle(chosen.name.replace(/\.[^.]+$/, '').slice(0, 160))
    setFile(chosen)
    setError('')
  }
  async function submit(e) {
    e.preventDefault()
    if (busy) return
    if (!file) return setError('Выберите файл.')
    const body = new FormData(e.currentTarget)
    body.set('file', file)
    body.set('title', title.trim())
    if (subject !== '+') body.set('subject', subject)
    if (!body.get('subject').trim() || !title.trim()) return setError('Укажите предмет и название материала.')
    setBusy(true)
    try {
      await mutate('/api/materials', 'POST', body)
      onUploaded(body.get('subject').trim(), body.get('type'))
      toast('Материал доступен группе')
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <Dialog title="Добавить материал" onClose={() => !busy && onClose()}>
      <form className="lib-form" onSubmit={submit}>
        <label
          className={'lib-drop' + (over ? ' lib-over' : '')}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            if (e.dataTransfer.files.length > 1) setError('Загружайте по одному файлу.')
            else pick(e.dataTransfer.files[0])
          }}
        >
          <input
            type="file"
            aria-label="Выбрать файл"
            disabled={busy}
            accept={accepts.map((x) => '.' + x).join(',')}
            onChange={(e) => {
              pick(e.target.files[0])
              e.target.value = ''
            }}
          />
          {file ? <FileIcon name={file.name} /> : <UploadCloud size={29} />}
          <strong>{file ? file.name : 'Выберите файл или перетащите его сюда'}</strong>
          <span>
            {file
              ? sizeOf(file.size) + ' · Нажмите для замены'
              : 'Документ, фото, архив, MP3 или MP4 до 30 МБ'}
          </span>
        </label>
        <label>
          Название
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={160}
            placeholder="Например, лекция 3. Пределы"
          />
        </label>
        <label>
          Предмет
          <select value={subject} onChange={(e) => setSubject(e.target.value)} required>
            <option value="">Выберите предмет</option>
            {subjects.map((s) => (
              <option key={s}>{s}</option>
            ))}
            <option value="+">Добавить предмет…</option>
          </select>
        </label>
        {subject === '+' && (
          <label>
            Название предмета
            <input name="subject" required maxLength={160} />
          </label>
        )}
        <label>
          Раздел
          <select defaultValue={initialType || 'lecture'} name="type">
            {Object.entries(kinds).map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label>
          Описание
          <textarea name="description" rows="2" maxLength={3000} placeholder="Необязательно" />
        </label>
        {error && (
          <div role="alert" className="lib-error">
            {error}
          </div>
        )}
        <footer className="lib-actions">
          <button type="button" disabled={busy} className="lib-btn" onClick={onClose}>
            Отмена
          </button>
          <button className="lib-btn lib-primary" disabled={busy}>
            {busy ? 'Загрузка…' : 'Загрузить'}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}

function DownloadFile({ m, full = false }) {
  return (
    <a
      className={full ? 'lib-btn lib-primary' : 'lib-square'}
      href={apiPath(m) + '/download'}
      download={m.filename}
      title="Скачать"
      aria-label={'Скачать ' + m.title}
    >
      <Download size={18} />
      {full && 'Скачать'}
    </a>
  )
}

function Preview({ m, user, onClose, mutate, toast }) {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ext = extension(m.filename)
  const image = /^(png|jpg|jpeg|gif|webp)$/.test(ext)
  const preview = /^(pdf|txt|md|csv)$/.test(ext)
  const source = apiPath(m) + '/preview'
  async function remove() {
    setBusy(true)
    try {
      await mutate(apiPath(m), 'DELETE')
      onClose()
      toast('Материал удалён')
    } catch (e) {
      setBusy(false)
      setError(e.message)
    }
  }
  if (confirm)
    return (
      <Dialog title="Удалить материал?" onClose={() => !busy && setConfirm(false)}>
        <p>«{m.title}» будет удалён у всей группы. Восстановить файл будет нельзя.</p>
        {error && (
          <p className="lib-error" role="alert">
            {error}
          </p>
        )}
        <footer className="lib-actions">
          <button className="lib-btn" disabled={busy} onClick={() => setConfirm(false)}>
            Отмена
          </button>
          <button className="lib-btn lib-danger" disabled={busy} onClick={remove}>
            Удалить
          </button>
        </footer>
      </Dialog>
    )
  return (
    <Dialog title={m.title} wide={image || preview} onClose={onClose}>
      <div className="lib-info">
        {m.subject} · {kinds[m.type]} · {m.author} · {dateOf(m.createdAt)}
      </div>
      {m.description && <p>{m.description}</p>}
      {image && <img className="lib-image" src={source} alt={m.title} />}
      {ext === 'pdf' ? (
        <React.Suspense fallback={<p>Загружаем просмотр…</p>}>
          <Pdf source={source} />
        </React.Suspense>
      ) : (
        preview && <iframe className="lib-frame" src={source} title={m.title} />
      )}
      {!image && !preview && <p>Для просмотра скачайте файл на устройство.</p>}
      <div className="lib-info lib-file">
        {m.filename} · {sizeOf(m.size)}
      </div>
      <footer className="lib-actions">
        {(user.admin || user.role === 'leader' || user.id === m.authorId) && (
          <button className="lib-btn lib-remove" onClick={() => setConfirm(true)}>
            <Trash2 size={17} />
            Удалить
          </button>
        )}
        <DownloadFile m={m} full />
      </footer>
    </Dialog>
  )
}

export default function Library({ state, subjects, mutate, toast, action, clearAction }) {
  const { materials = [], favorites = [], user } = state
  const [dialog, setDialog] = useState(null)
  const [query, setQuery] = useState('')
  const [subject, setSubject] = useState('')
  const [type, setType] = useState('')
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const allSubjects = [
    ...new Set([...subjects, ...materials.map((m) => m.subject), subject, dialog?.subject].filter(Boolean)),
  ]
  function clearFilters() {
    setSubject('')
    setQuery('')
    setType('')
    setSaved(false)
  }
  useEffect(() => {
    if (!action) return
    if (action.type === 'subject') {
      clearFilters()
      setSubject(action.subject || '')
    }
    if (action.type === 'add' || action.type === 'open') setDialog(action)
    clearAction()
  }, [action])
  const active = dialog?.type === 'open' && materials.find((m) => m.id === dialog.id)
  const words = normalize(query).trim().split(/\s+/)
  const result = materials.filter((m) => {
    if ((subject && subject !== m.subject) || (saved && !favorites.includes(m.id))) return false
    const text = normalize([m.subject, m.title, m.description, m.filename, m.author, kinds[m.type]].join(' '))
    return words.every((w) => text.includes(w))
  })
  const visible = result
    .filter((m) => !type || type === m.type)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  async function toggle(m) {
    setSaving(true)
    try {
      await mutate('/api/favorites/' + encodeURIComponent(m.id), 'PUT', {
        favorite: !favorites.includes(m.id),
      })
    } catch {
      /* mutate показывает ошибку */
    } finally {
      setSaving(false)
    }
  }
  const add = () => setDialog({ type: 'add' })
  const filtered = query || saved || type || subject
  return (
    <section className="lib-page">
      <div className="lib-head">
        <h1>Материалы</h1>
        <button className="lib-btn lib-primary" onClick={add}>
          <Plus size={19} />
          <span>
            Добавить<span className="lib-long"> материал</span>
          </span>
        </button>
      </div>
      <div className="lib-box">
        <div className="lib-controls">
          <label className="lib-search">
            <Search size={18} />
            <input
              aria-label="Поиск материалов"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              type="search"
              placeholder="Поиск по материалам"
            />
          </label>
          <label className="lib-choose">
            <select value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Предмет">
              <option value="">Все предметы</option>
              {allSubjects.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <ChevronDown size={16} />
          </label>
          <button className="lib-btn lib-saved" aria-pressed={saved} onClick={() => setSaved(!saved)}>
            <Bookmark size={17} fill={saved ? 'currentColor' : 'none'} />
            Избранное
          </button>
        </div>
        <div className="lib-tabs">
          {Object.entries({ '': 'Все', ...kinds }).map(([v, label]) => (
            <button key={v} aria-pressed={type === v} onClick={() => setType(v)}>
              {label}
              <span>{v ? result.filter((m) => m.type === v).length : result.length}</span>
            </button>
          ))}
        </div>
        {visible.map((m) => {
          const marked = favorites.includes(m.id)
          return (
            <article className="lib-row" key={m.id}>
              <button className="lib-open" onClick={() => setDialog({ type: 'open', id: m.id })}>
                <FileIcon name={m.filename} />
                <span className="lib-label">
                  <strong>{m.title}</strong>
                  <small>
                    {m.subject} · {kinds[m.type]}
                  </small>
                  <small className="lib-mobile">
                    {extension(m.filename).toUpperCase()} · {sizeOf(m.size)} · {dateOf(m.createdAt)}
                  </small>
                </span>
                <span className="lib-format">
                  {extension(m.filename).toUpperCase()}
                  <small>{sizeOf(m.size)}</small>
                </span>
                <span className="lib-author">
                  {m.author}
                  <small>{dateOf(m.createdAt)}</small>
                </span>
              </button>
              <button
                className="lib-square"
                aria-label={(marked ? 'Убрать из избранного ' : 'В избранное ') + m.title}
                aria-pressed={marked}
                disabled={saving}
                onClick={() => toggle(m)}
              >
                <Bookmark size={18} fill={marked ? 'currentColor' : 'none'} />
              </button>
              <DownloadFile m={m} />
            </article>
          )
        })}
        {!visible.length && (
          <div className="lib-empty">
            <FolderOpen size={36} />
            <strong>
              {saved && !favorites.length
                ? 'В избранном пока пусто'
                : filtered
                  ? 'Материалы не найдены'
                  : 'Пока нет материалов'}
            </strong>
            <p>
              {saved && !favorites.length
                ? 'Сохраняйте нужные файлы кнопкой закладки.'
                : filtered
                  ? 'Измените запрос или выберите другой раздел.'
                  : 'Добавьте первый файл.'}
            </p>
            <button className="lib-btn" onClick={filtered ? clearFilters : add}>
              {filtered ? 'Сбросить фильтры' : 'Добавить материал'}
            </button>
          </div>
        )}
      </div>
      {dialog?.type === 'add' && (
        <Upload
          subjects={allSubjects}
          initialSubject={dialog.subject || subject}
          initialType={type}
          onUploaded={(course, section) => {
            setDialog(null)
            setSaved(false)
            setQuery('')
            if (subject || dialog.subject) setSubject(course)
            if (type) setType(section)
          }}
          onClose={() => setDialog(null)}
          mutate={mutate}
          toast={toast}
        />
      )}
      {active && (
        <Preview m={active} user={user} onClose={() => setDialog(null)} mutate={mutate} toast={toast} />
      )}
    </section>
  )
}
