/**
 * 歌词翻译兜底（v1.9.34）—— 实际拉取部分
 *
 * 纯逻辑（解析、校验、对齐）在 lyricTranslationLogic.ts，本文件负责网络编排。
 *
 * 触发条件：当前音源的歌词有原文但 tlyric 为空，且用户打开了「歌词翻译」开关。
 * 做法：按「歌名 + 歌手」到其他平台搜同名歌曲，逐个取其 tlyric，
 * 用 validateTranslationMatch 做置信度校验，第一个通过的即采用。
 *
 * v1.9.34 两处关键修复（对照 walkman-tv 的 LyricsFetcher / OtherSourceFinder）：
 *
 * 1. **平台错配（致命）**：旧实现 `findMusic({source})` 之后仍用 `musicSdk[source]`
 *    去取歌词，但 `searchMusic` 内部会排除传入的 source（`if (source.id == s) continue`），
 *    搜出来的是**别的平台**的歌。拿 A 平台的 songmid 交给 B 平台的 getLyric，
 *    永远取不到 → 兜底成功率≈0。
 *    正解（walkman 做法）：用候选**自身**的 source 去取歌词。
 *
 * 2. **串行太慢**：旧实现 4 个平台串行搜（每平台 search + lyric 两跳），
 *    4 秒总超时根本跑不完。改为并行 + 单平台超时。
 */

import musicSdk, { findMusic } from '@/utils/musicSdk'
import { toOldMusicInfo } from '@/utils'
import {
  pickFirstValidTranslation,
  resolveFallbackSources,
} from './lyricTranslationLogic'

/** 同一次会话内避免重复拉取（key = source_id） */
const inflight = new Map<string, Promise<string>>()
/** 结果缓存：命中过的译文直接复用，避免反复搜索 */
const resolvedCache = new Map<string, string>()
/** 明确失败的记录：避免对同一首歌反复重试（TTL 5 分钟） */
const failedCache = new Map<string, number>()

const FAILED_TTL_MS = 5 * 60_000

/**
 * 兜底总超时（毫秒）。
 * 它直接卡在「歌词拉取」这条链路上——超时未完成就放弃译文、先显示原文，
 * 绝不能因为跨平台搜索慢而让用户看不到歌词。
 *
 * v1.9.34：配合并行化提到 6 秒（并行后总耗时 ≈ 最慢的单平台）。
 * 超时返回原文后任务仍在后台跑，成功后通过 onResolved 回灌界面。
 */
const FALLBACK_TIMEOUT_MS = 6000

/** 单个平台的超时（毫秒）：search + getLyric 两跳都算在内 */
const SINGLE_SOURCE_TIMEOUT_MS = 2500

/** 每个候选平台最多看几个候选曲目 */
const MAX_CANDIDATES_PER_SOURCE = 3

const buildKey = (musicInfo: LX.Music.MusicInfoOnline): string =>
  `${musicInfo.source}_${musicInfo.id}`

/** 清空全部缓存（切歌频繁时不会无限增长；也可手动调用用于调试） */
export const clearTranslationFallbackCache = () => {
  resolvedCache.clear()
  failedCache.clear()
  inflight.clear()
}

/** 给 promise 套一个超时；超时返回 null 而不是 reject，便于 Promise.all 汇集 */
const withTimeout = <T>(task: Promise<T>, ms: number): Promise<T | null> => new Promise(resolve => {
  let settled = false
  const timer = setTimeout(() => {
    if (settled) return
    settled = true
    resolve(null)
  }, ms)
  task.then(value => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    resolve(value)
  }).catch(() => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    resolve(null)
  })
})

interface Candidate {
  tlyric: string
  singer: string
  /** 候选所在的平台（用于排序与日志） */
  source: string
}

/**
 * 在单个平台上找候选译文。
 *
 * 关键：`findMusic` 会排除传入的 source，返回结果来自**其他平台**；
 * 因此这里必须用 `matched.source` 去取歌词，不能用入参 source。
 */
