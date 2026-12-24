// Server-only handling of media from a specific, authenticated room.
import { check } from '../server-shared.mjs'
import { mediaLimit, acceptMedia } from './chat-options.mjs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export async function attachment(file) {
  check(file instanceof File && file.size > 0 && file.size <= mediaLimit, 'Выберите файл до 30 МБ')
  const type = file.type.split(';')[0].trim().toLowerCase()
  const bytes = Buffer.from(await file.arrayBuffer())
  check(
    acceptMedia.split(',').includes(type) || ['audio/mp4', 'audio/webm', 'audio/ogg'].includes(type),
    'Этот формат не поддерживается',
    415,
  )
  if (type.startsWith('image/')) {
    const { default: sharp } = await import('sharp')
    try {
      const input = sharp(bytes, { limitInputPixels: 55_000_000 })
      check(['jpeg', 'webp', 'png'].includes((await input.metadata()).format))
      const photo = await input
        .rotate()
        .resize(2560, 2560, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 89 })
        .toBuffer()
      return { kind: 'photo', type: 'image/webp', bytes: photo }
    } catch {
      check(false, 'Не удалось обработать фото', 415)
    }
  }
  const header = bytes.subarray(0, 4096)
  const valid = type.endsWith('/webm')
    ? header.subarray(0, 4).toString('hex') === '1a45dfa3' && header.includes('webm')
    : type === 'audio/ogg'
      ? header.toString('ascii', 0, 4) === 'OggS' && header.includes('OpusHead')
      : header.toString('ascii', 4, 8) === 'ftyp' &&
        /^(isom|iso[2-9]|mp4[12]|qt  |M4[AV] |avc1|dash|MSNV)/.test(header.toString('ascii', 8, 12))
  check(valid, 'Не удалось распознать формат записи', 415)
  return { kind: type.startsWith('audio/') ? 'voice' : 'video', type, bytes }
}

export async function sendAttachment(req, res, get, room, id) {
  const file = get(
    `SELECT a.type,length(a.bytes) AS size FROM chat_media a
    JOIN messages m ON m.id=a.mid WHERE m.room=? AND a.mid=?`,
    room,
    id,
  )
  check(file, 'Вложение не найдено', 404)
  const { size, type } = file
  let start = 0,
    end = size - 1
  const range = req.headers.range
  res.setHeader('Accept-Ranges', 'bytes')
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (match) {
      start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
      if (match[1] && match[2]) end = Math.min(end, Number(match[2]))
    }
    if (!match || start > end) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size })
      return res.end()
    }
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  }
  res.writeHead(range ? 206 : 200, {
    'Content-Type': type,
    'Content-Length': end - start + 1,
    'Content-Disposition': 'inline',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  })
  if (req.method === 'HEAD') return res.end()
  // Bound memory even on a full download. SQLite substr uses one-based offsets.
  function* stream() {
    for (let offset = start; offset <= end; offset += 262144) {
      yield get(
        'SELECT substr(bytes,?,?) AS chunk FROM chat_media WHERE mid=?',
        offset + 1,
        Math.min(262144, end - offset + 1),
        id,
      ).chunk
    }
  }
  await pipeline(Readable.from(stream(), { objectMode: false }), res)
}
