import React, { useState } from 'react'
import {
  Trophy,
  RefreshCw,
  Users,
  GraduationCap,
  Clock3,
  Check,
  ChartNoAxesColumn,
  ChevronRight,
  Link2,
  Unlink,
} from 'lucide-react'
import { fmt, score, keyDay } from './model.mjs'
import './ranking.css'

const when = (t) =>
  new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const initials = (name) =>
  name
    .split(' ')
    .map((s) => s.slice(0, 1))
    .slice(0, 2)
    .join('')
    .toUpperCase()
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
export function Ranking({ subjects, state, show, go }) {
  const rows = state.demo ? demoRows(subjects, state.scores) : state.ranking || []
  const me = rows.find((x) => x.me),
    sync = state.sync
  return (
    <section className="rating">
      <div className="row head gap">
        <h1>Рейтинг группы</h1>
        <button className="primary" onClick={() => show('profile')}>
          <RefreshCw size={17} /> Профиль{' '}
        </button>
      </div>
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
          {rows.map(({ name, average, place, me }, i) => (
            <div className={'rating-row' + (me ? ' rating-me' : '')} key={i}>
              <strong className={'rating-n place' + place}>{place ?? '—'}</strong>
              <div className="rating-name">
                <span>{name === 'Имя скрыто' ? '?' : initials(name)}</span>
                <b>
                  {name === 'Имя скрыто' ? (
                    <span aria-label="Имя скрыто" style={{ filter: 'blur(3px)' }}>
                      ••••••••
                    </span>
                  ) : (
                    name
                  )}
                  {me ? ' · Вы' : ''}
                </b>
              </div>
              <strong>{average == null ? '—' : fmt(average)}</strong>
            </div>
          ))}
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
          <div className="card rating-aside">
            <h2>Как считаем</h2>
            <p>
              Складываем баллы по каждому предмету с учётом посещаемости и делим на число предметов (
              {subjects.length}). Нулевые результаты тоже учитываем.
            </p>
            <p>Без полных данных за последние сутки место не присваивается.</p>{' '}
          </div>
        </aside>
      </div>
    </section>
  )
}

export function SyncPanel({ state, mutate, subjects, go }) {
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
      const result = await mutate('/api/isu/' + op, 'POST', body)
      if (op === 'ranking') {
        say(
          result.queued
            ? 'Профилей добавлено в очередь — ' + result.queued + '. Баллы появятся по мере обновления.'
            : 'Нет новых профилей для обновления.',
        )
        return
      }
      setMode('')
      say(
        op === 'disconnect'
          ? 'Привязка удалена'
          : op === 'share'
            ? 'Настройка сохранена'
            : 'Обновление завершено',
      )
    } catch (e) {
      fail(e.message)
      if (op === 'refresh') await mutate().catch(() => {})
    } finally {
      wait(false)
    }
  }
  const today = s.today?.date === keyDay(new Date()) ? s.today.lessons : null
  return (
    <section className="syncbox">
      <div className="row gap">
        <h3>Баллы</h3>{' '}
        {s.linked && (
          <span className="badge teal">
            <Check size={14} />
            Подключено
          </span>
        )}
      </div>
      {!s.configured && (
        <p>
          {state.demo
            ? 'В демо можно проверить расчёты и импорт текста. Автообновление доступно на сервере группы.'
            : 'Автообновление недоступно. Администратору нужно настроить сервер и ключ шифрования.'}
        </p>
      )}
      {s.last && (
        <>
          <p>
            Обновлено {when(s.last)} · {s.count} из {subjects.length} предметов
          </p>
          {s.due && !s.busy && (
            <p>
              <Clock3 size={15} /> Следующее обновление около {when(s.due)}
            </p>
          )}
        </>
      )}
      {s.busy && (
        <p className="loading-mark" role="status">
          Обновляем баллы
        </p>
      )}
      {s.error && <p role="alert">{s.error}</p>}
      {state.auth === 'isu' && !s.linked && (
        <p>Для обновления баллов выйдите из профиля и выберите «Войти через ИСУ».</p>
      )}
      {state.auth !== 'isu' && s.configured && !s.linked && mode !== 'connect' && (
        <>
          <p>
            Получайте баллы, разбивку по аттестациям и посещаемость каждый час. Можно запросить обновление
            вручную.
          </p>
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
      {s.linked && (
        <button className="primary" disabled={busy || s.busy} onClick={() => post('refresh')}>
          <RefreshCw size={17} />
          Обновить сейчас
        </button>
      )}
      {busy && <p role="status">Обрабатываем запрос…</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {today && (
        <details>
          <summary>Сегодня</summary>{' '}
          {today.map((l, i) => (
            <p key={i}>
              {l.slot}. {l.subject} · {l.type} {l.room}
            </p>
          ))}
        </details>
      )}
      {s.last && (
        <label className="sync-check">
          <input
            type="checkbox"
            checked={!s.share}
            disabled={busy}
            onChange={(e) => post('share', { enabled: !e.target.checked })}
          />
          Скрыть имя в рейтинге от всех, кроме администратора{' '}
        </label>
      )}
      {s.configured && state.user.admin && (
        <>
          <button className="secondary" disabled={busy} onClick={() => post('ranking')}>
            <RefreshCw size={17} />
            Обновить рейтинг группы
          </button>
          <small>Обновление доступно раз в 10 минут. </small>
        </>
      )}
      <div className="sync-actions">
        <button className="inline" onClick={() => go('ranking')}>
          <Trophy size={16} />
          Рейтинг
        </button>
        <button className="inline" onClick={() => go('scores')}>
          <GraduationCap size={17} />
          Мои баллы
        </button>
      </div>
      {s.last && mode !== 'disconnect' && (
        <button className="inline" disabled={busy} onClick={() => setMode('disconnect')}>
          <Unlink size={15} />
          Отключить ИСУ
        </button>
      )}
      {mode === 'disconnect' && (
        <>
          <p>
            Удалить сеанс и полученные из ИСУ оценки с сервера группы? Участие в рейтинге прекратится. Ручные
            расчёты останутся.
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
    </section>
  )
}
