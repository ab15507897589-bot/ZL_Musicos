import { test, eq, ok } from './harness'
import {
  DEFAULT_MATCH_TOLERANCE_MS,
  TIME_KEY_PRECISION_MS,
  buildLyricLines,
  estimateTimelineOffset,
  formatLrcTime,
  hasTimedLyric,
  mergeTranslationByTime,
  parseTimedLines,
  serializeLyric,
  serializeRoma,
  serializeTranslation,
} from '../src/core/lyrics/LyricParser'

const makeLrc = (lines: Array<[string, string]>): string =>
  lines.map(([time, text]) => `[${time}]${text}`).join('\n')

test('LRC 解析（P7-a）：百分秒/毫秒/无小数/元数据行', () => {
  eq(TIME_KEY_PRECISION_MS, 10)
  eq(parseTimedLines('[00:12.34]hello')[0].timeMs, 12340)
  eq(parseTimedLines('[00:15.5]world')[0].timeMs, 15500)
  eq(parseTimedLines('[01:02.345]abc')[0].timeMs, 62345)
  eq(parseTimedLines('[00:05]abc')[0].timeMs, 5000)
  // 超过分钟的分钟数（如 100 分钟）也要支持
  eq(parseTimedLines('[100:00.00]long')[0].timeMs, 6_000_000)

  // 元数据行不含时间标签 → 自然跳过
  const meta = parseTimedLines('[ti:标题]\n[ar:歌手]\n[00:01.00]real line')
  eq(meta.length, 1)
  eq(meta[0].text, 'real line')

  // 纯时间轴空文本丢弃
  eq(parseTimedLines('[00:01.00]\n[00:02.00]  \n[00:03.00]ok').length, 1)

  eq(parseTimedLines('').length, 0)
  eq(parseTimedLines(null).length, 0)
  eq(parseTimedLines(undefined).length, 0)
})

test('LRC 解析（P7-a）：一行多时间标签全部展开（旧实现只取第一个）', () => {
  // 副歌重复：一句歌词挂两个时间点
  const lines = parseTimedLines('[00:10.00][01:20.00]副歌来了')
  eq(lines.length, 2)
  eq(lines[0].timeMs, 10000)
  eq(lines[0].text, '副歌来了')
  eq(lines[1].timeMs, 80000)
  eq(lines[1].text, '副歌来了')

  // 三个时间标签
  eq(parseTimedLines('[00:01.00][00:02.00][00:03.00]x').length, 3)
})

test('LRC 解析（P7-a）：[offset:] 整体平移', () => {
  // offset 正值 = 歌词提前（LRC 规范：时间轴整体往前）
  const shifted = parseTimedLines('[offset:500]\n[00:10.00]a')
  eq(shifted[0].timeMs, 10500)

  const negative = parseTimedLines('[offset:-300]\n[00:10.00]a')
  eq(negative[0].timeMs, 9700)

  // 负到 0 以下时夹紧到 0
  eq(parseTimedLines('[offset:-99999]\n[00:01.00]a')[0].timeMs, 0)
})

test('LRC 解析（P7-a）：CRLF / 空行 / 行内多空格归一', () => {
  const lrc = '[00:01.00]a\r\n\r\n[00:02.00]   b   c  \r\n'
  const lines = parseTimedLines(lrc)
  eq(lines.length, 2)
  eq(lines[1].text, 'b   c')
})

test('时间轴判断：只有含时间标签才算有效原文', () => {
  ok(hasTimedLyric('[00:01.00]a'))
  ok(!hasTimedLyric('纯文本没有时间轴'))
  ok(!hasTimedLyric(''))
  ok(!hasTimedLyric(null))
  ok(!hasTimedLyric('[ti:只有元数据]'))
})

test('译文合并（P7-a）：按时间戳关联，不按行号', () => {
  const original = makeLrc([
    ['00:10.00', 'original a'],
    ['00:14.50', 'original b'],
    ['00:18.00', 'original c'],
  ])
  // 译文行数与原文一致但时间戳略偏（真实平台常见 100~200ms 偏差）
  const translation = makeLrc([
    ['00:10.12', '译文甲'],
    ['00:14.60', '译文乙'],
    ['00:18.05', '译文丙'],
  ])
  const merged = mergeTranslationByTime(parseTimedLines(original), translation)
  eq(merged.translations.get(0), '译文甲')
  eq(merged.translations.get(1), '译文乙')
  eq(merged.translations.get(2), '译文丙')
  eq(merged.coverage, 1)
  ok(merged.maxTimeDriftMs <= DEFAULT_MATCH_TOLERANCE_MS, '偏差应在容差内')
})

test('译文合并（P7-a）：原文含元数据行也不整体错位（旧实现按行号会全错）', () => {
  // 原文带 [ti:]/[ar:]，旧实现的 alignTranslationByLineIndex 会跳过这些行
  // 但仍按下标消费译文——只要有一处偏差，后面全部错位。
  const original = makeLrc([
    ['00:10.00', 'a'],
    ['00:14.00', 'b'],
    ['00:18.00', 'c'],
  ])
  // 译文缺了第一句（只在后两句有翻译），并带元数据行
  const translation = '[ti:标题]\n[00:14.00]乙\n[00:18.00]丙'
  const merged = mergeTranslationByTime(parseTimedLines(original), translation)
  // a 没有译文，b/c 各自对上——不会出现「a 吃了乙」这种错位
  eq(merged.translations.has(0), false)
  eq(merged.translations.get(1), '乙')
  eq(merged.translations.get(2), '丙')
  ok(merged.coverage < 1 && merged.coverage > 0)
})

