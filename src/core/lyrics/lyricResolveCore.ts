/**
 * 歌词解析编排核心（P7-a / v1.9.35）—— **纯逻辑，依赖全部注入**
 *
 * 这里是从 LyricResolver.ts 抽出的决策与流程，签名只接收「取词函数」与「搜索函数」，
 * 不 import musicSdk / httpFetch / React Native，因此单元测试能直接跑真实生产代码，
 * 而不是复制一段算法再断言（旧 lyricTranslationSource.test.ts 正是那种假测试）。
 *
 * 三层取词顺序（对应 walkman-tv LyricsFetcher.kt:18-40）：
 *   1. 当前音源完整包（有原文立刻回调，界面先显示原文）
 *   2. 当前音源缺原文 → 取排序后第一个有效候选的完整包（时间轴一起换）
 *   3. 当前音源有原文无译文 → 取候选译文，按时间戳合并
 */

import type { LyricBundle, LyricDiagnostics, TranslationState } from './lyricTypes'
import {
  buildLyricLines,
  hasTimedLyric,
  serializeLyric,
  serializeRoma,
  serializeTranslation,
} from './LyricParser'
import { hasUsableTranslation } from './lyricCacheLogic'
import type { MatcherCandidate, MatcherQuery } from './OtherSourceMatcher'

/**
 * 最多试几个候选。
 *
 * Walkman 是 take(4)；这里收窄到 3 —— 实测前 3 个候选已覆盖绝大多数命中，
 * 每多试一个就多一次网络往返，直接影响切歌响应。
 */
export const MAX_CANDIDATE_TRIES = 3

export interface ResolvedEntry {
  bundle: LyricBundle
  translationState: TranslationState
  diagnostics: LyricDiagnostics
}

export interface ResolveDeps {
  /** 取当前音源的歌词包（调用方可能已经取过，用 ownBundle 传入即可跳过） */
  fetchOwnLyric: (musicInfo: any) => Promise<LyricBundle | null>
  /** 一次跨源搜索，返回已排序候选 */
  search: (query: MatcherQuery) => Promise<{ candidates: MatcherCandidate[], searchMs: number, sourceCount: number }>
  /** 取某个候选的完整歌词包 */
  fetchCandidateLyric: (rawCandidate: any) => Promise<LyricBundle | null>
}

export interface ResolveOptions {
  /** 是否允许换源。下载/本地音源传 false（Walkman：本地优先，不跨源） */
  allowCrossSource?: boolean
  /** 是否需要译文；关闭时不做跨源译文补取 */
  needTranslation?: boolean
  /** 调用方已取到的当前音源歌词包：传了就不再请求一次 */
  ownBundle?: LyricBundle | null
  /** 原文可用时立刻回调——播放器据此先提交 lrc 再等译文 */
  onLyricReady?: (bundle: LyricBundle) => void
  /** 回灌前校验：返回 false 表示已切歌/已刷新，放弃本次结果 */
  isStillCurrent?: () => boolean
  /** 是否命中负缓存（由调用方注入，便于单测控制） */
  isNegativeCached?: () => boolean
  /** 标记负缓存 */
  markNegative?: () => void
}

/**
 * 把 bundle 的扩展歌词按**已对齐**的行模型重新序列化。
 *
 * 必须重序列化的原因：候选译文与原文时间轴常有几十~几百 ms 偏差，
 * 只有把译文改成原文的时间标签，下游 lrc-file-parser 的 extendedLyrics 才能按 key 命中。
 */
export const withNormalizedExtras = (
  bundle: LyricBundle,
  parsed: ReturnType<typeof buildLyricLines>,
): LyricBundle => {
  const hasLines = parsed.lines.length > 0
  const tlyricText = hasLines ? serializeTranslation(parsed.lines) : ''
  const romaText = hasLines ? serializeRoma(parsed.lines) : ''
  return {
    lyric: hasLines ? serializeLyric(parsed.lines) : bundle.lyric,
    tlyric: tlyricText || bundle.tlyric || null,
    rlyric: romaText || bundle.rlyric || null,
    lxlyric: bundle.lxlyric ?? null,
  }
}

/** 组装一条解析结果（含诊断数字） */
export const buildEntry = (
  bundle: LyricBundle,
  diagnostics: LyricDiagnostics,
  fallbackState: TranslationState,
): ResolvedEntry => {
  const parsed = buildLyricLines(bundle)
  const translationState: TranslationState = parsed.coverage > 0 ? 'ready' : fallbackState
  return {
    bundle: withNormalizedExtras(bundle, parsed),
    translationState,
    diagnostics: {
      ...diagnostics,
      translationCoverage: parsed.coverage,
      maxTimeDriftMs: parsed.maxTimeDriftMs,
      timelineOffsetMs: parsed.timelineOffsetMs,
    },
  }
}

export const buildMatcherQuery = (musicInfo: any): MatcherQuery => ({
  name: String(musicInfo?.name ?? ''),
  singer: String(musicInfo?.singer ?? ''),
  albumName: String(musicInfo?.meta?.albumName ?? musicInfo?.albumName ?? ''),
  interval: String(musicInfo?.interval ?? ''),
  source: String(musicInfo?.source ?? ''),
})

