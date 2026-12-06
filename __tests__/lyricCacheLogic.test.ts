import { test, eq, ok } from './harness'
import {
  cacheKeyOf,
  createBoundedCache,
  createGenerationTracker,
  createNegativeCache,
  hasUsableLyric,
  hasUsableRoma,
  hasUsableTranslation,
  normalizeBundle,
  resolveWithTimeout,
} from '../src/core/lyrics/lyricCacheLogic'

test('usable 判定（P7-a）：空串/空白/非字符串都不算可用', () => {
  ok(hasUsableLyric({ lyric: '[00:01.00]a' }))
  ok(!hasUsableLyric({ lyric: '' }))
  ok(!hasUsableLyric({ lyric: '   \n ' }))
  ok(!hasUsableLyric({} as any))
  ok(!hasUsableLyric(null))
  ok(!hasUsableLyric(undefined))

  ok(hasUsableTranslation({ lyric: 'x', tlyric: '[00:01.00]甲' }))
  ok(!hasUsableTranslation({ lyric: 'x', tlyric: '' }))
  ok(!hasUsableTranslation({ lyric: 'x', tlyric: null }))
  ok(!hasUsableTranslation({ lyric: 'x' }))

  ok(hasUsableRoma({ lyric: 'x', rlyric: '[00:01.00]ro' }))
  ok(!hasUsableRoma({ lyric: 'x', rlyric: '  ' }))
})

test('归一化（P7-a）：空原文返回 null，空扩展字段归一成 null', () => {
  eq(normalizeBundle(null), null)
  eq(normalizeBundle({ lyric: '' }), null)
  eq(normalizeBundle({}), null)
  const b = normalizeBundle({ lyric: '[00:01.00]a', tlyric: '  ', rlyric: '[00:01.00]r' })
  ok(!!b)
  eq(b!.tlyric, null)
  eq(b!.rlyric, '[00:01.00]r')
  eq(b!.lxlyric, null)
})

test('缓存键（P7-a）：优先用 id，缺 id 时退化为 source_songmid', () => {
  eq(cacheKeyOf({ id: 'tx_abc', source: 'tx', meta: { songId: 'abc' } }), 'tx_abc')
  eq(cacheKeyOf({ source: 'tx', meta: { songId: 'abc' } }), 'tx_abc')
  eq(cacheKeyOf({ source: 'kw', songmid: '123' }), 'kw_123')
})

test('代次（P7-a）：新代次递增，旧代次立即失效', () => {
  const tracker = createGenerationTracker()
  const g1 = tracker.begin('tx_1')
  ok(tracker.isCurrent('tx_1', g1))
  const g2 = tracker.begin('tx_1')
  ok(g2 > g1)
  ok(tracker.isCurrent('tx_1', g2))
  ok(!tracker.isCurrent('tx_1', g1), '旧代次必须失效——防止 A 歌译文写到 B')
})

test('代次（P7-a）：不同曲目互不影响，单条/全清互不串扰', () => {
  const tracker = createGenerationTracker()
  const a = tracker.begin('tx_a')
  const b = tracker.begin('wy_b')
  ok(tracker.isCurrent('tx_a', a))
  ok(tracker.isCurrent('wy_b', b))
  tracker.begin('wy_b')
  ok(tracker.isCurrent('tx_a', a), '刷新 b 不该动 a')

  tracker.invalidate('tx_a')
  ok(!tracker.isCurrent('tx_a', a))
  // 代次号是全局递增：a=1、b=2、刷新后的 b=3
  ok(tracker.isCurrent('wy_b', 3))
  ok(!tracker.isCurrent('wy_b', b), '旧的 b 代次也失效')

  tracker.invalidate()
  eq(tracker.size(), 0)
  eq(tracker.currentOf('wy_b'), 0)
})

test('有界缓存（P7-a）：超上限淘汰最旧，命中不重排', () => {
  const cache = createBoundedCache<number>(3)
  cache.set('a', 1)
  cache.set('b', 2)
  cache.set('c', 3)
  eq(cache.size(), 3)
  // 命中读不改变淘汰顺序
  eq(cache.get('a'), 1)
  cache.set('d', 4)
  eq(cache.size(), 3)
  eq(cache.has('a'), false, 'a 是最旧的，应被淘汰')
  eq(cache.has('d'), true)
  cache.delete('b')
  eq(cache.has('b'), false)
  cache.clear()
  eq(cache.size(), 0)
})

test('负缓存（P7-a）：TTL 内 fresh，过期自动清除', () => {
  const neg = createNegativeCache(1000)
  const t0 = 10_000
  neg.mark('k', t0)
  ok(neg.isFresh('k', t0 + 500))
  ok(!neg.isFresh('k', t0 + 1000), 'TTL 到点即失效')
  eq(neg.size(), 0, '过期项应被顺手删除')
  ok(!neg.isFresh('never'))
})

test('超时包装（P7-a）：按时完成返回 timedOut=false', async() => {
  const r = await resolveWithTimeout(Promise.resolve(42), 1000)
  eq(r.value, 42)
  eq(r.timedOut, false)
})

test('超时包装（P7-a）：超时返回 timedOut=true，且不影响后续', async() => {
  const r = await resolveWithTimeout(new Promise<number>(() => { /* 永不完成 */ }), 30)
  eq(r.value, null)
  eq(r.timedOut, true)
})

test('超时包装（P7-a）：抛错归一成 value=null 而不是 reject', async() => {
  const r = await resolveWithTimeout(Promise.reject(new Error('boom')), 1000)
  eq(r.value, null)
  eq(r.timedOut, false)
})
