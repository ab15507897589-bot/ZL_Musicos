import type { BoardItem } from '@/store/leaderboard/state'
import type { ListInfoItem } from '@/store/songlist/state'
import type { TVAlbumSummary, TVSingerSource } from '@/core/tvSinger'

export type TVDetailPayload =
  | {
    type: 'board'
    id: string
    source: LX.OnlineSource
    title: string
    subtitle?: string
    cover?: string | null
    playCount?: string
    board: BoardItem
  }
  | {
    type: 'songlist'
    id: string
    source: LX.OnlineSource
    title: string
    subtitle?: string
    songlist: ListInfoItem
    /**
     * 入口来源（P6 历史歌单埋点判据）：只有「推荐」或「搜索」点进来的歌单，
     * 且真的播放过，才记进历史歌单。不传（音乐馆/我的歌单等其他入口）不记录。
     */
    from?: 'home' | 'search'
  }
  | {
    type: 'album'
    id: string
    source: TVSingerSource
    title: string
    subtitle?: string
    cover?: string | null
    album: TVAlbumSummary
  }
  | {
    type: 'userlist'
    id: string
    title: string
    subtitle?: string
    source?: LX.OnlineSource
    userlist: LX.List.UserListInfo
  }

export interface TVSingerPayload {
  /** 已知歌手 ID（tx: singer_mid，wy: 数字 ID 字符串）；缺省时按 name 实时检索 */
  id?: string
  source?: TVSingerSource
  name: string
  avatar?: string
  musicCount?: number
  albumCount?: number
  /** 来源面包屑提示，如「音乐馆 · 歌手」或「歌曲详情」 */
  from?: string
}
