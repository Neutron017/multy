import React, { useEffect, useState } from 'react'
import {
  ChevronRight,
  Upload,
  BookOpen,
  GraduationCap,
  ChevronDown,
  RefreshCw,
  Pencil,
  ShieldCheck,
} from 'lucide-react'
import { savedAt, subjects as standard, score, clean, fmt } from './model.mjs'
import { parseBRS, labels } from './brs.mjs'
import './scores.css'

const keys = Object.keys(labels)
const groups = [
  ['1-я атт.', ['current1', 'exam1']],
  ['2-я атт.', ['current2', 'exam2']],
  ['Другое', ['work', 'extra', 'bonus']],
]
const hasValue = (x) => x !== '' && x != null
const detailValue = (x) => (hasValue(x) ? +x : null)
const sum = (parts, selection = keys) => {
  const values = selection.map((k) => parts?.[k]).filter(hasValue)
  return values.length ? clean(values.reduce((a, n) => a + Number(n), 0)) : null
}
const display = (n) => (hasValue(n) ? fmt(n) : '—')

function Summary({ details }) {
  if (!details) return null
  return (
    <span className="brs-summary">
      {groups.map(([label, selection]) => (
        <span key={label}>
          {label}
          <b>{display(sum(details, selection))}</b>
        </span>
      ))}
    </span>
  )
}

function Source({ data }) {
  if (data?.example) return <span className="badge orange">Пример</span>
  return data?.source === 'isu' ? (
    <span className="badge teal">
      <ShieldCheck size={15} />
      Обновлено{' '}
    </span>
  ) : (
    <span className="badge blue">Личный расчёт</span>
  )
}

