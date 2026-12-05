import { test, eq, ok } from './harness'
import {
  alignTranslationByLineIndex,
  FALLBACK_TRANSLATION_SOURCES,
  parseLrcLines,
  pickFirstValidTranslation,
  resolveFallbackSources,
  validateTranslationMatch,
} from '../src/core/lyricTranslationLogic'

const makeLrc = (lines: Array<[string, string]>): string =>
  lines.map(([time, text]) => `[${time}]${text}`).join('\n')

test('LRC 解析（v1.9.33）：百分秒/毫秒/无效行/空文本处理', () => {
  // 百分秒（2 位）应补成毫秒
  const l2 = parseLrcLines('[00:12.34]hello\n[00:15.5]world')
  eq(l2.length, 2)
  eq(l2[0].time, 12340)
  eq(l2[1].time, 15500)

  // 毫秒（3 位）
  const l3 = parseLrcLines('[01:02.345]abc')
  eq(l3[0].time, 62345)

  // 无小数部分
  const l0 = parseLrcLines('[00:05]abc')
  eq(l0[0].time, 5000)

  // 元数据行（无时间轴）应忽略
  const meta = parseLrcLines('[ti:标题]\n[ar:歌手]\n[00:01.00]real line')
  eq(meta.length, 1)
  eq(meta[0].text, 'real line')

  // 纯时间轴无文本应忽略
  const empty = parseLrcLines('[00:01.00]\n[00:02.00]  \n[00:03.00]ok')
  eq(empty.length, 1)
  eq(empty[0].text, 'ok')

  // 空输入
  eq(parseLrcLines('').length, 0)
  eq(parseLrcLines(null).length, 0)
  eq(parseLrcLines(undefined).length, 0)
})

test('翻译置信度校验（v1.9.33）：行数接近且首行时间接近才通过', () => {
  const original = makeLrc([
    ['00:10.00', 'a'],
    ['00:14.00', 'b'],
    ['00:18.00', 'c'],
    ['00:22.00', 'd'],
    ['00:26.00', 'e'],
  ])

  // 完全同构 → 通过
  const same = makeLrc([
    ['00:10.00', '甲'],
    ['00:14.00', '乙'],
    ['00:18.00', '丙'],
    ['00:22.00', '丁'],
    ['00:26.00', '戊'],
  ])
  const r1 = validateTranslationMatch({ originalLrc: original, candidateTlyric: same })
  eq(r1.ok, true)
  eq(r1.tlyric, same)

  // 行数一致但首行时间差 3 秒 → 拒绝（可能是不同版本）
  const shifted = makeLrc([
    ['00:13.00', '甲'],
    ['00:17.00', '乙'],
    ['00:21.00', '丙'],
    ['00:25.00', '丁'],
    ['00:29.00', '戊'],
  ])
  const r2 = validateTranslationMatch({ originalLrc: original, candidateTlyric: shifted })
  eq(r2.ok, false)
  eq(r2.reason, 'first-time-offset')

  // 首行时间接近、末行也接近，只是中间句子少了几句（5 vs 3，少 40%）
  // v1.9.34 变更：译文**偏少**方向放宽到 50%，此处应通过（旧版按双向 20% 拒绝）
  // 注意末行必须落在同一时间点：否则会被 v1.9.34 新增的末行时间差闸拦下
  // （那是另一条规则，见 lyricTranslationMatch.test.ts）
  const short = makeLrc([
    ['00:10.00', '甲'],
    ['00:18.00', '丙'],
    ['00:26.00', '戊'],
  ])
  const r3 = validateTranslationMatch({ originalLrc: original, candidateTlyric: short })
  eq(r3.ok, true, 'v1.9.34：译文偏少 40%、末行对齐时应放行')

  // 仍要保护：候选少于 MIN_LINE_COUNT(3) 一律拒绝
  const tooShort = makeLrc([
    ['00:10.00', '甲'],
    ['00:26.00', '戊'],
  ])
  const r3b = validateTranslationMatch({ originalLrc: original, candidateTlyric: tooShort })
  eq(r3b.ok, false)
  eq(r3b.reason, 'empty-candidate')

  // 原文行数太少 → 拒绝（可能是纯音乐）
  const tiny = makeLrc([['00:10.00', 'a'], ['00:14.00', 'b']])
  const r4 = validateTranslationMatch({ originalLrc: tiny, candidateTlyric: same })
  eq(r4.ok, false)
  eq(r4.reason, 'empty-original')

  // 候选为空 → 拒绝
  const r5 = validateTranslationMatch({ originalLrc: original, candidateTlyric: '' })
  eq(r5.ok, false)
  eq(r5.reason, 'empty-candidate')

  // 候选 null → 拒绝
  const r6 = validateTranslationMatch({ originalLrc: original, candidateTlyric: null })
  eq(r6.ok, false)
})

