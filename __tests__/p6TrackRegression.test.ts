import { test, eq, ok } from './harness'
import {
  RECORD_THROTTLE_MS,
  resolveSonglistHistoryPayload,
  shouldSkipByThrottle,
} from '../src/screens/TV/songlistHistoryTrack'

/**
 * P6 审查修复回归：历史歌单埋点判据 + 节流。
 *
 * 判据抽出来共用是这次修的关键 —— 原先只在 Detail 里判，
 * 搜索结果「播放全部」直接调 playList 不经 Detail，那条路整条漏记。
 */

test('埋点判据（P6修）：只认 home / search 两个入口', () => {
  const base = { id: '123', source: 'kw', name: '某歌单' }
  ok(resolveSonglistHistoryPayload({ ...base, from: 'home' }))
  ok(resolveSonglistHistoryPayload({ ...base, from: 'search' }))
  eq(resolveSonglistHistoryPayload({ ...base, from: undefined }), null, '历史卡点开（不带 from）不得重复记录')
  eq(resolveSonglistHistoryPayload({ ...base, from: 'board' as any }), null)
  eq(resolveSonglistHistoryPayload({ ...base, from: 'mylist' as any }), null)
})

test('埋点判据（P6修）：缺 id / 缺 source 一律不记', () => {
  eq(resolveSonglistHistoryPayload({ from: 'home', source: 'kw', name: 'x' }), null)
  eq(resolveSonglistHistoryPayload({ from: 'home', id: '1', name: 'x' }), null)
  eq(resolveSonglistHistoryPayload({ from: 'home', id: '', source: 'kw', name: 'x' }), null)
  eq(resolveSonglistHistoryPayload({ from: 'home', id: '  ', source: 'kw', name: 'x' }), null)
  eq(resolveSonglistHistoryPayload({ from: 'home', id: '1', source: '', name: 'x' }), null)
})

test('埋点判据（P6修）：字段裁剪（去空白、空串不占位）', () => {
  const out = resolveSonglistHistoryPayload({
    from: 'search',
    id: ' 42 ',
    source: ' wy ',
    name: '  周杰伦精选  ',
    author: '   ',
    cover: '  https://img/x.jpg  ',
    playCount: '',
  })
  ok(out)
  eq(out!.id, '42')
  eq(out!.source, 'wy')
  eq(out!.name, '周杰伦精选')
  eq(out!.author, undefined, '全空白作者不该写成空串')
  eq(out!.cover, 'https://img/x.jpg')
  eq(out!.playCount, undefined)
})

test('埋点判据（P6修）：名字缺失兜底成「未知歌单」而不是空串', () => {
  const out = resolveSonglistHistoryPayload({ from: 'home', id: '1', source: 'kw' })
  ok(out)
  eq(out!.name, '未知歌单')
})

test('节流（P6修）：同 key 60s 内跳过，超时后允许', () => {
  const last = { key: 'kw__1', at: 1000 }
  ok(shouldSkipByThrottle(last, 'kw__1', 1000 + 1000), '1s 后同歌单 → 跳过（媒体键反复播不重复写盘）')
  ok(shouldSkipByThrottle(last, 'kw__1', 1000 + RECORD_THROTTLE_MS - 1))
  ok(!shouldSkipByThrottle(last, 'kw__1', 1000 + RECORD_THROTTLE_MS), '刚好 60s → 放行')
  ok(!shouldSkipByThrottle(last, 'kw__1', 1000 + RECORD_THROTTLE_MS + 1))
})

test('节流（P6修）：换歌单不受上一个的节流影响', () => {
  const last = { key: 'kw__1', at: 1000 }
  ok(!shouldSkipByThrottle(last, 'kw__2', 1500), '不同歌单立刻记录')
  ok(!shouldSkipByThrottle(last, 'wy__1', 1500), '同 id 不同平台也算不同歌单')
})

test('节流（P6修）：空记录 / 空 key 一律放行（首次记录）', () => {
  ok(!shouldSkipByThrottle(null, 'kw__1', 1000))
  ok(!shouldSkipByThrottle(undefined, 'kw__1', 1000))
  ok(!shouldSkipByThrottle({ key: '', at: 0 }, 'kw__1', 1000))
})