test('译文合并（P7-a）：同时间戳多行按队列消费，不互相覆盖', () => {
  const original = makeLrc([
    ['00:10.00', 'a'],
    ['00:20.00', 'b'],
  ])
  const translation = makeLrc([
    ['00:10.00', '甲一'],
    ['00:10.00', '甲二'],
    ['00:20.00', '乙'],
  ])
  const merged = mergeTranslationByTime(parseTimedLines(original), translation)
  eq(merged.translations.get(0), '甲一')
  eq(merged.translations.get(1), '乙')
  // 第二条同 key 的译文不该顶掉第一句
  ok(!String(merged.translations.get(0)).includes('甲二'))
})

test('译文合并（P7-a）：超容差的译文不硬贴', () => {
  const original = makeLrc([
    ['00:10.00', 'a'],
    ['00:20.00', 'b'],
  ])
  // 译文偏了 3 秒，且没有被「整体平移」认可（样本不足）
  const translation = makeLrc([
    ['00:13.00', '甲'],
    ['00:23.00', '乙'],
  ])
  const merged = mergeTranslationByTime(parseTimedLines(original), translation)
  // 整体平移样本不足 MIN_OFFSET_SAMPLES → 不平移，容差外不贴
  eq(merged.translations.size, 0)
  eq(merged.coverage, 0)
})

test('译文合并（P7-a）：整体平移可被识别并校正', () => {
  const original = makeLrc([
    ['00:10.00', 'a'],
    ['00:20.00', 'b'],
    ['00:30.00', 'c'],
    ['00:40.00', 'd'],
    ['00:50.00', 'e'],
  ])
  // 译文整体晚 2 秒（不同版本前奏长度不同）
  const translation = makeLrc([
    ['00:12.00', '甲'],
    ['00:22.00', '乙'],
    ['00:32.00', '丙'],
    ['00:42.00', '丁'],
    ['00:52.00', '戊'],
  ])
  const estimate = estimateTimelineOffset(parseTimedLines(original), [
    ...new Set(parseTimedLines(translation).map(line => Math.round(line.timeMs / TIME_KEY_PRECISION_MS))),
  ])
  eq(estimate.offsetMs, 2000)
  ok(estimate.matched >= 4)

  const merged = mergeTranslationByTime(parseTimedLines(original), translation)
  eq(merged.coverage, 1)
  eq(merged.translations.get(0), '甲')
  eq(merged.translations.get(4), '戊')
  eq(merged.timelineOffsetMs, 2000)
})

test('译文合并（P7-a）：空译文/空原文返回 0 覆盖', () => {
  eq(mergeTranslationByTime(parseTimedLines('[00:01.00]a'), '').coverage, 0)
  eq(mergeTranslationByTime([], '[00:01.00]甲').coverage, 0)
  eq(mergeTranslationByTime(parseTimedLines('[00:01.00]a'), null).translationLineCount, 0)
})

test('buildLyricLines（P7-a）：原文+译文+罗马音同帧装配', () => {
  const bundle = {
    lyric: makeLrc([
      ['00:10.00', 'a'],
      ['00:20.00', 'b'],
    ]),
    tlyric: makeLrc([
      ['00:10.00', '甲'],
      ['00:20.00', '乙'],
    ]),
    rlyric: makeLrc([
      ['00:10.00', 'a-roma'],
      ['00:20.00', 'b-roma'],
    ]),
    lxlyric: '[00:10.00]<0,500>a',
  }
  const result = buildLyricLines(bundle)
  eq(result.lines.length, 2)
  eq(result.lines[0].text, 'a')
  eq(result.lines[0].translation, '甲')
  eq(result.lines[0].roma, 'a-roma')
  eq(result.lines[1].translation, '乙')
  eq(result.coverage, 1)
  // lxlyric 原样保留（逐字歌词不走这套合并）
  eq(result.lines[0].id, '0_10000')
})

test('buildLyricLines（P7-a）：无译文时 translation 为空串而非 undefined', () => {
  const result = buildLyricLines({ lyric: '[00:01.00]a', tlyric: null })
  eq(result.lines[0].translation, '')
  eq(result.lines[0].roma, '')
  eq(result.coverage, 0)
})

test('序列化（P7-a）：时间标签两位百分秒，可被 lrc-file-parser 归一', () => {
  eq(formatLrcTime(0), '[00:00.00]')
  eq(formatLrcTime(12_340), '[00:12.34]')
  eq(formatLrcTime(62_345), '[01:02.34]')
  // 负数夹紧
  eq(formatLrcTime(-500), '[00:00.00]')
  // 61 分钟不溢出到小时字段（mm 允许三位）
  eq(formatLrcTime(3_661_000), '[61:01.00]')
})

test('序列化（P7-a）：round-trip 后行数/时间/文本不变', () => {
  const original = makeLrc([
    ['00:10.00', 'a'],
    ['00:14.50', 'b'],
    ['00:18.00', 'c'],
  ])
  const lines = buildLyricLines({ lyric: original }).lines
  const serialized = serializeLyric(lines)
  const again = parseTimedLines(serialized)
  eq(again.length, 3)
  eq(again[1].timeMs, 14500)
  eq(again[1].text, 'b')
})

test('序列化（P7-a）：译文/罗马音只输出有值的行', () => {
  const lines = buildLyricLines({
    lyric: makeLrc([
      ['00:10.00', 'a'],
      ['00:20.00', 'b'],
    ]),
    tlyric: '[00:20.00]乙',
    rlyric: '[00:10.00]a-roma',
  }).lines
  const t = serializeTranslation(lines)
  eq(t.split('\n').length, 1)
  ok(t.includes('乙'))
  const r = serializeRoma(lines)
  eq(r.split('\n').length, 1)
  ok(r.includes('a-roma'))
})