test('翻译置信度校验（v1.9.34）：行数阈值改为单向宽容', () => {
  const original = makeLrc([
    ['00:01.00', '1'],
    ['00:02.00', '2'],
    ['00:03.00', '3'],
    ['00:04.00', '4'],
    ['00:05.00', '5'],
    ['00:06.00', '6'],
    ['00:07.00', '7'],
    ['00:08.00', '8'],
    ['00:09.00', '9'],
    ['00:10.00', '10'],
  ])
  // 10 行原文，候选 11 行 → 多 10% < 30%，通过（末行 +1 秒也在容忍内）
  const candidate11 = makeLrc([
    ['00:01.00', '1'],
    ['00:02.00', '2'],
    ['00:03.00', '3'],
    ['00:04.00', '4'],
    ['00:05.00', '5'],
    ['00:06.00', '6'],
    ['00:07.00', '7'],
    ['00:08.00', '8'],
    ['00:09.00', '9'],
    ['00:10.00', '10'],
    ['00:11.00', '11'],
  ])
  eq(validateTranslationMatch({ originalLrc: original, candidateTlyric: candidate11 }).ok, true)

  // 10 行原文，候选 7 行 → 少 30%，在「偏少 50%」容忍内；
  // 末行仍落在 00:10（与原文末行一致），否则会被末行时间差闸拦下
  const candidate7 = makeLrc([
    ['00:01.00', '1'],
    ['00:02.00', '2'],
    ['00:03.00', '3'],
    ['00:04.00', '4'],
    ['00:05.00', '5'],
    ['00:06.00', '6'],
    ['00:10.00', '10'],
  ])
  eq(validateTranslationMatch({ originalLrc: original, candidateTlyric: candidate7 }).ok, true)

  // 候选 5 行 → 少 50%（边界）→ 通过，末行仍对齐 00:10
  const candidate5 = makeLrc([
    ['00:01.00', '1'],
    ['00:03.00', '3'],
    ['00:05.00', '5'],
    ['00:07.00', '7'],
    ['00:10.00', '10'],
  ])
  eq(validateTranslationMatch({ originalLrc: original, candidateTlyric: candidate5 }).ok, true)

  // 候选 4 行 → 少 60%，超出下限 → 拒绝
  const candidate4 = makeLrc([
    ['00:01.00', '1'],
    ['00:03.00', '3'],
    ['00:05.00', '5'],
    ['00:10.00', '10'],
  ])
  const r4 = validateTranslationMatch({ originalLrc: original, candidateTlyric: candidate4 })
  eq(r4.ok, false)
  eq(r4.reason, 'line-count-mismatch')

  // 偏多方向仍严格：候选 14 行 → 多 40% > 30% → 拒绝
  const candidate14 = makeLrc([
    ['00:01.00', '1'], ['00:02.00', '2'], ['00:03.00', '3'], ['00:04.00', '4'],
    ['00:05.00', '5'], ['00:06.00', '6'], ['00:07.00', '7'], ['00:08.00', '8'],
    ['00:09.00', '9'], ['00:10.00', '10'], ['00:11.00', '11'], ['00:12.00', '12'],
    ['00:13.00', '13'], ['00:14.00', '14'],
  ])
  const r14 = validateTranslationMatch({ originalLrc: original, candidateTlyric: candidate14 })
  eq(r14.ok, false)
  eq(r14.reason, 'line-count-mismatch')
})

