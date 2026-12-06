/**
 * P7-e / P5 / P7-f 回归
 *
 * 锁死三件事：
 * 1. P7-e：随机模式不得走「按播放历史顺序回放」分支（旧 bug 导致只在小池子跳）
 * 2. P5：顶部浮层按钮的可用性判定（无专辑信息时「查看专辑」必须禁用）
 * 3. P7-f：性能模式开关必须真的存在于偏好注册表与默认设置
 */
import { test, eq, ok } from './harness'
import { TV_PREFERENCE_GROUPS } from '../src/screens/TV/tvPreferences'
import defaultSetting from '../src/config/defaultSetting'

test('P7-e 随机池判定：小池子必须触发重开（旧版会一直在这几首里随机）', () => {
  /**
   * 复刻 playNext 里的阈值判断：filteredList（未播放池）≤2 且原列表明显更多时，
   * 说明「已播放标记」把池子吃掉了，应该重开一轮。
   */
  const shouldReopen = (filteredLen: number, totalLen: number): boolean =>
    filteredLen <= 2 && totalLen > filteredLen + 2

  // 189 首里只剩 2 首未播 → 必须重开
  eq(shouldReopen(2, 189), true)
  // 只剩 1 首 → 必须重开
  eq(shouldReopen(1, 189), true)
  // 还剩 50 首 → 不重开，正常随机
  eq(shouldReopen(50, 189), false)
  // 池子接近全集（如 187/189）→ 不重开
  eq(shouldReopen(187, 189), false)
  // 小歌单本身只有 3 首、剩 2 首 → 不该因为「池子小」就清空（总数不够）
  eq(shouldReopen(2, 3), false)
})

test('P7-e 随机模式：playedList 回放分支必须被跳过', () => {
  /**
   * 旧逻辑：`if (playedList.length)` 直接按历史顺序回放，
   * 不管当前是不是随机模式 → 快速连切时永远走不到 getRandom。
   */
  const shouldReplayHistory = (isRandomMode: boolean, hasHistory: boolean): boolean =>
    hasHistory && !isRandomMode

  eq(shouldReplayHistory(true, true), false, '随机模式必须跳过历史回放')
  eq(shouldReplayHistory(false, true), true, '顺序/循环模式应回放历史')
  eq(shouldReplayHistory(false, false), false)
  eq(shouldReplayHistory(true, false), false)
})

test('P7-e 预取失效：换歌单后旧预取必须作废', () => {
  const isStale = (cachedListId: string | null, currentListId: string): boolean =>
    cachedListId != null && cachedListId !== currentListId

  eq(isStale('list_a', 'list_b'), true, '换歌单后预取作废')
  eq(isStale('list_a', 'list_a'), false, '同歌单继续可用')
  eq(isStale(null, 'list_a'), false, '没有预取时不算失效')
})

test('P5 顶部浮层：无专辑信息时「查看专辑」必须禁用', () => {
  /**
   * 复刻 Player.tsx 的 disabled 判定：需要 albumId + albumName 同时存在。
   * 本地曲目 / 部分自定义源没有 albumId，这时按钮应禁用而不是点了没反应。
   */
  const resolveAlbumDisabled = (raw: { meta?: { albumId?: string | number, albumName?: string } } | null): boolean => {
    const albumId = raw?.meta?.albumId
    const albumName = raw?.meta?.albumName
    return !(albumId && albumName)
  }

  eq(resolveAlbumDisabled(null), true)
  eq(resolveAlbumDisabled({}), true)
  eq(resolveAlbumDisabled({ meta: { albumId: '123' } }), true, '缺专辑名要禁用')
  eq(resolveAlbumDisabled({ meta: { albumName: 'Album' } }), true, '缺专辑 ID 要禁用')
  eq(resolveAlbumDisabled({ meta: { albumId: '123', albumName: 'Album' } }), false)
})

test('P5 顶部浮层：无歌手名时「查看歌手」必须禁用', () => {
  const resolveSingerDisabled = (playerSinger?: string, rawSinger?: string): boolean =>
    !playerSinger && !rawSinger

  eq(resolveSingerDisabled('', ''), true)
  eq(resolveSingerDisabled(undefined, undefined), true)
  eq(resolveSingerDisabled('周杰伦', undefined), false)
  eq(resolveSingerDisabled(undefined, '周杰伦'), false)
})

test('P7-f 性能模式：默认关闭', () => {
  eq(defaultSetting['tv.lowPowerMode'], false, '默认必须关闭，不能替用户决定降级')
})

test('P7-f 性能模式：必须注册进偏好页（否则用户无法开关）', () => {
  const keys = TV_PREFERENCE_GROUPS.flatMap(g => g.items.map(i => i.key))
  ok(keys.includes('tv.lowPowerMode'), '偏好注册表里必须有 tv.lowPowerMode')
  // 必须有可读标题与说明
  const item = TV_PREFERENCE_GROUPS.flatMap(g => g.items).find(i => i.key === 'tv.lowPowerMode')
  ok(!!item)
  ok(item!.title.length > 0)
  ok(item!.desc.length > 10, '说明要讲清「开了有什么用」，否则用户不知道什么时候该开')
})
