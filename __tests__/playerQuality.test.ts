import { test, eq, ok } from './harness'
import {
  QUALITY_OPTIONS,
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

test('音质（P6）：未知档位原样回显，不返回 undefined', () => {
  eq(qualityLabel('wav' as LX.Quality), 'wav')
  eq(qualityShortLabel('ape' as LX.Quality), 'ape')
})

test('音质（P6）：取当前音源申报的最高档', () => {
  eq(getMaxSupportedQuality({ kw: ['128k', '320k'], tx: ['128k', '320k', 'flac'] }), 'flac')
  eq(getMaxSupportedQuality({ kw: ['128k'] }), '128k')
})

test('音质（P6）：qualityList 空/缺省 → null，由调用方决定文案', () => {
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

test('音质（P6）：播放页标签跟随「这首歌真有的档」而非首选档', () => {
  // 首选 flac，但这首歌只有 320k → 显示 高清
  eq(resolveNowPlayingQualityLabel({ preferred: 'flac', qualitys: [{ type: '128k' }, { type: '320k' }] }), '高清')
})

test('音质（P6）：首选档这首歌有 → 直接显示首选档', () => {
  eq(resolveNowPlayingQualityLabel({ preferred: 'flac24bit', qualitys: [{ type: 'flac' }, { type: 'flac24bit' }] }), 'Hi-Res')
})

test('音质（P6）：无 qualitys（本地音频）→ 退回首选档短标签', () => {
  eq(resolveNowPlayingQualityLabel({ preferred: 'flac', qualitys: null }), '无损')
  eq(resolveNowPlayingQualityLabel({ preferred: '320k', qualitys: [] }), '高清')
})

test('音质（P6）：首选档比所有可用档都低时，报最低可用档', () => {
  // 首选 128k，但这首歌只申报了 flac（少见但可能：源只返回高档）
  eq(resolveNowPlayingQualityLabel({ preferred: '128k', qualitys: [{ type: 'flac' }] }), '无损')
})

test('音质（P6）：qualitys 里全是未知档 → 回显第一个，不崩', () => {
  eq(resolveNowPlayingQualityLabel({ preferred: '320k', qualitys: [{ type: 'wav' as LX.Quality }] }), 'wav')
})
