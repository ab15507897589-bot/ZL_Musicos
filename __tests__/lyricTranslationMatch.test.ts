import { test, eq, ok } from './harness'
import {
  FIRST_LINE_MAX_OFFSET_MS,
  LAST_LINE_MAX_OFFSET_MS,
  LINE_COUNT_TOLERANCE,
  LINE_COUNT_TOLERANCE_SHORT,
  isLineCountAcceptable,
  isSingerCompatible,
  normalizeSinger,
  pickFirstValidTranslation,
  validateTranslationMatch,
} from '../src/core/lyricTranslationLogic'

const makeLrc = (lines: Array<[string, string]>): string =>
  lines.map(([time, text]) => `[${time}]${text}`).join('\n')

/** 造 n 行、每秒一行、从 startSec 开始的 LRC */
const makeLines = (n: number, startSec = 10, prefix = 'x'): string => {
  const out: string[] = []
  for (let i = 0; i < n; i++) {
    const sec = startSec + i
    const mm = String(Math.floor(sec / 60)).padStart(2, '0')
    const ss = String(sec % 60).padStart(2, '0')
    out.push(`[${mm}:${ss}.00]${prefix}${i}`)
  }
  return out.join('\n')
}

test('行数阈值（v1.9.34）：译文偏少单向放宽，偏多仍严格', () => {
  // 常量本身
  eq(LINE_COUNT_TOLERANCE, 0.3)
  eq(LINE_COUNT_TOLERANCE_SHORT, 0.5)

  // 译文偏少 32%（Roly-Poly 实测 44 → 30）→ 现在应通过
  ok(isLineCountAcceptable(44, 30), '44→30（少 32%）应通过')

  // 译文偏少 50%（边界）→ 通过
  ok(isLineCountAcceptable(20, 10), '20→10（少 50%）应通过')

  // 译文偏少 60% → 拒绝（低于下限）
  ok(!isLineCountAcceptable(20, 8), '20→8（少 60%）应拒绝')

  // 译文偏多 10% → 通过
  ok(isLineCountAcceptable(10, 11), '10→11（多 10%）应通过')

  // 译文偏多 35% → 拒绝（偏多方向仍按 0.3）
  ok(!isLineCountAcceptable(20, 27), '20→27（多 35%）应拒绝')

  // 任一方少于 MIN_LINE_COUNT(3) → 拒绝
  ok(!isLineCountAcceptable(2, 2), '两侧都 <3 应拒绝')
  ok(!isLineCountAcceptable(10, 2), '译文 <3 应拒绝')
})

test('行数阈值（v1.9.34）：实测样本 THAT\'S A NO NO 56→22 应拒绝', () => {
  // 56 行原文 / 22 行译文 = 少 61%，超出 0.5 下限，不能放行
  ok(!isLineCountAcceptable(56, 22), '56→22 应拒绝（译文缺太多，可能只翻了副歌的极小部分）')
})

test('末行时间差闸（v1.9.34 新增）：后半段错位必须拒绝', () => {
  // 首行对齐、行数一致，但末行相差 10 秒 → 典型「前面对得上、后半段错位」
  const original = makeLines(10, 10)
  const tailShifted = makeLrc([
    ['00:10.00', 'a'],
    ['00:11.00', 'b'],
    ['00:12.00', 'c'],
    ['00:13.00', 'd'],
    ['00:14.00', 'e'],
    ['00:15.00', 'f'],
    ['00:16.00', 'g'],
    ['00:17.00', 'h'],
    ['00:18.00', 'i'],
    ['00:30.00', 'j'],
  ])
  const r = validateTranslationMatch({ originalLrc: original, candidateTlyric: tailShifted })
  eq(r.ok, false)
  eq(r.reason, 'last-time-offset')

  // 末行只差 1 秒（< 3 秒容忍）→ 其他条件都通过时应放行
  const tailClose = makeLrc([
    ['00:10.00', 'a'],
    ['00:11.00', 'b'],
    ['00:12.00', 'c'],
    ['00:13.00', 'd'],
    ['00:14.00', 'e'],
    ['00:15.00', 'f'],
    ['00:16.00', 'g'],
    ['00:17.00', 'h'],
    ['00:18.00', 'i'],
    ['00:20.00', 'j'],
  ])
  const r2 = validateTranslationMatch({ originalLrc: original, candidateTlyric: tailClose })
  eq(r2.ok, true, '末行差 1 秒应通过')

  eq(LAST_LINE_MAX_OFFSET_MS, 3000)
  eq(FIRST_LINE_MAX_OFFSET_MS, 2000)
})

