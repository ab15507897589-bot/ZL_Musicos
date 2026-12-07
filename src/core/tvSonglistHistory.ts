/**
 * TV 历史歌单存储层（P6）。
 *
 * 纯逻辑在 tvSonglistHistoryLogic.ts（可单测），这里只做：
 * 读取缓存 → 串行化写入 → 持久化 → 广播 app_event。
 *
 * 队列化写入沿用 tvSearchHistory 的做法：连续两次播放（快切/连点）若并发
 * read-modify-write 会互相覆盖，导致刚播的那条丢失。
 *
 * P6 审查修：写盘失败不再静默 —— 打 dirty 标记，下次写入或读取时先补写一次，
 * 避免「界面显示已记录、重启就没了」。
 */
import { getData, saveData } from '@/plugins/storage'
import { debugLog } from '@/utils/nativeModules/utils'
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
/** 上次写盘失败标记：内存与磁盘不一致，下次机会要补写 */
let dirty = false

const setCachedHistory = (list: TVSonglistHistoryItem[]): TVSonglistHistoryItem[] => {
  cachedHistory = list
  return list
}

const runQueued = async<T>(task: () => Promise<T>): Promise<T> => {
  const next = historyQueue.then(task, task)
  historyQueue = next.catch(() => { })
  return next
}

const writeToDisk = async(list: TVSonglistHistoryItem[]): Promise<void> => {
  try {
    await saveData(TV_SONGLIST_HISTORY_KEY, list)
    dirty = false
  } catch (err) {
    dirty = true
    debugLog(`历史歌单写盘失败（下次写入会重试）：${err instanceof Error ? err.message : String(err)}`)
  }
}

const ensureLoadedUnsafe = async(): Promise<TVSonglistHistoryItem[]> => {
  if (cachedHistory !== null) {
    // 上次写盘失败：这次读取顺带补写一次
    if (dirty) await writeToDisk(cachedHistory)
    return cachedHistory
  }
  try {
    const saved = await getData<TVSonglistHistoryItem[]>(TV_SONGLIST_HISTORY_KEY)
    return setCachedHistory(normalizeSonglistHistory(saved))
  } catch {
    return setCachedHistory([])
  }
}

const persistAndBroadcastUnsafe = async(list: TVSonglistHistoryItem[]): Promise<TVSonglistHistoryItem[]> => {
  const normalized = setCachedHistory(normalizeSonglistHistory(list))
  await writeToDisk(normalized)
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
 * 埋点位置纪律：只能在播放调用点之后调用（playList 成功/发起后），
 * 不能在 openSonglist / pushTVDetailScreen 里调 —— 那是「打开」，不是「播放」。
 * 判据（是否推荐/搜索入口）在 screens/TV/songlistHistoryTrack.ts，调用方先过滤。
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

/** 当前是否有「内存有、磁盘没写成功」的待补写数据（诊断/测试用） */
export const isTVSonglistHistoryDirty = () => dirty
