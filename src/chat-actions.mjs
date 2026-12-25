import { check } from '../server-shared.mjs'

export function migrateChat(db, columns) {
  for (const [name, type] of [
    ['edited', 'INTEGER'],
    ['forwardedFrom', 'TEXT'],
    ['parentDeleted', 'INTEGER'],
  ]) {
    if (!columns.some((c) => c.name === name)) db.exec('ALTER TABLE messages ADD COLUMN ' + name + ' ' + type)
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS message_replies ON messages(replyTo);
    CREATE TABLE IF NOT EXISTS chat_pins(
      id INTEGER PRIMARY KEY AUTOINCREMENT, mid INTEGER UNIQUE REFERENCES messages(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS chat_updates(
      revision INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, mid INTEGER NOT NULL,
      UNIQUE(room,mid)
    );
    CREATE INDEX IF NOT EXISTS room_updates ON chat_updates(room,revision);
  `)
}

export function chatRoom(get, uid, peer) {
  check(
    typeof peer === 'string' &&
      peer &&
      (peer === 'group' || (peer !== uid && get('SELECT id FROM users WHERE id=?', peer))),
    'Чат не найден',
    404,
  )
  return peer === 'group' ? 'group' : [uid, peer].sort().join(':')
}

// The source room always comes from the authenticated request, never the payload.
export function changeMessage({ get, run, checkSpace, room, user, canPin, action, mid, data }) {
  check(Number.isSafeInteger(mid) && mid > 0)
  const source = get(
    `SELECT m.*,u.name,a.kind,length(a.bytes) AS size FROM messages m
    JOIN users u ON u.id=m.sender LEFT JOIN chat_media a ON m.id=a.mid
    WHERE m.room=? AND m.id=?`,
    room,
    mid,
  )
  check(source, 'Сообщение не найдено', 404)
  if (action === 'pin') {
    check(canPin, 'Закреплять сообщения в группе могут староста и администратор', 403)
    check(typeof data.pinned === 'boolean')
    if (data.pinned) run('INSERT OR IGNORE INTO chat_pins(mid) VALUES(?)', mid)
    else run('DELETE FROM chat_pins WHERE mid=?', mid)
    return
  }
  if (action === 'edit' || action === 'delete')
    check(source.sender === user.id, 'Можно менять только свои сообщения', 403)
  if (data.version !== undefined)
    check(data.version === source.edited, 'Сообщение изменилось. Откройте его заново.', 409)
  if (action === 'forward') {
    const destination = chatRoom(get, user.id, data.peer)
    check(destination !== room, 'Выберите другой чат')
    if (source.size) checkSpace(source.size)
    // Copy content without the private quote, room, reactions or an attachment URL.
    const copy = run(
      `INSERT INTO messages(room,sender,content,created,sticker,forwardedFrom)
      VALUES(?,?,?,?,?,?)`,
      destination,
      user.id,
      source.content,
      Date.now(),
      source.sticker,
      source.forwardedFrom || source.name,
    )
    if (source.size)
      run(
        'INSERT INTO chat_media(mid,kind,type,bytes) SELECT ?,kind,type,bytes FROM chat_media WHERE mid=?',
        copy.lastInsertRowid,
        mid,
      )
    return
  }
  if (action === 'edit') {
    check(!source.sticker && !source.forwardedFrom, 'Этот тип сообщения нельзя изменить', 403)
    check(
      typeof data.text === 'string' && data.text.length <= 3000 && (source.kind || data.text.trim()),
      'Введите до 3000 символов',
    )
    if (data.text.trim() === source.content) return
    run(
      'UPDATE messages SET content=?,edited=? WHERE id=?',
      data.text.trim(),
      Math.max(Date.now(), (source.edited || 0) + 1),
      mid,
    )
  } else {
    check(action === 'delete')
    run('UPDATE messages SET replyTo=NULL,parentDeleted=1 WHERE replyTo=?', mid)
    run('DELETE FROM messages WHERE id=?', mid)
    if (source.sticker)
      run(
        'DELETE FROM stickers WHERE id=? AND removed=1 AND NOT EXISTS(SELECT 1 FROM messages WHERE sticker=?)',
        source.sticker,
        source.sticker,
      )
  }
  // One marker per changed message, with neither deleted text nor previous versions.
  run('INSERT OR REPLACE INTO chat_updates(room,mid) VALUES(?,?)', room, mid)
}

export function chatStatus({ get, all, room, after, canPin }) {
  const revision = get('SELECT coalesce(max(revision),0) AS rev FROM chat_updates WHERE room=?', room).rev
  const changes =
    Number.isSafeInteger(after) && after >= 0 && after < revision
      ? all(
          `
    SELECT c.mid,m.content,m.edited FROM chat_updates c
    LEFT JOIN messages m ON m.id=c.mid AND m.room=c.room
    WHERE c.room=? AND c.revision>? ORDER BY c.revision`,
          room,
          after,
        )
      : []
  const pins = all(
    `SELECT m.id,u.name,substr(m.content,1,100) AS content,a.kind AS media
     FROM chat_pins p JOIN messages m ON m.id=p.mid JOIN users u ON u.id=m.sender
     LEFT JOIN chat_media a ON a.mid=m.id WHERE m.room=? ORDER BY p.id DESC`,
    room,
  )
  return { revision, changes, canPin, pins }
}
