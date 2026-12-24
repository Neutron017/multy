import React, { useState } from 'react'
import {
  Trophy,
  RefreshCw,
  Users,
  Settings2,
  ChartNoAxesColumn,
  ChevronRight,
  Link2,
  Unlink,
} from 'lucide-react'
import { fmt, score } from './model.mjs'
import './ranking.css'
import { Avatar, ProfileLink, surface } from './Profile'

const when = (t) =>
  new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
function demoRows(subjects, scores) {
  const total = subjects.reduce((n, s) => n + score(scores[s] || {}), 0)
  const rows = [
    ['Мадина А.', 85.45],
    ['Адам Р.', 79.2],
    ['Амина В.', 73.85],
    ['Ильяс Д.', 70.25],
    ['Студент', total / subjects.length],
    ['Саида М.', 60.8],
    ['Муса Т.', 56.4],
  ]
  return rows
    .sort((a, b) => b[1] - a[1])
    .map(([name, average], i) => ({ name, average, place: i + 1, me: name === 'Студент' }))
}
export function Ranking({ subjects, state, mutate, go, openProfile }) {
  const members = new Map(state.members?.map((m) => [m.id, m]))
  const rows = state.demo ? demoRows(subjects, state.scores) : state.ranking || []
  const me = rows.find((x) => x.me)
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState('')
  async function refreshGroup() {
    setRefreshing(true)
    try {
      const result = await mutate('/api/isu/ranking', 'POST', {})
      setNotice(result.queued ? 'Обновление запущено' : 'Рейтинг уже обновлён')
    } catch (e) {
      setNotice(e.message)
    } finally {
      setRefreshing(false)
    }
  }
  return (
    <section className="rating">
      <div className="row head gap">
        <h1>Рейтинг группы</h1>
        {state.sync?.configured && state.user.admin && (
          <button
            className="secondary"
            aria-label="Обновить рейтинг группы"
            onClick={refreshGroup}
            disabled={refreshing}
          >
            <RefreshCw size={17} /> Обновить
          </button>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      <div className="rating-grid">
        <div className="card">
          <div className="row section">
            <h2>ИСТ-25ПИШ</h2>
            {state.demo ? (
              <span className="badge orange">Пример рейтинга</span>
            ) : (
              <span className="badge blue">
                <Users size={15} />
                {rows.length}
              </span>
            )}
          </div>
          <div className="rating-row rating-label">
            <span>№</span>
            <span>Участник</span>
            <span>Средний балл</span>
          </div>
          {rows.map(({ id, name, average, place, me }, i) => {
            const member = members.get(me ? state.user.id : id)
            return (
              <div className={'rating-row' + (me ? ' rating-me' : '') + surface(member?.rankBg)} key={i}>
                <strong className={'rating-n place' + place}>{place ?? '—'}</strong>
                {member ? (
                  <ProfileLink className="rating-name" member={member} openProfile={openProfile}>
                    <b>
                      {member.name}
                      {me ? ' · Вы' : ''}
                    </b>
                  </ProfileLink>
                ) : (
                  <div className="rating-name">
                    <Avatar member={{ name: state.demo ? name : '?' }} />
                    {state.demo ? (
                      <b>{name}</b>
                    ) : (
                      <b aria-label="Имя скрыто" style={{ filter: 'blur(3px)' }}>
                        ••••••••
                      </b>
                    )}
                  </div>
                )}
                <strong>{average == null ? '—' : fmt(average)}</strong>
              </div>
            )
          })}
          {!rows.length && (
            <div className="empty">
              <Trophy size={30} />
              <b>Пока нет участников</b>
              <p>Здесь появятся участники группы.</p>{' '}
            </div>
          )}
        </div>
        <aside>
          <div className="card rating-aside">
            <h2>
              <Trophy size={21} /> Моё место
            </h2>
            {me?.place ? (
              <>
                <strong>
                  {me.place} <small>из {rows.filter((r) => r.place).length}</small>
                </strong>
                <p>Средний балл · {fmt(me.average)}</p>
              </>
            ) : (
              <p>Нет свежих данных по всем предметам. </p>
            )}
            <button className="inline" onClick={() => go('scores')}>
              <ChartNoAxesColumn size={17} /> Баллы по предметам <ChevronRight size={16} />
            </button>
          </div>
        </aside>
      </div>
    </section>
  )
}

export function SyncPanel({ state, mutate, children }) {
  const s = state.sync || {}
  const [mode, setMode] = useState(''),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [message, say] = useState('')
  const post = async (op, body = {}) => {
    if (busy) return
    wait(true)
    fail('')
    say('')
    try {
      await mutate('/api/isu/' + op, 'POST', body)
      setMode('')
      if (op === 'share') return
      say(op === 'disconnect' ? 'Привязка удалена' : 'Обновление завершено')
    } catch (e) {
      fail(e.message)
      if (op === 'refresh') await mutate().catch(() => {})
    } finally {
      wait(false)
    }
  }
  if (!s.configured) return null
  return (
    <section className="syncbox">
      {s.linked && (
        <div className="score-update">
          <div>
            <b>Баллы</b>
            {s.last && <small>{when(s.last)}</small>}
          </div>
          <button className="secondary" disabled={busy || s.busy} onClick={() => post('refresh')}>
            <RefreshCw size={16} /> Обновить
          </button>
        </div>
      )}
      {!!s.last && (
        <label className="privacy-control">
          Скрыть имя в рейтинге
          <input
            type="checkbox"
            role="switch"
            aria-description="Администратор видит имя всегда"
            checked={!s.share}
            disabled={busy}
            onChange={(e) => post('share', { enabled: !e.target.checked })}
          />
        </label>
      )}
      {s.busy && (
        <p className="loading-mark" role="status">
          Обновляем баллы
        </p>
      )}
      {s.error && <p role="alert">{s.error}</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {state.auth === 'isu' && !s.linked && !s.busy && <p>Войдите заново для обновления баллов.</p>}
      {state.auth !== 'isu' && s.configured && !s.linked && mode !== 'connect' && (
        <>
          <button className="primary" disabled={busy} onClick={() => setMode('connect')}>
            <Link2 size={17} />
            Подключить ИСУ
          </button>
        </>
      )}
      {mode === 'connect' && (
        <form
          className="fields"
          onSubmit={(e) => {
            e.preventDefault()
            const fd = new FormData(e.target)
            e.target.reset()
            post('connect', {
              login: fd.get('login'),
              password: fd.get('password'),
              consent: fd.get('consent') === 'on',
            })
          }}
        >
          <p>
            Подключайте только свой кабинет. Логин и пароль пройдут через сервер группы для входа на
            id.gstou.ru. Пароль не записывается в базу. Сервер хранит зашифрованный сеанс и оценки.
            Подключайтесь, только если доверяете владельцу VPS.
          </p>
          {location.protocol !== 'https:' ? (
            <p role="alert">Подключение доступно только по HTTPS.</p>
          ) : (
            <>
              <label>
                Логин ИСУ
                <input name="login" autoComplete="off" maxLength="100" required />
              </label>
              <label>
                Пароль ИСУ
                <input type="password" name="password" autoComplete="off" maxLength="256" required />
              </label>
              <label className="sync-check">
                <input type="checkbox" name="consent" required />
                Разрешаю хранить сеанс на сервере группы и обновлять мои баллы и расписание каждый час до
                отключения.
              </label>
              <button className="primary" disabled={busy}>
                Подключить и обновить
              </button>
            </>
          )}
          <button type="button" className="inline" disabled={busy} onClick={() => setMode('')}>
            Отмена
          </button>
        </form>
      )}
      {(children || !!s.last) && (
        <details className="account-settings">
          <summary>
            <Settings2 size={18} />
            Настройки аккаунта
          </summary>
          {children}
          {!!s.last && mode !== 'disconnect' && (
            <button className="inline" disabled={busy} onClick={() => setMode('disconnect')}>
              <Unlink size={15} />
              Отключить ИСУ
            </button>
          )}
          {mode === 'disconnect' && (
            <>
              <p>
                Удалить сеанс и полученные из ИСУ оценки с сервера группы? Участие в рейтинге прекратится.
                Ручные расчёты останутся.
              </p>
              <div className="sync-actions">
                <button className="secondary" disabled={busy} onClick={() => post('disconnect')}>
                  Отключить
                </button>
                <button disabled={busy} onClick={() => setMode('')}>
                  Отмена
                </button>
              </div>
            </>
          )}
        </details>
      )}
    </section>
  )
}
