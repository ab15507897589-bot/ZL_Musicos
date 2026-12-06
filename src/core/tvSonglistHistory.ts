/**
 * TV 历史歌单存储层（P6）。
 *
 * 纯逻辑在 tvSonglistHistoryLogic.ts（可单测），这里只做：
 * 读取缓存 → 串行化写入 → 持久化 → 广播 app_event。
 *
 * 队列化写入沿用 tvSearchHistory 的做法：连续两次播放（快切/连点）若并发
 * read-modify-write 会互相覆盖，导致刚播的那条丢失。
 */
import { getData, saveData } from '@/plugins/storage'
import {
  MAX_TV_SONGLIST_HISTORY,
  appendSonglistHistory,
  normalizeSonglistHistory,
  removeSonglistHistory,
  type TVSonglistHistoryItem,
} from './tvSonglistHistoryLogic'

export const TV_SONGLIST_HISTORY_KEY = 'tv_songlist_history'

export type { TVSonglistHistoryItem }
export { MAX_TV_SONGLIST_HISTORY, songlistHistoryKey, hasSonglistHistory } from './tvSonglistHistoryLogic'

let cachedHistory: TVSonglistHistoryItem[] | null = null
let historyQueue: Promise<unknown> = Promise.resolve()

const setCachedHistory = (list: TVSonglistHistoryItem[]): TVSonglistHistoryItem[] => {
  cachedHistory = list
  return list
}

const runQueued = async<T>(task: () => Promise<T>): Promise<T> => {
  const next = historyQueue.then(task, task)
  historyQueue = next.catch(() => { })
  return next
}

const ensureLoadedUnsafe = async(): Promise<TVSonglistHistoryItem[]> => {
  if (cachedHistory !== null) return cachedHistory
  try {
    const saved = await getData<TVSonglistHistoryItem[]>(TV_SONGLIST_HISTORY_KEY)
    return setCachedHistory(normalizeSonglistHistory(saved))
  } catch {
    return setCachedHistory([])
  }
}

const persistAndBroadcastUnsafe = async(list: TVSonglistHistoryItem[]): Promise<TVSonglistHistoryItem[]> => {
  const normalized = setCachedHistory(normalizeSonglistHistory(list))
  try {
    await saveData(TV_SONGLIST_HISTORY_KEY, normalized)
  } catch {
    // 持久化失败也广播内存快照，保证本会话内 UI 一致（重启后丢，总比界面不动好）
  }
  const snapshot = [...normalized]
  global.app_event.tvSonglistHistoryUpdated(snapshot)
  return snapshot
}

export const loadTVSonglistHistory = async(): Promise<TVSonglistHistoryItem[]> => runQueued(async() => {
  const list = await ensureLoadedUnsafe()
  return [...list]
})

/**
 * 记录一次「播放过这个歌单」。
 *
 * 埋点位置纪律：只能在 Detail 的播放调用点之后调用（playList 成功/发起后），
 * 不能在 openSonglist / pushTVDetailScreen 里调 —— 那是「打开」，不是「播放」。
 */
export const recordTVSonglistHistory = async(item: {
  id: string
  source: string
  name: string
  author?: string
  cover?: string | null
  playCount?: string
}): Promise<TVSonglistHistoryItem[]> => runQueued(async() => {
  const current = await ensureLoadedUnsafe()
  return persistAndBroadcastUnsafe(appendSonglistHistory(current, item))
})

export const removeTVSonglistHistory = async(target: { id: string, source: string }): Promise<TVSonglistHistoryItem[]> => runQueued(async() => {
  const current = await ensureLoadedUnsafe()
  return persistAndBroadcastUnsafe(removeSonglistHistory(current, target))
})

export const clearTVSonglistHistory = async(): Promise<TVSonglistHistoryItem[]> => runQueued(async() => persistAndBroadcastUnsafe([]))
