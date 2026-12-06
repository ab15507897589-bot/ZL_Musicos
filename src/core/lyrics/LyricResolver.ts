/**
 * 歌词解析编排（P7-a / v1.9.35）
 *
 * 纯决策在 `lyricResolveCore.ts`；本文件只做三件事：
 *   1. 注入真实依赖（取词适配 / 跨源搜索）
 *   2. 缓存与请求代次（切歌隔离、负缓存）
 *   3. 在途请求合并（同曲同需求只跑一次）
 *
 * 这样编排逻辑可以被单测直接跑（测 lyricResolveCore），不会把 React Native 拖进来。
 */

import type { LyricBundle, LyricDiagnostics, TranslationState } from './lyricTypes'
import { fetchCandidateLyric, fetchCurrentSourceLyric } from './LyricSourceAdapter'
import { searchOtherSources } from './OtherSourceSearch'
import {
  resolveLyricWithDeps,
  type ResolveOptions,
  type ResolvedEntry,
} from './lyricResolveCore'
import {
  cacheKeyOf,
  createBoundedCache,
  createGenerationTracker,
  createNegativeCache,
} from './lyricCacheLogic'

export { cacheKeyOf } from './lyricCacheLogic'
export type { ResolvedEntry } from './lyricResolveCore'

/** 成功结果缓存上限（按曲子数） */
const RESOLVED_CACHE_LIMIT = 60
/** 负缓存 TTL：同一首歌失败后短时间内不重复跨源（ms） */
export const FAILED_TTL_MS = 5 * 60_000

const resolvedCache = createBoundedCache<ResolvedEntry>(RESOLVED_CACHE_LIMIT)
const failedCache = createNegativeCache(FAILED_TTL_MS)
const inflight = new Map<string, Promise<ResolvedEntry>>()
const generations = createGenerationTracker()

/** 开一个新的代次（切歌/手动刷新时调用），返回代次号 */
export const beginGeneration = (trackId: string): number => generations.begin(trackId)

/** 判断某代次是否仍是该曲目的最新代次 */
export const isCurrentGeneration = (trackId: string, generation: number): boolean =>
  generations.isCurrent(trackId, generation)

/** 作废某曲目的全部在途代次（切歌时调用） */
export const invalidateGeneration = (trackId?: string) => {
  generations.invalidate(trackId)
}

export const clearLyricResolverCache = () => {
  resolvedCache.clear()
  failedCache.clear()
  inflight.clear()
  generations.invalidate()
}

/** 供诊断/单测读取缓存规模 */
export const getLyricCacheSize = () => ({
  resolved: resolvedCache.size(),
  failed: failedCache.size(),
  inflight: inflight.size,
})

/** 把缓存里的条目直接交付（命中时不算一次网络解析） */
const deliverCached = (
  cached: ResolvedEntry,
  options: ResolveOptions,
): ResolvedEntry => {
  const alive = () => (options.isStillCurrent ? options.isStillCurrent() : true)
  if (alive() && cached.bundle.lyric) options.onLyricReady?.(cached.bundle)
  return cached
}

export interface PlayerResolveOptions extends ResolveOptions {
  /** 强制刷新：忽略成功缓存与负缓存 */
  isRefresh?: boolean
}

/**
 * 解析一首歌的歌词（带缓存 / 在途合并 / 负缓存）。
 */
export const resolveLyric = async(
  musicInfo: any,
  options: PlayerResolveOptions = {},
): Promise<ResolvedEntry> => {
  const { isRefresh = false, needTranslation = true, ownBundle } = options
  const trackId = cacheKeyOf(musicInfo)

  if (!isRefresh) {
    const cached = resolvedCache.get(trackId)
    if (cached && (cached.translationState === 'ready' || !needTranslation)) {
      return deliverCached(cached, options)
    }
  }

  const pendingKey = `${trackId}|${needTranslation ? 1 : 0}|${ownBundle ? 1 : 0}`
  const existing = inflight.get(pendingKey)
  if (existing) return existing

  const task = (async(): Promise<ResolvedEntry> => {
    const entry = await resolveLyricWithDeps(
      musicInfo,
      {
        fetchOwnLyric: fetchCurrentSourceLyric,
        search: searchOtherSources,
        fetchCandidateLyric,
      },
      {
        allowCrossSource: options.allowCrossSource,
        needTranslation,
        ownBundle,
        onLyricReady: options.onLyricReady,
        isStillCurrent: options.isStillCurrent,
        isNegativeCached: () => !isRefresh && failedCache.isFresh(trackId),
        markNegative: () => { failedCache.mark(trackId) },
      },
    )

    // 只在「确实拿到译文」或「本次不需要译文」时写成功缓存；
    // 原文-only 的结果不占成功缓存位，但仍允许下次直接返回（见下面的 ownHasLyric 分支）
    if (entry.translationState === 'ready' || !needTranslation) {
      resolvedCache.set(trackId, entry)
    } else if (!entry.bundle.lyric) {
      failedCache.mark(trackId)
    }
    return entry
  })()

  inflight.set(pendingKey, task)
  try {
    return await task
  } finally {
    inflight.delete(pendingKey)
  }
}

/**
 * 用「已经拿到的当前音源歌词包」继续解析（core/music 的换源重试路径用）。
 */
export const resolveWithOwnBundle = async(
  musicInfo: any,
  ownBundle: LyricBundle | null | undefined,
  options: Omit<ResolveOptions, 'ownBundle'> & { isRefresh?: boolean } = {},
): Promise<ResolvedEntry> => resolveLyric(musicInfo, { ...options, ownBundle })

/** 诊断辅助：把解析结果压成一行，供 debugLog 使用 */
export const describeResolution = (entry: ResolvedEntry, trackId: string): string => {
  const d: LyricDiagnostics = entry.diagnostics
  const state: TranslationState = entry.translationState
  return [
    `track=${trackId}`,
    `state=${state}`,
    `src=${d.matchedSource ?? '-'}`,
    `cand=${d.candidateCount ?? 0}`,
    `cov=${((d.translationCoverage ?? 0) * 100).toFixed(0)}%`,
    `drift=${d.maxTimeDriftMs ?? 0}ms`,
    `off=${d.timelineOffsetMs ?? 0}ms`,
    d.searchMs != null ? `search=${d.searchMs}ms` : '',
    d.lyricMs != null ? `lyric=${d.lyricMs}ms` : '',
    d.rejectReason ? `reason=${d.rejectReason}` : '',
  ].filter(Boolean).join(' ')
}
