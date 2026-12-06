import { test, eq, ok } from './harness'
import {
  MAX_TV_SONGLIST_HISTORY,
  appendSonglistHistory,
  hasSonglistHistory,
  normalizeSonglistHistory,
  removeSonglistHistory,
  songlistHistoryKey,
  type TVSonglistHistoryItem,
} from '../src/core/tvSonglistHistoryLogic'

const item = (
  id: string,
  source = 'kw',
  name = `歌单${id}`,
  playedAt = 1,
): TVSonglistHistoryItem => ({ id, source, name, playedAt })

test('历史歌单（P6）：唯一键必须带 source，同 id 不同平台是两个歌单', () => {
  eq(songlistHistoryKey({ id: '1', source: 'kw' }), 'kw__1')
  eq(songlistHistoryKey({ id: '1', source: 'tx' }), 'tx__1')
  ok(songlistHistoryKey({ id: '1', source: 'kw' }) !== songlistHistoryKey({ id: '1', source: 'tx' }))
})

test('历史歌单（P6）：归一化剔除非法条目（缺 id / 缺 source / 非对象）', () => {
  const raw = [
    { id: '1', source: 'kw', name: 'ok', playedAt: 3 },
    { id: '', source: 'kw', name: '缺id' },
    { id: '2', name: '缺source' },
    null,
    'string',
    42,
    { id: '3', source: 'wy', name: '  ', playedAt: 1 },
  ]
  const list = normalizeSonglistHistory(raw)
  eq(list.length, 2)
  eq(list[0].id, '1')
  eq(list[1].id, '3')
  eq(list[1].name, '未知歌单', '空名字要兜底成「未知歌单」，不能留空串')
})

test('历史歌单（P6）：归一化按 key 去重，保留先出现的那条', () => {
  const list = normalizeSonglistHistory([
    { id: '1', source: 'kw', name: '新版', playedAt: 5 },
    { id: '1', source: 'kw', name: '旧版', playedAt: 1 },
  ])
  eq(list.length, 1)
  eq(list[0].name, '新版')
})

test('历史歌单（P6）：归一化按 playedAt 倒序（最新在前）', () => {
  const list = normalizeSonglistHistory([
    { id: 'a', source: 'kw', name: 'a', playedAt: 1 },
    { id: 'b', source: 'kw', name: 'b', playedAt: 9 },
    { id: 'c', source: 'kw', name: 'c', playedAt: 5 },
  ])
  eq(list.map(i => i.id), ['b', 'c', 'a'])
})

test('历史歌单（P6）：playedAt 全为 0 时保持原顺序，不拿 0 排序打乱', () => {
  const list = normalizeSonglistHistory([
    { id: 'a', source: 'kw', name: 'a' },
    { id: 'b', source: 'kw', name: 'b' },
  ])
  eq(list.map(i => i.id), ['a', 'b'])
})

test('历史歌单（P6）：超上限截断到 20 条', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: String(i), source: 'kw', name: `n${i}`, playedAt: 100 - i }))
  const list = normalizeSonglistHistory(many)
  eq(list.length, MAX_TV_SONGLIST_HISTORY)
  eq(list[0].id, '0', '截断保留的是最新（playedAt 最大）的前 20 条')
})

test('历史歌单（P6）：记录一次播放 → 置顶', () => {
  const prev = [item('a', 'kw', 'a', 1), item('b', 'kw', 'b', 2)]
  const next = appendSonglistHistory(prev, { id: 'a', source: 'kw', name: 'a' }, 99)
  eq(next.map(i => i.id), ['a', 'b'])
  eq(next[0].playedAt, 99)
})

test('历史歌单（P6）：重播同一歌单不会产生重复条目', () => {
  let list: TVSonglistHistoryItem[] = []
  for (let i = 0; i < 5; i++) list = appendSonglistHistory(list, { id: 'same', source: 'kw', name: 'same' }, 10 + i)
  eq(list.length, 1)
  eq(list[0].playedAt, 14)
})

test('历史歌单（P6）：非法 id/source 的记录被忽略，不污染列表', () => {
  const prev = [item('a', 'kw', 'a', 1)]
  eq(appendSonglistHistory(prev, { id: '', source: 'kw', name: 'x' }, 2).length, 1)
  eq(appendSonglistHistory(prev, { id: 'b', source: '', name: 'x' }, 2).length, 1)
})

test('历史歌单（P6）：记录时带的封面/作者会被保留（卡片免二次取图）', () => {
  const next = appendSonglistHistory([], {
    id: 'x',
    source: 'wy',
    name: '某歌单',
    author: '某作者',
    cover: 'https://img/x.jpg',
    playCount: '12.3万',
  }, 7)
  eq(next.length, 1)
  eq(next[0].author, '某作者')
  eq(next[0].cover, 'https://img/x.jpg')
  eq(next[0].playCount, '12.3万')
})

test('历史歌单（P6）：移除按 key 走，不影响同 id 的其他平台歌单', () => {
  const prev = [item('1', 'kw', 'KW 版'), item('1', 'tx', 'TX 版')]
  const next = removeSonglistHistory(prev, { id: '1', source: 'kw' })
  eq(next.length, 1)
  eq(next[0].source, 'tx')
})

test('历史歌单（P6）：移除不存在的 key 是空操作', () => {
  const prev = [item('1', 'kw')]
  eq(removeSonglistHistory(prev, { id: 'zzz', source: 'kw' }).map(i => i.id), ['1'])
})

test('历史歌单（P6）：hasSonglistHistory 按 key 精确匹配', () => {
  const prev = [item('1', 'kw')]
  ok(hasSonglistHistory(prev, { id: '1', source: 'kw' }))
  ok(!hasSonglistHistory(prev, { id: '1', source: 'tx' }), '同 id 不同平台不算已收录')
  ok(!hasSonglistHistory(prev, { id: '2', source: 'kw' }))
})

test('历史歌单（P6）：空输入/非数组/limit=0 全部安全返回空', () => {
  eq(normalizeSonglistHistory(null), [])
  eq(normalizeSonglistHistory(undefined), [])
  eq(normalizeSonglistHistory('x'), [])
  eq(normalizeSonglistHistory([item('1', 'kw')], 0), [])
})