export default function Scores({ subjects, state, mutate, toast, action, clearAction, components, show }) {
  const { Icon, Link, Dialog, Meter } = components
  const [expanded, expand] = useState(null)
  const [subject, pick] = useState(action?.subject)
  const [importing, open] = useState(false)
  const [raw, text] = useState('')
  const [busy, wait] = useState(false)
  const [err, fail] = useState('')
  useEffect(() => {
    if (action) {
      pick(action.subject)
      clearAction()
    }
  }, [action])
  const courses = [...new Set([...subjects, ...Object.keys(state.scores)])]
  const rows = parseBRS(raw, courses)
  const ready = rows.filter((s) => s.att != null)
  function close() {
    pick(null)
    open(false)
    text('')
    fail('')
  }
  async function store(list) {
    wait(true)
    fail('')
    let saved = 0
    try {
      for (const { subject, ...s } of list) {
        await mutate('/api/scores/' + encodeURIComponent(subject), 'PUT', {
          goal: state.scores[subject]?.goal ?? 80,
          ...s,
        })
        saved++
      }
      toast('Баллы сохранены')
      close()
    } catch (e) {
      fail((saved ? 'Сохранено предметов: ' + saved + '. ' : '') + e.message)
    } finally {
      wait(false)
    }
  }
  const exam = [9, 5, 3, 1, 2].map((i) => standard[i])
  const credit = [6, 8, 0, 4, 7].map((i) => standard[i])
  const blocks = [
    ['Экзамен', exam, GraduationCap],
    ['Зачёт', credit, BookOpen],
    ['Другие предметы', courses.filter((s) => !standard.includes(s)), BookOpen],
  ]
  const graded = subjects.map((s) => state.scores[s]).filter(Boolean)
  const average =
    graded.length === subjects.length && graded.length
      ? fmt(graded.reduce((n, x) => n + score(x), 0) / graded.length)
      : '—'
  return (
    <section className="brs-page">
      <div className="row gap head">
        <h1>Мои баллы</h1>
        <div className="grade-actions">
          <button className="inline" onClick={() => open(true)}>
            <Upload size={16} />
            Импорт
          </button>
          {show && state.sync && (
            <button className="secondary" onClick={() => show('profile')}>
              <RefreshCw size={16} />
              Обновление
            </button>
          )}
        </div>
      </div>
      <div className="grade-stats">
        <div>
          <small>Средний балл</small>
          <strong>{average}</strong>
        </div>
        <div>
          <small>За посещение</small>
          <strong>
            {graded.length
              ? fmt(graded.reduce((n, x) => n + x.att * 0.35, 0) / graded.length) + ' / 35'
              : '—'}
          </strong>
        </div>
        <div>
          <small>Предметы</small>
          <strong>
            {graded.length} / {subjects.length}
          </strong>
        </div>
        <span>
          {state.sync?.busy ? (
            <span className="loading-mark" role="status">
              Обновляем баллы
            </span>
          ) : state.demo ? (
            'Пример расчёта'
          ) : (
            state.sync?.error ||
            (state.sync?.last
              ? 'Обновлено ' + savedAt(state.sync.last)
              : 'В итог входит до 35 баллов за посещение')
          )}
        </span>
      </div>
      <div className="grade-columns">
        {blocks.map(([label, group, Symbol], idx) => {
          const items = group.filter((s) => courses.includes(s))
          if (!items.length) return null
          return (
            <section className={'grade-panel panel-' + idx} key={label}>
              <h2>
                <Symbol size={23} />
                {label}
                <span>{items.length}</span>
              </h2>
              {items.map((s) => {
                const data = state.scores[s],
                  n = data ? score(data) : null,
                  active = expanded === s
                return (
                  <article key={s}>
                    <button
                      className="grade-line"
                      aria-expanded={active}
                      onClick={() => expand(active ? null : s)}
                    >
                      <span>
                        <b>{s}</b>
                        {data && (
                          <small>
                            БРС {fmt(data.base)} <em>+</em> посещение {fmt(data.att * 0.35)}
                          </small>
                        )}
                      </span>
                      <span className="grade-dial" style={{ '--arc': Math.min(100, n || 0) + '%' }}>
                        {display(n)}
                      </span>
                      <ChevronDown size={16} />
                    </button>
                    {active && (
                      <div className="grade-fold">
                        {data && (
                          <>
                            <div className="row">
                              <span>Посещаемость</span>
                              <b>{fmt(data.att * 0.35)} / 35</b>
                            </div>
                            {data.details && (
                              <>
                                <Summary details={data.details} />
                                {keys
                                  .filter((k) => hasValue(data.details[k]))
                                  .map((k) => (
                                    <div className="row" key={k}>
                                      <span>{labels[k]}</span>
                                      <b>{fmt(data.details[k])}</b>
                                    </div>
                                  ))}
                              </>
                            )}
                            <div className="row">
                              <b>Итого</b>
                              <b>{fmt(n)} б.</b>
                            </div>
                          </>
                        )}
                        <button className="inline" onClick={() => pick(s)}>
                          {data ? 'Подробнее и цель' : 'Ввести баллы'}
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    )}
                  </article>
                )
              })}
            </section>
          )
        })}
      </div>
      {subject && (
        <Calc
          key={subject}
          subject={subject}
          current={state.scores[subject]}
          save={store}
          busy={busy}
          err={err}
          close={() => !busy && close()}
          components={components}
        />
      )}
      {importing && (
        <Dialog title="Импорт из БРС" close={() => !busy && close()}>
          <p>
            Вставьте текст страницы с раскрытыми предметами. После сохранения на сервер уйдут только названия
            и числа.
          </p>
          <textarea
            className="wide"
            rows="4"
            placeholder={'Математика\n32\nПосещение\n80%'}
            aria-label="Скопированный текст БРС"
            disabled={busy}
            value={raw}
            onChange={(e) => {
              text(e.target.value)
              fail('')
            }}
          />
          {raw && !rows.length && (
            <p>Предметы не найдены. Скопируйте название и общую сумму вместе с деталями.</p>
          )}
          {rows.map((r) => (
            <div className="brs-import" key={r.subject}>
              <b>{r.subject}</b>
              <small>
                {r.att === null
                  ? 'Добавьте процент посещения'
                  : 'БРС ' +
                    fmt(r.base) +
                    ' + посещение ' +
                    fmt(r.att * 0.35) +
                    ' = ' +
                    fmt(score(r)) +
                    ' б.'}
              </small>
              <Summary details={r.details} />
            </div>
          ))}
          <p className="brs-warning">Новые значения заменят личный расчёт. </p>
          {err && <p role="alert">{err}</p>}
          <button disabled={!ready.length || busy} className="primary" onClick={() => store(ready)}>
            {busy ? 'Сохранение…' : 'Обновить баллы (' + ready.length + ')'}
          </button>
        </Dialog>
      )}
    </section>
  )
}

