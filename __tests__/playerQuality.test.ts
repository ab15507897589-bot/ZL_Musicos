import { test, eq, ok } from './harness'
import {
  QUALITY_OPTIONS,
  TRY_QUALITYS_LIST,
  getMaxSupportedQuality,
  hasQualityInfo,
  qualityLabel,
  qualityShortLabel,
  resolveNowPlayingQualityLabel,
} from '../src/screens/TV/playerQuality'

test('音质（P6）：四档顺序从低到高，短标签不重复', () => {
  eq(QUALITY_OPTIONS.map(o => o.q), ['128k', '320k', 'flac', 'flac24bit'])
  const shorts = QUALITY_OPTIONS.map(o => o.short)
  eq(new Set(shorts).size, shorts.length, '短标签不能撞车（播放页圆钮只有两三个字）')
})

test('音质（P6修）：TRY_QUALITYS_LIST 必须与 core/music/utils.ts 完全一致', () => {
  // 这是本组最重要的断言：一旦两处漂移，按钮报的档位就会和实际请求的不是同一个
  eq([...TRY_QUALITYS_LIST], ['flac24bit', 'flac', '320k'])
  ok(!TRY_QUALITYS_LIST.includes('128k' as LX.Quality), 'getPlayQuality 对 128k 直接短路，不在 TRY 列表里')
})

test('音质（P6）：未知档位原样回显，不返回 undefined', () => {
  eq(qualityLabel('wav' as LX.Quality), 'wav')
  eq(qualityShortLabel('ape' as LX.Quality), 'ape')
})

test('音质（P6）：取当前音源申报的最高档', () => {
  eq(getMaxSupportedQuality({ kw: ['128k', '320k'], tx: ['128k', '320k', 'flac'] }), 'flac')
  eq(getMaxSupportedQuality({ kw: ['128k'] }), '128k')
})

test('音质（P6）：qualityList 空/缺省 → null', () => {
  eq(getMaxSupportedQuality(null), null)
  eq(getMaxSupportedQuality(undefined), null)
  eq(getMaxSupportedQuality({}), null)
  eq(getMaxSupportedQuality({ kw: [] }), null)
})

test('音质（P6）：hasQualityInfo 只认非空数组', () => {
  ok(hasQualityInfo([{ type: 'flac' }]))
  ok(!hasQualityInfo([]))
  ok(!hasQualityInfo(null))
  ok(!hasQualityInfo(undefined))
})

// ── 以下三条是 P6 审查修的「真回归」：旧实现会失败 ─────────────────────

test('音质（P6修）：首选 128k + 歌只申报 320k/flac → 必须报「流畅」，不得升档', () => {
  // getPlayQuality('128k', ...) 直接 return '128k'（128k 不在 TRY 列表，压根不看 qualitys）
  // 旧实现走了升档分支，会报「高清」/「无损」 —— 用户以为设置生效，实际 128k
  eq(
    resolveNowPlayingQualityLabel({
      preferred: '128k',
      qualitys: [{ type: '320k' }, { type: 'flac' }],
      supported: ['128k', '320k', 'flac'],
    }),
    '流畅',
  )
})

test('音质（P6修）：源不支持该档 → 降档，不能报歌自己声明的档', () => {
  // 歌申报 flac，但音源只支持到 320k → getPlayQuality 会降到 320k
  eq(
    resolveNowPlayingQualityLabel({
      preferred: 'flac',
      qualitys: [{ type: '320k' }, { type: 'flac' }],
      supported: ['128k', '320k'],
    }),
    '高清',
  )
})

test('音质（P6修）：源支持且歌支持 → 报首选档（正例，别把功能修死）', () => {
  eq(
    resolveNowPlayingQualityLabel({
      preferred: 'flac',
      qualitys: [{ type: '320k' }, { type: 'flac' }],
      supported: ['128k', '320k', 'flac', 'flac24bit'],
    }),
    '无损',
  )
})

test('音质（P6修）：全都不匹配 → 兜底 128k，不吐原始码', () => {
  eq(
    resolveNowPlayingQualityLabel({
      preferred: 'flac24bit',
      qualitys: [{ type: '128k' }],
      supported: ['128k'],
    }),
    '流畅',
  )
})

test('音质（P6修）：supported 缺省（源未初始化）时不因此降档，只按歌的声明判', () => {
  eq(
    resolveNowPlayingQualityLabel({
      preferred: 'flac',
      qualitys: [{ type: '320k' }, { type: 'flac' }],
      supported: null,
    }),
    '无损',
  )
})

test('音质（P6修）：本地音频（无 qualitys）→ 首选档在 TRY 内报首选，否则报 128k', () => {
  eq(resolveNowPlayingQualityLabel({ preferred: 'flac', qualitys: null }), '无损')
  eq(resolveNowPlayingQualityLabel({ preferred: '128k', qualitys: null }), '流畅')
  eq(resolveNowPlayingQualityLabel({ preferred: '128k', qualitys: [] }), '流畅')
})

test('音质（P6修）：首选是 TRY 之外的档（192k/ape/wav）→ 实际就是 128k', () => {
  eq(
    resolveNowPlayingQualityLabel({
      preferred: '192k' as LX.Quality,
      qualitys: [{ type: '320k' }, { type: 'flac' }],
      supported: ['320k', 'flac'],
    }),
    '流畅',
  )
})
