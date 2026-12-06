/**
 * 歌词解析的纯逻辑件（P7-a / v1.9.35）
 *
 * 这里只放**不依赖 React Native / 网络 / SDK** 的判定与状态管理，
 * 便于单测直接 import（与 tvFocusCacheLogic.ts / tvQueueScrollLogic.ts 同一套路）。
 *
 * 网络编排在 LyricResolver.ts，取词适配在 LyricSourceAdapter.ts。
 */

import type { LyricBundle } from './lyricTypes'

/** 判断 bundle 是否含可用原文 */
export const hasUsableLyric = (bundle?: LyricBundle | null): boolean =>
  !!bundle && typeof bundle.lyric === 'string' && bundle.lyric.trim().length > 0

/** 判断 bundle 是否含可用译文 */
export const hasUsableTranslation = (bundle?: LyricBundle | null): boolean =>
  !!bundle && typeof bundle.tlyric === 'string' && bundle.tlyric.trim().length > 0

/** 判断 bundle 是否含可用罗马音 */
export const hasUsableRoma = (bundle?: LyricBundle | null): boolean =>
  !!bundle && typeof bundle.rlyric === 'string' && bundle.rlyric.trim().length > 0

/** 缓存键：优先用曲目 id，缺 id 时退化为 `source_songmid` */
export const cacheKeyOf = (musicInfo: any): string => {
  const id = String(musicInfo?.id ?? '')
  if (id) return id
  const source = String(musicInfo?.source ?? '')
  const songmid = String(musicInfo?.meta?.songId ?? musicInfo?.songmid ?? '')
  return `${source}_${songmid}`
}

/**
 * 把候选原始对象归一成 LyricBundle；无原文返回 null。
 */
export const normalizeBundle = (raw: any): LyricBundle | null => {
  if (!raw || typeof raw !== 'object') return null
  const lyric = typeof raw.lyric === 'string' ? raw.lyric : ''
  if (!lyric.trim()) return null
  const toStr = (value: unknown): string | null => {
    if (typeof value !== 'string') return null
    return value.trim() ? value : null
  }
  return {
    lyric,
    tlyric: toStr(raw.tlyric),
    rlyric: toStr(raw.rlyric),
    lxlyric: toStr(raw.lxlyric),
  }
}

/**
 * 给 promise 加超时；超时/抛错都返回 null（不 reject，便于 Promise.all 汇集）。
 * 返回 `{ value, timedOut }` 的包装在 resolveWithTimeout 里，便于调用方决定是否取消底层请求。
 */
export const withTimeout = <T>(task: Promise<T>, ms: number): Promise<T | null> => new Promise(resolve => {
  let settled = false
  const timer = setTimeout(() => {
    if (settled) return
    settled = true
    resolve(null)
  }, ms)
  task.then(
    value => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    },
    () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(null)
    },
  )
})

/** 带超时结果标记的版本：timedOut=true 时调用方应 cancelHttp */
export const resolveWithTimeout = <T>(task: Promise<T>, ms: number): Promise<{ value: T | null, timedOut: boolean }> =>
  new Promise(resolve => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolve({ value: null, timedOut: true })
    }, ms)
    task.then(
      value => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve({ value, timedOut: false })
      },
      () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve({ value: null, timedOut: false })
      },
    )
  })

/**
 * 请求代次管理器（切歌/刷新隔离）。
 *
 * 为什么要独立成对象：旧实现的异步兜底会「晚到」，A 歌的译文可能写到 B 歌上。
 * 这里用 trackId → generation 的映射，回灌前必须 `isCurrent(trackId, generation)`。
 */
export const createGenerationTracker = () => {
  let seq = 0
  const byTrack = new Map<string, number>()
  return {
    /** 开新代次并返回代次号 */
    begin(trackId: string): number {
      const generation = ++seq
      byTrack.set(trackId, generation)
      return generation
    },
    /** 某代次是否仍是该曲目的最新代次 */
    isCurrent(trackId: string, generation: number): boolean {
      return byTrack.get(trackId) === generation
    },
    /** 作废某曲目（或全部）代次 */
    invalidate(trackId?: string) {
      if (trackId) byTrack.delete(trackId)
      else byTrack.clear()
    },
    /** 当前代次号（无则 0） */
    currentOf(trackId: string): number {
      return byTrack.get(trackId) ?? 0
    },
    size(): number {
      return byTrack.size
    },
  }
}

/**
 * 有界 LRU 缓存：放进新 key 时淘汰最旧。
 * 用 Map 的插入顺序即可（命中不重排，足够本场景：译文缓存按「最近首次解析」淘汰）。
 */
export const createBoundedCache = <V>(limit: number) => {
  const map = new Map<string, V>()
  return {
    get(key: string): V | undefined {
      return map.get(key)
    },
    set(key: string, value: V) {
      map.delete(key)
      map.set(key, value)
      while (map.size > limit) {
        const oldest = map.keys().next().value
        if (oldest == null) break
        map.delete(oldest)
      }
    },
    delete(key: string) {
      map.delete(key)
    },
    clear() {
      map.clear()
    },
    size(): number {
      return map.size
    },
    has(key: string): boolean {
      return map.has(key)
    },
  }
}

/** 负缓存：写入时间戳，TTL 内视为「近期失败」 */
export const createNegativeCache = (ttlMs: number) => {
  const map = new Map<string, number>()
  return {
    mark(key: string, now = Date.now()) {
      map.set(key, now)
    },
    isFresh(key: string, now = Date.now()): boolean {
      const at = map.get(key)
      if (at == null) return false
      if (now - at >= ttlMs) {
        map.delete(key)
        return false
      }
      return true
    },
    clear() {
      map.clear()
    },
    size(): number {
      return map.size
    },
  }
}
