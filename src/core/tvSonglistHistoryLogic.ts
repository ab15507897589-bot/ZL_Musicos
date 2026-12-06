/**
 * TV 历史歌单纯逻辑（零 React Native 依赖，供 tvSonglistHistory.ts 与单测共用）。
 *
 * 定义（P6 交接口径）：**从推荐或搜索点进去、并且真的播放过**的平台歌单。
 * 只是「打开看了一眼」不算 —— 埋点挂在 Detail 的播放调用点之后，不在 openSonglist 里。
 *
 * 存储形态是瘦身条目（不存整张歌单的歌曲列表），只为「回到这个歌单」提供
 * 重新拉取所需的最小键：source + id，外加标题/作者/封面用于卡片展示。
 */

/** 一条历史歌单（键 = source + id） */
export interface TVSonglistHistoryItem {
  id: string
  source: string
  name: string
  author?: string
  /** 卡片封面；取不到就留空，卡片走首字兜底 */
  cover?: string | null
  playCount?: string
  /** 最近一次播放的时间戳（同一歌单重复播放只更新它并置顶） */
  playedAt: number
}

export const MAX_TV_SONGLIST_HISTORY = 20

/** 历史歌单唯一键：同一 id 在不同平台是不同歌单，必须带 source */
export const songlistHistoryKey = (item: { id: string, source: string }): string => `${item.source}__${item.id}`

const normalizeText = (value: unknown, maxLength = 120): string => {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  return text.length > maxLength ? text.slice(0, maxLength) : text
}

const normalizeOne = (raw: unknown): TVSonglistHistoryItem | null => {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Partial<TVSonglistHistoryItem>
  const id = normalizeText(item.id, 64)
  const source = normalizeText(item.source, 32)
  if (!id || !source) return null
  const name = normalizeText(item.name) || '未知歌单'
  const playedAt = typeof item.playedAt === 'number' && Number.isFinite(item.playedAt) ? item.playedAt : 0
  const author = normalizeText(item.author)
  const playCount = normalizeText(item.playCount, 32)
  const cover = normalizeText(item.cover, 512)
  return {
    id,
    source,
    name,
    playedAt,
    ...(author ? { author } : {}),
    ...(playCount ? { playCount } : {}),
    ...(cover ? { cover } : {}),
  }
}

/**
 * 归一化：剔除非法条目、按 key 去重（保留先出现的，即更新的那条）、按 playedAt 倒序、截断到上限。
 * playedAt 全为 0（旧数据/异常）时保持原数组顺序，不拿 0 去排序把顺序打乱。
 */
export const normalizeSonglistHistory = (
  raw: unknown,
  limit = MAX_TV_SONGLIST_HISTORY,
): TVSonglistHistoryItem[] => {
  if (!Array.isArray(raw) || limit <= 0) return []
  const seen = new Set<string>()
  const result: TVSonglistHistoryItem[] = []
  for (const entry of raw) {
    const item = normalizeOne(entry)
    if (!item) continue
    const key = songlistHistoryKey(item)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(item)
    if (result.length >= limit) break
  }
  const hasTime = result.some(item => item.playedAt > 0)
  if (hasTime) {
    result.sort((a, b) => b.playedAt - a.playedAt)
  }
  return result
}

/** 记录一次播放：同一歌单去重后置顶 */
export const appendSonglistHistory = (
  prev: readonly TVSonglistHistoryItem[],
  item: Omit<TVSonglistHistoryItem, 'playedAt'> & { playedAt?: number },
  playedAt = Date.now(),
  limit = MAX_TV_SONGLIST_HISTORY,
): TVSonglistHistoryItem[] => {
  const source = normalizeText(item.source, 32)
  const id = normalizeText(item.id, 64)
  if (!id || !source) return normalizeSonglistHistory([...prev], limit)
  const key = songlistHistoryKey({ id, source })
  const rest = normalizeSonglistHistory([...prev], limit)
    .filter(entry => songlistHistoryKey(entry) !== key)
  const fresh: TVSonglistHistoryItem = {
    id,
    source,
    name: normalizeText(item.name) || '未知歌单',
    playedAt,
    ...(normalizeText(item.author) ? { author: normalizeText(item.author) } : {}),
    ...(normalizeText(item.playCount, 32) ? { playCount: normalizeText(item.playCount, 32) } : {}),
    ...(normalizeText(item.cover, 512) ? { cover: normalizeText(item.cover, 512) } : {}),
  }
  return normalizeSonglistHistory([fresh, ...rest], limit)
}

/** 按 key 移除（长按「从历史移除」） */
export const removeSonglistHistory = (
  prev: readonly TVSonglistHistoryItem[],
  target: { id: string, source: string },
  limit = MAX_TV_SONGLIST_HISTORY,
): TVSonglistHistoryItem[] => {
  const key = songlistHistoryKey(target)
  return normalizeSonglistHistory(
    [...prev].filter(entry => songlistHistoryKey(entry) !== key),
    limit,
  )
}

/** 判断某个歌单是否已在历史里（卡片角标/去重用） */
export const hasSonglistHistory = (
  prev: readonly TVSonglistHistoryItem[],
  target: { id: string, source: string },
): boolean => {
  const key = songlistHistoryKey(target)
  return prev.some(entry => songlistHistoryKey(entry) === key)
}