test('译文按行号对齐原文时间轴（v1.9.33）', () => {
  const original = makeLrc([
    ['00:10.00', 'original a'],
    ['00:14.50', 'original b'],
    ['00:18.00', 'original c'],
  ])
  const translation = makeLrc([
    ['00:10.10', '译文甲'],
    ['00:14.60', '译文乙'],
    ['00:18.10', '译文丙'],
  ])
  const aligned = alignTranslationByLineIndex(original, translation)
  const lines = aligned.split('\n')
  eq(lines.length, 3)
  // 时间轴取自原文，文本取自译文
  ok(lines[0].startsWith('[00:10.00]'))
  eq(lines[0].slice('[00:10.00]'.length), '译文甲')
  ok(lines[1].startsWith('[00:14.50]'))
  eq(lines[1].slice('[00:14.50]'.length), '译文乙')
  ok(lines[2].startsWith('[00:18.00]'))
  eq(lines[2].slice('[00:18.00]'.length), '译文丙')
})

test('译文对齐：纯文本译文也能贴上时间轴', () => {
  const original = makeLrc([
    ['00:05.00', 'a'],
    ['00:09.00', 'b'],
  ])
  const plainTranslation = '甲\n乙'
  const aligned = alignTranslationByLineIndex(original, plainTranslation)
  const lines = aligned.split('\n')
  eq(lines.length, 2)
  ok(lines[0].startsWith('[00:05.00]'))
  eq(lines[0].slice('[00:05.00]'.length), '甲')
  ok(lines[1].startsWith('[00:09.00]'))
  eq(lines[1].slice('[00:09.00]'.length), '乙')
})

test('译文对齐：空译文返回空串', () => {
  const original = makeLrc([['00:05.00', 'a']])
  eq(alignTranslationByLineIndex(original, ''), '')
  eq(alignTranslationByLineIndex(original, '   \n  '), '')
})

test('候选选择：跳过不合格项取第一个通过校验的', () => {
  const original = makeLrc([
    ['00:10.00', 'a'],
    ['00:14.00', 'b'],
    ['00:18.00', 'c'],
    ['00:22.00', 'd'],
  ])
  const badCandidate = makeLrc([['00:10.00', '只有一行']])
  const goodCandidate = makeLrc([
    ['00:10.00', '甲'],
    ['00:14.00', '乙'],
    ['00:18.00', '丙'],
    ['00:22.00', '丁'],
  ])

  const picked = pickFirstValidTranslation(original, [null, '', badCandidate, goodCandidate])
  ok(picked.includes('甲'))
  ok(picked.includes('丁'))

  // 全部不合格 → 空串
  eq(pickFirstValidTranslation(original, [null, '', badCandidate]), '')
})

test('兜底平台顺序：排除当前音源自身', () => {
  eq(FALLBACK_TRANSLATION_SOURCES, ['wy', 'kg', 'kw', 'tx'])

  // 当前是 QQ → 候选里不含 tx
  eq(resolveFallbackSources('tx'), ['wy', 'kg', 'kw'])
  // 当前是网易云 → 候选里不含 wy
  eq(resolveFallbackSources('wy'), ['kg', 'kw', 'tx'])
  // 当前是酷狗 → 候选里不含 kg
  eq(resolveFallbackSources('kg'), ['wy', 'kw', 'tx'])
  // 当前是未知音源（如咪咕）→ 全部候选可用
  eq(resolveFallbackSources('mg'), ['wy', 'kg', 'kw', 'tx'])
})
