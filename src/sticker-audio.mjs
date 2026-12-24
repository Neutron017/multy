import { sampleRate, maxSeconds } from './stickers.mjs'

let context
function engine() {
  const Audio = window.AudioContext || window.webkitAudioContext
  if (!context || context.state === 'closed') context = new Audio()
  return context
}

// Keep just five seconds of mono PCM. Never upload the original audio file.
export async function makeClip(file) {
  if (file.size > 12 * 1024 * 1024) throw Error('Выберите звук до 12 МБ')
  const decoded = await engine().decodeAudioData(await file.arrayBuffer())
  const count = Math.floor(Math.min(maxSeconds, decoded.duration) * sampleRate)
  if (!count) throw Error('Пустой звук')
  const offline = new OfflineAudioContext(1, count, sampleRate)
  const src = offline.createBufferSource()
  src.buffer = decoded
  src.connect(offline.destination)
  src.start()
  const wave = (await offline.startRendering()).getChannelData(0)
  return new Int16Array(wave.map((x) => Math.max(-1, Math.min(x, 1)) * 32767))
}

const notes = {
  win: [523, 659, 784, 1047, 0, 784, 1047],
  boost: [165, 247, 330, 494, 660, 988],
  snore: [294, 247, 196, 0, 147, 196],
  chime: [784, 1175, 988, 1568],
  pixel: [330, 494, 659, 0, 988, 1318],
  alert: [698, 466, 698, 466, 349],
}
export async function playSound(item, signal) {
  if (item.sound === 'silent') return 0
  const ctx = engine()
  await ctx.resume()
  if (signal.aborted) return 0
  const out = ctx.createGain()
  out.gain.value = 0.5
  out.connect(ctx.destination)
  const sources = []
  signal.addEventListener(
    'abort',
    () => {
      for (const src of sources) src.stop()
      out.disconnect()
    },
    { once: true },
  )
  if (item.sound === 'custom') {
    let pcm = item.pcm
    if (!pcm) {
      const r = await fetch('/api/stickers/' + item.id + '/audio', { signal })
      if (!r.ok) throw Error()
      pcm = new Int16Array(await r.arrayBuffer())
    }
    if (signal.aborted) return 0
    const player = ctx.createBufferSource()
    player.buffer = ctx.createBuffer(1, pcm.length, sampleRate)
    player.buffer.copyToChannel(
      Float32Array.from(pcm, (x) => x / 32768),
      0,
    )
    player.connect(out)
    sources.push(player)
    player.start()
    return pcm.length / sampleRate
  }
  const speed = item.sound === 'snore' ? 0.27 : 0.13
  notes[item.sound].forEach((freq, i) => {
    if (!freq) return
    const t = ctx.currentTime + speed * i
    const tone = ctx.createOscillator(),
      gain = ctx.createGain()
    tone.type = ['pixel', 'win', 'boost'].includes(item.sound) ? 'triangle' : 'sine'
    tone.frequency.setValueAtTime(freq, t)
    if (item.sound === 'boost') tone.frequency.exponentialRampToValueAtTime(freq * 1.6, t + 0.18)
    if (item.sound === 'snore') tone.frequency.exponentialRampToValueAtTime(freq * 0.65, t + 0.32)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.22, t + 0.014)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + speed * 2.6)
    tone.connect(gain).connect(out)
    tone.start(t)
    tone.stop(t + speed * 2.7)
    sources.push(tone)
  })
  return speed * (notes[item.sound].length + 2)
}
