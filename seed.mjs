import materials from './seedMaterials.mjs'
import { subjects as sub, shift, keyDay } from './src/model.mjs'
const now = new Date(),
  date = (n) => keyDay(shift(new Date(+now + 3 * 3600000), n)),
  stamp = (n) => new Date(+now - 3600000 * n).toISOString()
export default {
  materials: materials.map((m, i) => ({
    ...m,
    author: 'Староста',
    authorId: 'seed',
    createdAt: stamp([2, 4, 9, 16, 24, 28][i] || 40),
  })),
  posts: [
    {
      id: 'p1',
      kind: 'poll',
      pinned: true,
      title: 'Опрос о качестве обучения',
      body: 'Пройдите опрос до конца недели. Учебный пример. Кнопка ведёт на главную страницу ИСУ.',
      due: date(1),
      url: 'https://isu.gstou.ru/',
    },
    {
      id: 'p2',
      kind: 'task',
      title: 'Сдать самостоятельную по математике',
      body: 'Оформите решение и подготовьтесь к защите. Задание ищите в материалах по предмету.',
      subject: sub[1],
      due: date(3),
    },
    {
      id: 'p3',
      kind: 'notice',
      title: 'Новые лекции по программированию',
      body: 'Конспекты уже в разделе «Материалы». Добавьте их в избранное, чтобы повторить перед парой.',
      subject: sub[0],
    },
    {
      id: 'p4',
      kind: 'task',
      title: 'Подготовиться к лабораторной',
      body: 'Повторите управление процессами и потоками.',
      subject: sub[2],
      due: date(6),
    },
  ].map((p, i) => ({ ...p, author: 'Староста', authorId: 'seed', createdAt: stamp([1, 3, 20, 25][i]) })),
  scores: Object.fromEntries(
    [
      [42, 90],
      [34, 80],
      [49, 94],
      [37, 83],
      [27, 75],
      [39, 88],
      [32, 86],
      [23, 79],
      [41, 98],
      [36, 82],
    ].map(([base, att], i) => [
      sub[i],
      {
        base,
        att,
        goal: 80,
        example: true,
        details: {
          current1: 5,
          exam1: 10,
          current2: 5,
          exam2: Math.min(15, base - 23),
          work: 3 + Math.max(0, base - 38),
          extra: 0,
          bonus: 0,
        },
      },
    ]),
  ),
}
