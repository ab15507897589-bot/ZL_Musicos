/**
 * 单个音源的取词适配（P7-a / v1.9.35）
 *
 * 对应 walkman-tv `BuiltInLyricResolver.kt`。
 * 职责边界：只负责「给一个候选，拿回它的完整歌词包」，不做搜索、不做合并、不做决策。
 *
 * 关于网易云（方案 2.1 已核实）：
 * - ZL 现有 `wy/lyric.js` 走 EAPI `/api/song/lyric/v1`，参数 `tv:0`，实测大部分歌曲拿不到 tlyric；
 * - Walkman 用的是 `api/song/lyric?...tv=-1`，实测高覆盖。
 * 因此这里对 `wy` 优先直连该端点，失败再回退 SDK。
 */

import musicSdk from '@/utils/musicSdk'
import { toOldMusicInfo } from '@/utils'
import { httpFetch } from '@/utils/request'
import type { LyricBundle } from './lyricTypes'
import { normalizeBundle, resolveWithTimeout } from './lyricCacheLogic'

export { hasUsableLyric, hasUsableTranslation, hasUsableRoma } from './lyricCacheLogic'

/** 网易云直连取词端点（Walkman BuiltInLyricResolver.netease 同源） */
const WY_LYRIC_URL = (songmid: string) =>
  `https://music.163.com/api/song/lyric?id=${encodeURIComponent(songmid)}&lv=1&kv=1&tv=-1`

const WY_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  Referer: 'https://music.163.com/',
}

/** 单首歌取词的超时（ms） */
export const LYRIC_FETCH_TIMEOUT_MS = 4000

/** 网易云直连取词；失败返回 null，由调用方回退 SDK */
const fetchWYDirect = async(songmid: string): Promise<LyricBundle | null> => {
  if (!songmid) return null
  try {
    const requestObj = httpFetch(WY_LYRIC_URL(songmid), { method: 'get', headers: WY_HEADERS })
    const { value, timedOut } = await resolveWithTimeout<{ body?: any }>(requestObj.promise as Promise<any>, LYRIC_FETCH_TIMEOUT_MS)
    if (timedOut) {
      // 关键：超时后真取消，别留下无主请求
      try { requestObj.cancelHttp?.() } catch { /* ignore */ }
      return null
    }
    const body = value?.body
    if (!body || body.code !== 200) return null
    const lyric = typeof body?.lrc?.lyric === 'string' ? body.lrc.lyric : ''
    if (!lyric.trim()) return null
    const readExtra = (obj: any): string | null => {
      const text = obj?.lyric
      return typeof text === 'string' && text.trim() ? text : null
    }
    return {
      lyric,
      tlyric: readExtra(body.tlyric) ?? readExtra(body.ytlrc),
      rlyric: readExtra(body.romalrc) ?? readExtra(body.yromalrc),
      lxlyric: null,
    }
  } catch {
    return null
  }
}

/** 走 SDK 取词（对齐旧实现，但改用候选自身 source） */
const fetchViaSdk = async(rawCandidate: any): Promise<LyricBundle | null> => {
  const source = String(rawCandidate?.source ?? '')
  const sdk = (musicSdk as any)[source]
  if (!sdk || typeof sdk.getLyric !== 'function') return null
  let requestObj: any
  try {
    requestObj = sdk.getLyric(toOldMusicInfo(rawCandidate))
  } catch {
    return null
  }
  if (!requestObj?.promise) return null
  const { value, timedOut } = await resolveWithTimeout<any>(requestObj.promise as Promise<any>, LYRIC_FETCH_TIMEOUT_MS)
  if (timedOut) {
    try { requestObj.cancelHttp?.() } catch { /* ignore */ }
    return null
  }
  return normalizeBundle(value)
}

/**
 * 取候选的完整歌词包。
 *
 * **必须用候选自身的 source**（P4-c 已确认的根因 1），绝不能用入参 source。
 */
export const fetchCandidateLyric = async(rawCandidate: any): Promise<LyricBundle | null> => {
  const source = String(rawCandidate?.source ?? '')
  if (!source) return null

  if (source === 'wy') {
    const songmid = String(rawCandidate?.songmid ?? rawCandidate?.meta?.songId ?? '')
    const direct = await fetchWYDirect(songmid)
    if (direct) return direct
  }

  const viaSdk = await fetchViaSdk(rawCandidate)
  if (viaSdk) return viaSdk

  // 网易云直连失败且 SDK 也失败时，再试一次直连（部分歌曲 SDK 侧字段缺失）
  if (source === 'wy') {
    const songmid = String(rawCandidate?.songmid ?? rawCandidate?.meta?.songId ?? '')
    if (songmid) return fetchWYDirect(songmid)
  }
  return null
}

/** 取当前音源自身的歌词（把 meta.songId 映射成 songmid） */
export const fetchCurrentSourceLyric = async(musicInfo: any): Promise<LyricBundle | null> =>
  fetchCandidateLyric({ ...musicInfo, songmid: musicInfo?.meta?.songId })
