/**
 * 歌词翻译兜底（v1.9.33）—— 实际拉取部分
 *
 * 纯逻辑（解析、校验、对齐）在 lyricTranslationLogic.ts，本文件负责网络编排。
 *
 * 触发条件：当前音源的歌词有原文但 tlyric 为空，且用户打开了「歌词翻译」开关。
 * 做法：按「歌名 + 歌手」到其他平台搜同名歌曲，逐个取其 tlyric，
 * 用 validateTranslationMatch 做置信度校验，第一个通过的即采用。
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
 */
const FALLBACK_TIMEOUT_MS = 4000

const buildKey = (musicInfo: LX.Music.MusicInfoOnline): string =>
  `${musicInfo.source}_${musicInfo.id}`

/** 清空全部缓存（切歌频繁时不会无限增长；也可手动调用用于调试） */
export const clearTranslationFallbackCache = () => {
  resolvedCache.clear()
  failedCache.clear()
  inflight.clear()
}

/**
 * 尝试为当前歌曲找到可复用的译文。
 *
 * @returns 已按原文时间轴对齐的 LRC 译文；找不到或不通过校验时返回空串
 */
export const fetchFallbackTranslation = async(
  musicInfo: LX.Music.MusicInfoOnline,
  originalLrc: string,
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

  const task = (async() => {
    const sources = resolveFallbackSources(musicInfo.source)
    const searchInfo = {
      name: musicInfo.name,
      singer: musicInfo.singer,
      albumName: musicInfo.meta?.albumName ?? '',
      interval: musicInfo.interval ?? '',
      source: musicInfo.source,
    }

    const candidates: string[] = []
    for (const source of sources) {
      try {
        // findMusic 内部按「歌名完全一致 + 歌手命中」匹配，天然满足高置信度要求
        const matched = await findMusic({ ...searchInfo, source } as any)
        if (!matched) continue
        const oldInfo = toOldMusicInfo(matched as unknown as LX.Music.MusicInfo)
        const lyricReq = (musicSdk as any)[source]?.getLyric?.(oldInfo)
        if (!lyricReq?.promise) continue
        const lyricInfo = await lyricReq.promise
        const tlyric = lyricInfo?.tlyric
        if (typeof tlyric === 'string' && tlyric.trim()) {
          candidates.push(tlyric)
          // 拿到第一份就尝试校验；通过就不必继续搜其他平台
          const aligned = pickFirstValidTranslation(originalLrc, candidates)
          if (aligned) {
            resolvedCache.set(key, aligned)
            return aligned
          }
        }
      } catch (err) {
        // 单个平台失败不影响整体
        continue
      }
    }

    // 全部候选都没通过校验
    failedCache.set(key, Date.now())
    return ''
  })()

  inflight.set(key, task)
  try {
    // 总超时：宁可没有译文，也不能让用户等歌词出来
    const timeoutResult = new Promise<string>(resolve => {
      setTimeout(() => resolve(''), FALLBACK_TIMEOUT_MS)
    })
    return await Promise.race([task, timeoutResult])
  } finally {
    inflight.delete(key)
  }
}
