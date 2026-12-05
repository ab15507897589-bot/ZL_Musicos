/**
 * 歌词译文重取（v1.9.34）
 *
 * 为什么需要它：
 * 「歌词翻译」开关打开时，core/lyric.ts 的 toggleTranslation 只做一件事——
 * 拿 playerState.musicInfo.tlrc（现成的字符串）重排 LRC。如果当前这首歌的 tlrc 是空串
 * （QQ 源绝大多数如此），开关打开后界面上依然是空的，因为**没人去网络重取**。
 *
 * 本模块在开关 关→开 时静默重取一次当前歌曲的译文，成功后写回 store 并触发重排。
 * 放在 TV 侧而不是 core，避免 core/music ↔ core/player 形成循环依赖。
 */

import playerState from '@/store/player/state'
import { getLyricInfo } from '@/core/music'
import { setMusicInfo } from '@/core/player/playInfo'
import { toggleTranslation } from '@/core/lyric'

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

  const requestId = musicInfo.id
  try {
    const lyricInfo = await getLyricInfo({
      musicInfo: musicInfo as LX.Music.MusicInfoOnline,
      isRefresh: true,
      // 不切源：只是为了补译文，不必冒换音源导致音画不一致的风险
      onToggleSource: () => {},
    })
    // 期间切歌了就丢弃，别把 A 的译文写到 B 上
    if (playerState.playMusicInfo.musicInfo?.id !== requestId) return false
    const tlyric = lyricInfo.tlyric
    if (typeof tlyric !== 'string' || !tlyric.trim()) return false

    setMusicInfo({ tlrc: tlyric })
    global.app_event.lyricUpdated()
    // store 已更新，但 lrcTools 里缓存的 translationText 还是旧的空串，
    // 需要用当前的开关状态重新灌一次，界面才会真正出现译文。
    await toggleTranslation(true)
    return true
  } catch {
    return false
  }
}

export default refreshCurrentLyricTranslation