function Calc({ subject, current, save, busy, err, close, components }) {
  const { Link, Dialog } = components
  const [editing, edit] = useState(!current)
  const [v, set] = useState({
    base: current?.base ?? '',
    att: current?.att ?? '',
    goal: current?.goal ?? 80,
  })
  const [parts, change] = useState(current?.details ?? {})
  const total = sum(parts)
  const ok = hasValue(v.base) && hasValue(v.att)
  const n = score(v)
  const details = !editing
    ? current?.details
    : total == null
      ? undefined
      : Object.fromEntries(keys.map((k) => [k, detailValue(parts[k])]))
  const changed =
    current &&
    (+v.base !== current.base ||
      +v.att !== current.att ||
      keys.some((k) => detailValue(current.details?.[k]) !== detailValue(details?.[k])))
  const personal = current?.source !== 'isu' || changed
  function input(k, label, breakdown = false) {
    const obj = breakdown ? parts : v
    const update = breakdown ? change : set
    if (!editing && k !== 'goal') return <b>{display(obj[k])}</b>
    return (
      <input
        type="number"
        step="any"
        min="0"
        max={k === 'goal' ? 135 : 100}
        required={!breakdown}
        aria-label={label}
        placeholder="—"
        value={obj[k] ?? ''}
        onChange={(e) => update({ ...obj, [k]: e.target.value })}
      />
    )
  }
  function submit(e) {
    e.preventDefault()
    if (!busy) save([{ subject, base: +v.base, att: +v.att, goal: +v.goal, details }])
  }
  return (
    <Dialog title={subject} close={close}>
      <form className="fields brs-calc" onSubmit={submit}>
        <div className="brs-heading">
          <Source data={changed ? null : current} />
          {!editing && !current?.example && (
            <button type="button" className="inline" onClick={() => edit(true)}>
              <Pencil size={15} />
              Изменить
            </button>
          )}
        </div>
        {current?.source === 'isu' && !changed && current.updatedAt && (
          <small>
            Обновление баллов ·{' '}
            {new Date(current.updatedAt).toLocaleString('ru', {
              day: 'numeric',
              month: 'long',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </small>
        )}
        <div className="result" aria-live="polite">
          {ok ? (
            <>
              <span>
                БРС {fmt(v.base)} + посещение {fmt(v.att * 0.35)} из 35
              </span>
              <h2>Итого {fmt(n)} б.</h2>
              {hasValue(v.goal) &&
                (n >= v.goal ? 'Цель достигнута' : 'До цели осталось ' + fmt(v.goal - n) + ' б.')}
            </>
          ) : (
            'Введите сумму БРС и посещаемость'
          )}
        </div>
        {editing && (
          <div className="pair">
            <label>БРС без посещения{input('base', 'Сумма из БРС без посещаемости')}</label>
            <label>Посещаемость, %{input('att', 'Посещаемость, %')}</label>
          </div>
        )}
        {editing || current?.details ? (
          <div className="brs-parts">
            <b>Из чего складывается БРС</b>
            <div className="brs-table">
              <small>Аттестация</small>
              <small>Текущая</small>
              <small>Рубежная</small>
              {['1', '2'].map((period) => (
                <React.Fragment key={period}>
                  <span>{period}-я</span>
                  {['current', 'exam'].map((key) => (
                    <span key={key}>{input(key + period, labels[key + period], true)}</span>
                  ))}
                </React.Fragment>
              ))}
            </div>
            {groups[2][1].map((k) => (
              <div className="brs-item" key={k}>
                <span>{k === 'work' ? 'Самостоятельная работа (С/Р)' : labels[k]}</span>
                {input(k, labels[k], true)}
              </div>
            ))}
            {editing && total != null && (!hasValue(v.base) || total !== +v.base) && total <= 100 && (
              <button type="button" className="inline" onClick={() => set({ ...v, base: total })}>
                Взять сумму строк за БРС ({fmt(total)} б.)
              </button>
            )}
            <small>
              {total != null && hasValue(v.base) && total !== +v.base
                ? 'Сумма строк ' + fmt(total) + ' б. Для итога используем БРС ' + fmt(v.base) + ' б.'
                : editing
                  ? 'Разбивка необязательна. Пустое поле означает, что данных нет.'
                  : 'Баллы этих разделов уже входят в БРС.'}
            </small>
          </div>
        ) : (
          <small>
            Подробных данных нет. Их можно добавить вручную или перенести из раскрытого предмета в БРС.
          </small>
        )}
        {(!current?.example || editing) && (
          <label className="brs-goal">Моя цель в баллах{input('goal', 'Моя цель в баллах')}</label>
        )}
        {editing && (
          <small className="brs-warning">
            {personal
              ? 'Ручные баллы видны только вам и не влияют на рейтинг группы.'
              : 'Изменения не влияют на рейтинг.'}{' '}
          </small>
        )}
        {err && <span role="alert">{err}</span>}
        {current?.example && !editing ? (
          <button
            className="primary"
            type="button"
            onClick={() => {
              set({ base: '', att: '', goal: 80 })
              change({})
              edit(true)
            }}
          >
            Ввести свои данные
          </button>
        ) : (
          <button className="primary" disabled={busy || !ok}>
            {busy ? 'Сохранение…' : editing ? 'Сохранить' : 'Сохранить цель'}
          </button>
        )}
      </form>
    </Dialog>
  )
}