const collectFromSource = async(
  source: string,
  searchInfo: { name: string, singer: string, albumName: string, interval: string, source: string },
): Promise<Candidate[]> => {
  const found: Candidate[] = []
  try {
    const matched = await findMusic({ ...searchInfo, source } as any) as any
    if (!matched) return found

    // 兼容 findMusic 可能返回单个对象或数组
    const list: any[] = Array.isArray(matched) ? matched : [matched]
    for (const item of list.slice(0, MAX_CANDIDATES_PER_SOURCE)) {
      if (!item) continue
      // ★ 根因 1 的修复点：用候选自己的 source，而不是循环变量
      const matchedSource = item.source
      if (!matchedSource) continue
      const lyricReq = (musicSdk as any)[matchedSource]?.getLyric?.(toOldMusicInfo(item))
      if (!lyricReq?.promise) continue
      const lyricInfo = await lyricReq.promise
      const tlyric = lyricInfo?.tlyric
      if (typeof tlyric !== 'string' || !tlyric.trim()) continue
      found.push({ tlyric, singer: item.singer ?? '', source: matchedSource })
    }
  } catch {
    // 单个平台失败不影响整体
  }
  return found
}

/**
 * 尝试为当前歌曲找到可复用的译文。
 *
 * @param musicInfo 当前播放的歌曲
 * @param originalLrc 当前歌曲的原文歌词（用于校验与对齐）
 * @param onResolved 可选：总超时后才有结果时，用它把译文回灌界面
 * @returns 已按原文时间轴对齐的 LRC 译文；找不到或不通过校验时返回空串
 */
export const fetchFallbackTranslation = async(
  musicInfo: LX.Music.MusicInfoOnline,
  originalLrc: string,
  onResolved?: (aligned: string) => void,
): Promise<string> => {
  if (!originalLrc) return ''

  const key = buildKey(musicInfo)

  // 已有成功结果直接复用
  const cached = resolvedCache.get(key)
  if (cached) return cached

  // 近期失败过则跳过，避免反复请求拖慢播放
  const failedAt = failedCache.get(key)
  if (failedAt && Date.now() - failedAt < FAILED_TTL_MS) return ''

  // 同一首歌正在拉取中
  const pending = inflight.get(key)
  if (pending) return pending

  const searchInfo = {
    name: musicInfo.name,
    singer: musicInfo.singer,
    albumName: musicInfo.meta?.albumName ?? '',
    interval: musicInfo.interval ?? '',
    source: musicInfo.source,
  }

  const task = (async() => {
    const sources = resolveFallbackSources(musicInfo.source)

    // 并行：每个平台独立超时，任何一个先达标都可以被采纳
    const settled = await Promise.all(
      sources.map(source => withTimeout(collectFromSource(source, searchInfo), SINGLE_SOURCE_TIMEOUT_MS)),
    )

    // 按 sources 的优先级顺序汇总候选（保留平台优先级，而不是竞速结果顺序）
    const candidates: string[] = []
    const singers: string[] = []
    for (const list of settled) {
      if (!list) continue
      for (const item of list) {
        candidates.push(item.tlyric)
        singers.push(item.singer)
      }
    }

    const aligned = pickFirstValidTranslation(originalLrc, candidates, {
      originalSinger: musicInfo.singer,
      candidateSingers: singers,
    })

    if (aligned) {
      resolvedCache.set(key, aligned)
      return aligned
    }

    // 全部候选都没通过校验
    failedCache.set(key, Date.now())
    return ''
  })()

  inflight.set(key, task)
  try {
    const timeoutResult = new Promise<string>(resolve => {
      setTimeout(() => resolve(''), FALLBACK_TIMEOUT_MS)
    })
    const result = await Promise.race([task, timeoutResult])

    // 超时先返回空（先显示原文），但任务继续；跑出结果后回灌界面
    if (!result && onResolved) {
      void task.then(aligned => {
        if (aligned) onResolved(aligned)
      })
    }
    return result
  } finally {
    inflight.delete(key)
  }
}
