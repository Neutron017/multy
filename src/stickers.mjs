export const pack = {
  pass: { name: 'Зачёт!', effect: 'confetti', sound: 'win' },
  rush: { name: 'Уже бегу', effect: 'flight', sound: 'boost' },
  sleep: { name: 'Ещё 5 минут', effect: 'sleep', sound: 'snore' },
  love: { name: 'Спасибо!', effect: 'hearts', sound: 'chime' },
  code: { name: 'Работает!', effect: 'pulse', sound: 'pixel' },
  shock: { name: 'Дедлайн?!', effect: 'shake', sound: 'alert' },
}
export const effects = {
  confetti: 'Конфетти',
  flight: 'Взлёт',
  sleep: 'Сон',
  hearts: 'Сердечки',
  pulse: 'Пульс',
  shake: 'Тряска',
}
export const sounds = {
  win: 'Фанфары',
  boost: 'Взлёт',
  snore: 'Сон',
  chime: 'Колокольчики',
  pixel: 'Аркада',
  alert: 'Тревога',
  silent: 'Без звука',
}
export const bigEffect = (effect) => ['confetti', 'flight', 'hearts'].includes(effect)
export const sampleRate = 16000
export const maxSeconds = 5
