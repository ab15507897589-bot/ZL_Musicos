/**
 * 历史歌单埋点判据（P6 审查修：把判据抽出来，Detail 与 Search 共用一份）。
 *
 * 背景：口径是「从推荐或搜索点进去、并且播放过」。原先只在 Detail.tsx 里埋，
 * 但从搜索结果对歌单直接执行「播放全部」时走的是 Search 自己的 setTempList + playList，
 * 根本不经过 Detail —— 用户确实「从搜索播放了这个歌单」，历史里却没有它。
 * 判据散成两份必然继续漏，所以收口到这里。
 *
 * 纯逻辑零依赖，可单测。
 */

export type TVSonglistHistoryEntrySource = 'home' | 'search' | undefined

export interface TVSonglistHistoryCandidate {
  /** 入口来源：只有 home / search 才算「推荐或搜索点进去」 */
  from: TVSonglistHistoryEntrySource
  /** 平台歌单 id */
  id?: string | null
  /** 平台来源（kw/kg/tx/wy/mg…） */
  source?: string | null
  name?: string | null
  author?: string | null
  cover?: string | null
  playCount?: string | null
}

export interface TVSonglistHistoryPayload {
  id: string
  source: string
  name: string
  author?: string
  cover?: string | null
  playCount?: string
}

/**
 * 判断这一条该不该进历史；该进则返回可直接交给 recordTVSonglistHistory 的瘦身载荷。
 * 返回 null = 不记录（不是推荐/搜索入口，或关键字段缺失）。
 */
export const resolveSonglistHistoryPayload = (
  candidate: TVSonglistHistoryCandidate,
): TVSonglistHistoryPayload | null => {
  const { from, id, source } = candidate
  if (from !== 'home' && from !== 'search') return null
  const cleanId = typeof id === 'string' ? id.trim() : ''
  const cleanSource = typeof source === 'string' ? source.trim() : ''
  if (!cleanId || !cleanSource) return null
  const name = typeof candidate.name === 'string' && candidate.name.trim()
    ? candidate.name.trim()
    : '未知歌单'
  const author = typeof candidate.author === 'string' && candidate.author.trim()
    ? candidate.author.trim()
    : undefined
  const cover = typeof candidate.cover === 'string' && candidate.cover.trim()
    ? candidate.cover.trim()
    : undefined
  const playCount = typeof candidate.playCount === 'string' && candidate.playCount.trim()
    ? candidate.playCount.trim()
    : undefined
  return {
    id: cleanId,
    source: cleanSource,
    name,
    ...(author ? { author } : {}),
    ...(cover ? { cover } : {}),
    ...(playCount ? { playCount } : {}),
  }
}

/** 节流判据：同一歌单 60s 内重复播放不重复写盘（playedAt 语义是「最近一次播放」） */
export const RECORD_THROTTLE_MS = 60_000

export const shouldSkipByThrottle = (
  last: { key: string, at: number } | null | undefined,
  key: string,
  now: number,
  throttleMs = RECORD_THROTTLE_MS,
): boolean => {
  if (!last || !last.key) return false
  return last.key === key && now - last.at < throttleMs
}