test('歌手归一（v1.9.34 新增）：多歌手/分隔符/括号不影响比对', () => {
  // 取第一个歌手 + 去符号
  eq(normalizeSinger('HUNTR/X、EJAE、AUDREY NUNA'), 'huntr')
  eq(normalizeSinger('T-ara'), 'tara')
  // 括号内的原文名整段剥离，避免混进来干扰包含判定
  eq(normalizeSinger('JEON SOMI (전소미)'), 'jeonsomi')
  eq(normalizeSinger('RESCENE (리센느)'), 'rescene')
  // 全角括号同样剥离
  eq(normalizeSinger('BESTie（비스티）'), 'bestie')
  eq(normalizeSinger(''), '')
  eq(normalizeSinger(null), '')

  // 兼容判定
  ok(isSingerCompatible('T-ara', 'T-ara'), '同名通过')
  ok(isSingerCompatible('HUNTR/X、EJAE', 'HUNTR/X'), '主歌手互相包含通过')
  ok(isSingerCompatible('JEON SOMI (전소미)', 'JEON SOMI'), '带原名的与纯英文名通过')
  ok(!isSingerCompatible('BESTie', 'T-ara'), '不同歌手拒绝')
  // 任一方为空 → 不构成否决
  ok(isSingerCompatible('', 'T-ara'), '原文歌手空则放行')
  ok(isSingerCompatible('T-ara', null), '候选歌手空则放行')
})

test('歌手闸（v1.9.34）：同名不同歌手（翻唱）必须拒绝', () => {
  const original = makeLines(10, 10)
  const candidate = makeLines(10, 10, '译文')
  // 不带歌手 → 通过（不校验）
  eq(validateTranslationMatch({ originalLrc: original, candidateTlyric: candidate }).ok, true)

  // 带歌手且不匹配 → 拒绝
  const r = validateTranslationMatch({
    originalLrc: original,
    candidateTlyric: candidate,
    originalSinger: 'T-ara',
    candidateSinger: 'BESTie',
  })
  eq(r.ok, false)
  eq(r.reason, 'singer-mismatch')

  // 带歌手且匹配 → 通过
  const r2 = validateTranslationMatch({
    originalLrc: original,
    candidateTlyric: candidate,
    originalSinger: 'JEON SOMI (전소미)',
    candidateSinger: 'JEON SOMI',
  })
  eq(r2.ok, true)
})

test('pickFirstValidTranslation（v1.9.34）：按索引取到对应的歌手做校验', () => {
  const original = makeLines(6, 10)
  const good = makeLines(6, 10, '译文')
  const candidates = ['', good]

  // 第二个候选的歌手与原文匹配 → 采用
  const picked = pickFirstValidTranslation(original, candidates, {
    originalSinger: 'T-ara',
    candidateSingers: ['BESTie', 'T-ara'],
  })
  ok(picked.length > 0, '应取到译文')
  ok(picked.includes('译文0'), '应对齐到原文时间轴并保留译文文本')

  // 若候选歌手全不匹配 → 空
  const none = pickFirstValidTranslation(original, [good], {
    originalSinger: 'T-ara',
    candidateSingers: ['BESTie'],
  })
  eq(none, '')

  // 不传 meta 时保持旧行为（只做 LRC 校验）
  ok(pickFirstValidTranslation(original, [good]).length > 0)
})
