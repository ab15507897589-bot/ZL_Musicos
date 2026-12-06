import { test, eq, ok } from './harness'
import {
  MAX_CANDIDATE_TRIES,
  buildMatcherQuery,
  resolveLyricWithDeps,
  withNormalizedExtras,
  type ResolveDeps,
} from '../src/core/lyrics/lyricResolveCore'
import { buildLyricLines } from '../src/core/lyrics/LyricParser'

const OWN = {
  lyric: '[00:10.00]a\n[00:20.00]b\n[00:30.00]c',
  tlyric: null as string | null,
}

const CAND_WITH_TRANS = {
  lyric: '[00:10.00]x\n[00:20.00]y\n[00:30.00]z',
  tlyric: '[00:10.00]甲\n[00:20.00]乙\n[00:30.00]丙',
}

const CAND_NO_TRANS = {
  lyric: '[00:10.00]x\n[00:20.00]y\n[00:30.00]z',
  tlyric: null as string | null,
}

const makeCandidate = (source: string, raw: any, rankClass = 0) => ({
  raw,
  source,
  name: 'song',
  singer: 'singer',
  albumName: '',
  durationSec: 200,
  rankClass,
})

const music = { id: 'tx_1', source: 'tx', name: 'song', singer: 'singer', interval: '03:20', meta: { albumName: 'alb' } }

const makeDeps = (overrides: Partial<ResolveDeps> = {}): ResolveDeps => ({
  fetchOwnLyric: async() => ({ ...OWN }),
  search: async() => ({ candidates: [], searchMs: 10, sourceCount: 0 }),
  fetchCandidateLyric: async() => null,
  ...overrides,
})

test('编排（P7-a）：当前音源有原文有译文 → 直接交付，不跨源', async() => {
  let searchCalled = 0
  const entry = await resolveLyricWithDeps(music, makeDeps({
    fetchOwnLyric: async() => ({ lyric: OWN.lyric, tlyric: '[00:10.00]甲\n[00:20.00]乙\n[00:30.00]丙' }),
    search: async() => { searchCalled++; return { candidates: [], searchMs: 1, sourceCount: 0 } },
  }))
  eq(entry.translationState, 'ready')
  eq(entry.diagnostics.matchedSource, 'tx')
  eq(searchCalled, 0, '有译文时不该跨源')
  ok(entry.bundle.tlyric?.includes('甲'))
})

test('编排（P7-a）：原文先回调，再补译文（网络不给展示让路）', async() => {
  const events: string[] = []
  const entry = await resolveLyricWithDeps(music, makeDeps({
    search: async() => { events.push('search'); return { candidates: [makeCandidate('wy', CAND_WITH_TRANS)], searchMs: 5, sourceCount: 1 } },
    fetchCandidateLyric: async() => { events.push('candidate'); return CAND_WITH_TRANS },
  }), {
    onLyricReady: bundle => { events.push(`ready:${bundle.tlyric ? 'with-trans' : 'lyric-only'}`) },
  })
  // 第一个回调必须是「只有原文」，之后才是搜索/取词
  eq(events[0], 'ready:lyric-only')
  ok(events.indexOf('search') > 0, '原文回调必须早于跨源搜索')
  eq(entry.translationState, 'ready')
  ok(entry.bundle.tlyric?.includes('甲'))
})

test('编排（P7-a）：当前音源无原文 → 采用候选完整包（时间轴一起换）', async() => {
  const entry = await resolveLyricWithDeps(music, makeDeps({
    fetchOwnLyric: async() => null,
    search: async() => ({ candidates: [makeCandidate('wy', CAND_WITH_TRANS)], searchMs: 5, sourceCount: 1 }),
    fetchCandidateLyric: async() => CAND_WITH_TRANS,
  }))
  eq(entry.translationState, 'ready')
  eq(entry.diagnostics.matchedSource, 'wy')
  // 文本来自候选，不是原曲目残留
  ok(entry.bundle.lyric.includes('x'))
  ok(!entry.bundle.lyric.includes('a\n'))
})

test('编排（P7-a）：候选无译文时继续尝试下一个（不命中即换）', async() => {
  const tried: string[] = []
  const entry = await resolveLyricWithDeps(music, makeDeps({
    search: async() => ({
      candidates: [
        makeCandidate('kg', CAND_NO_TRANS, 1),
        makeCandidate('kw', CAND_WITH_TRANS, 2),
        makeCandidate('mg', CAND_WITH_TRANS, 3),
      ],
      searchMs: 5,
      sourceCount: 3,
    }),
    fetchCandidateLyric: async(raw) => {
      tried.push(raw === CAND_NO_TRANS ? 'no-trans' : raw === CAND_WITH_TRANS ? 'with-trans' : '?')
      return raw
    },
  }))
  eq(entry.translationState, 'ready')
  eq(entry.diagnostics.matchedSource, 'kw', '应采用第二个带译文的候选')
  eq(tried.length, 2, '拿到译文后立即停止，不再试后面')
})