/**
 * 解析一首歌的歌词。
 *
 * 承诺：返回的 `bundle.lyric` 可直接交给播放引擎；无译文时 `translationState` 为
 * none/failed，界面显示原文而不是空白。
 */
export const resolveLyricWithDeps = async(
  musicInfo: any,
  deps: ResolveDeps,
  options: ResolveOptions = {},
): Promise<ResolvedEntry> => {
  const {
    allowCrossSource = true,
    needTranslation = true,
    ownBundle,
    onLyricReady,
    isStillCurrent,
    isNegativeCached,
    markNegative,
  } = options
  const alive = () => (isStillCurrent ? isStillCurrent() : true)
  const diagnostics: LyricDiagnostics = {}

  // ① 当前音源（调用方已给就不再请求，避免双倍请求）
  const currentOwn = ownBundle !== undefined ? ownBundle : await deps.fetchOwnLyric(musicInfo)
  const ownHasLyric = !!currentOwn && hasTimedLyric(currentOwn.lyric)
  const ownHasTranslation = hasUsableTranslation(currentOwn)

  if (ownHasLyric && alive()) {
    // 原文先落地：网络永不给展示让路
    onLyricReady?.(buildEntry(
      currentOwn as LyricBundle,
      { ...diagnostics, matchedSource: String(musicInfo?.source ?? '') },
      ownHasTranslation ? 'ready' : 'none',
    ).bundle)
  }

  if (ownHasLyric && (ownHasTranslation || !needTranslation)) {
    diagnostics.matchedSource = String(musicInfo?.source ?? '')
    return buildEntry(currentOwn as LyricBundle, diagnostics, ownHasTranslation ? 'ready' : 'none')
  }

  // ② 不允许跨源：有什么给什么
  if (!allowCrossSource) {
    if (ownHasLyric) {
      diagnostics.matchedSource = String(musicInfo?.source ?? '')
      diagnostics.rejectReason = 'cross-source-disabled'
      return buildEntry(currentOwn as LyricBundle, diagnostics, 'none')
    }
    diagnostics.rejectReason = 'cross-source-disabled'
    return { bundle: { lyric: '', tlyric: null }, translationState: 'failed', diagnostics }
  }

  // ③ 负缓存：近期失败过就别反复打网络
  if (isNegativeCached?.()) {
    if (ownHasLyric) {
      diagnostics.matchedSource = String(musicInfo?.source ?? '')
      diagnostics.rejectReason = 'negative-cache'
      return buildEntry(currentOwn as LyricBundle, diagnostics, 'none')
    }
    diagnostics.rejectReason = 'negative-cache'
    return { bundle: { lyric: '', tlyric: null }, translationState: 'failed', diagnostics }
  }

  // ④ 跨源：一次搜索
  const { candidates, searchMs, sourceCount } = await deps.search(buildMatcherQuery(musicInfo))
  diagnostics.searchMs = searchMs
  diagnostics.candidateCount = candidates.length
  void sourceCount

  if (!candidates.length) {
    markNegative?.()
    diagnostics.rejectReason = 'no-candidate'
    if (ownHasLyric) {
      return buildEntry(currentOwn as LyricBundle, diagnostics, 'none')
    }
    return { bundle: { lyric: '', tlyric: null }, translationState: 'failed', diagnostics }
  }

  const tried: string[] = []
  let translationBundle: LyricBundle | null = null
  let fullBundle: LyricBundle | null = null
  let fullSource = ''
  const lyricStartedAt = Date.now()

  for (const candidate of candidates.slice(0, MAX_CANDIDATE_TRIES)) {
    if (!alive()) break
    tried.push(`${candidate.source}:${candidate.name}#${candidate.rankClass}`)
    const bundle = await deps.fetchCandidateLyric(candidate.raw)
    if (!bundle) continue

    if (ownHasLyric) {
      if (!needTranslation) break
      if (hasUsableTranslation(bundle)) {
        translationBundle = bundle
        diagnostics.matchedSource = candidate.source
        break
      }
      continue
    }

    if (hasTimedLyric(bundle.lyric)) {
      fullBundle = bundle
      fullSource = candidate.source
      diagnostics.matchedSource = candidate.source
      break
    }
  }
  diagnostics.lyricMs = Date.now() - lyricStartedAt

  // ⑤ 有原文：合并译文
  if (ownHasLyric) {
    const merged: LyricBundle = translationBundle
      ? { ...(currentOwn as LyricBundle), tlyric: translationBundle.tlyric ?? null }
      : (currentOwn as LyricBundle)
    const entry = buildEntry(merged, diagnostics, translationBundle ? 'ready' : 'none')
    if (entry.translationState !== 'ready') {
      markNegative?.()
      entry.diagnostics.rejectReason = `no-translation:${tried.length}`
    }
    return entry
  }

  // ⑥ 没原文：整包替换（时间轴一起换，不做旧原文+新译文的硬拼）
  if (fullBundle) {
    if (alive()) onLyricReady?.(fullBundle)
    return buildEntry(
      fullBundle,
      { ...diagnostics, matchedSource: fullSource },
      hasUsableTranslation(fullBundle) ? 'ready' : 'none',
    )
  }

  markNegative?.()
  diagnostics.rejectReason = `candidates-failed:${tried.length}`
  return { bundle: { lyric: '', tlyric: null }, translationState: 'failed', diagnostics }
}
