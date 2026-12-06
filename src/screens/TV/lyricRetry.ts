/**
 * 歌词译文重取（P7-a / v1.9.35）
 *
 * 为什么需要它：
 * 「歌词翻译」开关打开时，core/lyric.ts 的 toggleTranslation 只做一件事——
 * 拿 playerState.musicInfo.tlrc（现成的字符串）重排 LRC。如果当前这首歌的 tlrc 是空串
 * （QQ 源绝大多数如此），开关打开后界面上依然是空的，因为**没人去网络重取**。
 *
 * P7-a 起不再单独走一条「重取整首歌词」的旁路，而是直接调 LyricResolver：
 * 它自带成功缓存与负缓存，开关反复拨动不会反复打网络。
 */

import playerState from '@/store/player/state'
import { setMusicInfo } from '@/core/player/playInfo'
import { toggleTranslation } from '@/core/lyric'
import { cacheKeyOf, describeResolution, resolveLyric } from '@/core/lyrics/LyricResolver'
import { debugLog } from '@/utils/nativeModules/utils'

/**
 * 静默重取当前播放歌曲的译文。
 *
 * 只在「在线音源 + 当前没有译文」时才动作；任何异常都静默吞掉，
 * 绝不能因为取译文失败影响开关本身的可用性。
 */
export const refreshCurrentLyricTranslation = async(): Promise<boolean> => {
  const musicInfo = playerState.playMusicInfo.musicInfo
  if (!musicInfo) return false
  // 下载条目没有 source 字段；本地音源也不需要跨源借译文
  if ('progress' in musicInfo) return false
  if (musicInfo.source === 'local') return false
  if (playerState.musicInfo.tlrc) return false

  const trackId = cacheKeyOf(musicInfo)
  try {
    const entry = await resolveLyric(musicInfo, {
      allowCrossSource: true,
      needTranslation: true,
      // 期间切歌了就丢弃，别把 A 的译文写到 B 上
      isStillCurrent: () => playerState.playMusicInfo.musicInfo?.id === musicInfo.id,
    })
    debugLog(`[歌词] 开关重取 ${describeResolution(entry, trackId)}`)
    if (playerState.playMusicInfo.musicInfo?.id !== musicInfo.id) return false
    const tlyric = entry.bundle.tlyric
    if (typeof tlyric !== 'string' || !tlyric.trim()) return false

    setMusicInfo({ tlrc: tlyric })
    // store 已更新，但 lrcTools 里缓存的 translationText 还是旧的空串，
    // 需要用当前的开关状态重新灌一次，界面才会真正出现译文。
    await toggleTranslation(true)
    return true
  } catch {
    return false
  }
}

export default refreshCurrentLyricTranslation