test('编排（P7-a）：候选遍历有上限，避免无限打网络', async() => {
  let fetchCount = 0
  const many = Array.from({ length: 10 }, (_, i) => makeCandidate(`s${i}`, { ...CAND_NO_TRANS, name: `n${i}` }, i))
  await resolveLyricWithDeps(music, makeDeps({
    search: async() => ({ candidates: many, searchMs: 1, sourceCount: 10 }),
    fetchCandidateLyric: async() => { fetchCount++; return null },
  }))
  eq(fetchCount, MAX_CANDIDATE_TRIES)
})

test('编排（P7-a）：allowCrossSource=false 时不搜网络，保留原文', async() => {
  let searchCalled = 0
  const entry = await resolveLyricWithDeps(music, makeDeps({
    search: async() => { searchCalled++; return { candidates: [], searchMs: 1, sourceCount: 0 } },
  }), { allowCrossSource: false })
  eq(searchCalled, 0)
  eq(entry.translationState, 'none')
  eq(entry.diagnostics.rejectReason, 'cross-source-disabled')
  ok(entry.bundle.lyric.includes('a'))
})

test('编排（P7-a）：needTranslation=false 不做跨源补译文', async() => {
  let searchCalled = 0
  const entry = await resolveLyricWithDeps(music, makeDeps({
    search: async() => { searchCalled++; return { candidates: [], searchMs: 1, sourceCount: 0 } },
  }), { needTranslation: false })
  eq(searchCalled, 0)
  ok(entry.bundle.lyric.includes('a'))
})

test('编排（P7-a）：负缓存命中直接返回，不重复搜索', async() => {
  let searchCalled = 0
  const entry = await resolveLyricWithDeps(music, makeDeps({
    search: async() => { searchCalled++; return { candidates: [], searchMs: 1, sourceCount: 0 } },
  }), { isNegativeCached: () => true })
  eq(searchCalled, 0)
  eq(entry.diagnostics.rejectReason, 'negative-cache')
  ok(entry.bundle.lyric.includes('a'), '原文仍然要返回')
})

test('编排（P7-a）：切歌后（isStillCurrent=false）不再回灌原文', async() => {
  const events: string[] = []
  await resolveLyricWithDeps(music, makeDeps({
    search: async() => ({ candidates: [makeCandidate('wy', CAND_WITH_TRANS)], searchMs: 1, sourceCount: 1 }),
    fetchCandidateLyric: async() => CAND_WITH_TRANS,
  }), {
    isStillCurrent: () => false,
    onLyricReady: () => { events.push('ready') },
  })
  eq(events.length, 0, '代次已失效就不能回灌')
})

test('编排（P7-a）：失败时标记负缓存，且原文仍在', async() => {
  let marked = 0
  const entry = await resolveLyricWithDeps(music, makeDeps({
    search: async() => ({ candidates: [], searchMs: 1, sourceCount: 0 }),
  }), { markNegative: () => { marked++ } })
  eq(marked, 1)
  eq(entry.translationState, 'none')
  ok(entry.bundle.lyric.includes('a'))
})

test('编排（P7-a）：原文与译文都拿不到时标 failed', async() => {
  const entry = await resolveLyricWithDeps(music, makeDeps({
    fetchOwnLyric: async() => null,
    search: async() => ({ candidates: [], searchMs: 1, sourceCount: 0 }),
  }))
  eq(entry.translationState, 'failed')
  eq(entry.bundle.lyric, '')
})

test('归一化输出（P7-a）：译文改成原文时间标签，下游才能按 key 命中', () => {
  const parsed = buildLyricLines({
    lyric: '[00:10.00]a\n[00:20.00]b',
    // 候选译文时间有 120ms 偏差
    tlyric: '[00:10.12]甲\n[00:20.06]乙',
  })
  const normalized = withNormalizedExtras({ lyric: '[00:10.00]a\n[00:20.00]b', tlyric: '[00:10.12]甲\n[00:20.06]乙' }, parsed)
  eq(normalized.lyric, '[00:10.00]a\n[00:20.00]b')
  // 时间标签被换成原文的
  eq(normalized.tlyric, '[00:10.00]甲\n[00:20.00]乙')
})

test('查询构造（P7-a）：歌名/歌手/专辑/时长/音源齐全', () => {
  eq(buildMatcherQuery(music), {
    name: 'song',
    singer: 'singer',
    albumName: 'alb',
    interval: '03:20',
    source: 'tx',
  })
  // 缺字段不崩
  const q = buildMatcherQuery({})
  eq(q.name, '')
  eq(q.source, '')
})
