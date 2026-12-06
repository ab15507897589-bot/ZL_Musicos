/**
 * 歌词解析（P7-a / v1.9.35）
 *
 * 取代 lyricTranslationLogic.ts 的 parseLrcLines / alignTranslationByLineIndex。
 *
 * 与旧实现的关键差异（对应方案 4.3）：
 * 1. 一行多个时间标签全部展开（`[00:10.00][01:20.00]副歌` → 两行），旧实现只取第一个。
 * 2. 支持 `[offset:±毫秒]`，旧实现完全忽略。
 * 3. 译文按**时间戳**关联原文，不是按数组下标；同时间戳多行用队列消费，
 *    不会因为 map 单值覆盖而丢译文。
 * 4. 时间戳容差匹配是单向、最近、不可重用的，remaining 译文按时间单调补位。
 */

import type { LyricBundle, LyricLine, TimedLine } from './lyricTypes'

/** `[mm:ss]` / `[mm:ss.xx]` / `[mm:ss.xxx]` / `[h:mm:ss.xxx]` */
const TIME_TAG_RXP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
const OFFSET_TAG_RXP = /\[offset:\s*([+-]?\d+)\s*\]/i
/** extendedLyrics 的 key 精度：10ms 一档（与 lrc-file-parser 的 formatTimeLabel 对齐） */
export const TIME_KEY_PRECISION_MS = 10
/** 时间戳容差（ms）：低于此偏差视为同一句 */
export const DEFAULT_MATCH_TOLERANCE_MS = 500
/** 译文覆盖率下限：低于此值认为候选不可用（宁可没译文，也不错配） */
export const MIN_TRANSLATION_COVERAGE = 0.2
/** 判断时间轴是否整体平移所需的最小匹配行数 */
export const MIN_OFFSET_SAMPLES = 4

const normalizeText = (raw: string): string =>
  raw
    .replace(/\r\n|\r|\n/g, '\n')
    .replace(/\s+/g, ' ')
    .trim()

/** 解析时间标签分数为毫秒：'12' → 12000? 不，分秒分开算，这里只处理小数部分 */
const fracToMs = (frac?: string): number => {
  if (!frac) return 0
  // 1 位 = 百分秒、2 位 = 百分秒、3 位 = 毫秒
  const padded = frac.length === 1 ? frac + '00' : frac.length === 2 ? frac + '0' : frac.slice(0, 3)
  return parseInt(padded, 10) || 0
}

/**
 * 解析 LRC 文本为按时间升序的行数组。
 *
 * - 元数据行（`[ti:]` / `[ar:]` / `[by:]` / `[language:]` 等）不含时间标签，自然跳过；
 * - `[offset:]` 单独读取并整体平移；
 * - 空文本行丢弃（纯时间轴占位）。
 */
export const parseTimedLines = (lrc?: string | null, offsetMs = 0): TimedLine[] => {
  if (!lrc) return []
  const normalized = lrc.replace(/\r\n|\r/g, '\n')
  const lines: TimedLine[] = []

  const offsetTag = OFFSET_TAG_RXP.exec(normalized)
  const tagOffset = offsetTag ? parseInt(offsetTag[1], 10) || 0 : 0
  const shift = tagOffset + offsetMs

  for (const rawLine of normalized.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    TIME_TAG_RXP.lastIndex = 0
    const tags: Array<{ timeMs: number, end: number }> = []
    let match: RegExpExecArray | null
    while ((match = TIME_TAG_RXP.exec(line)) != null) {
      const minute = parseInt(match[1], 10) || 0
      const second = parseInt(match[2], 10) || 0
      tags.push({
        timeMs: minute * 60_000 + second * 1000 + fracToMs(match[3]) + shift,
        end: match.index + match[0].length,
      })
    }
    if (!tags.length) continue
    // 取最后一个时间标签之后的内容作为该行文本（时间标签可能连续出现多个）
    const lastEnd = tags[tags.length - 1].end
    const text = line.slice(lastEnd).trim()
    if (!text) continue
    for (const tag of tags) {
      lines.push({ timeMs: Math.max(0, tag.timeMs), text })
    }
  }

  return lines.sort((a, b) => a.timeMs - b.timeMs)
}

/** 是否含有效时间轴（用于判断能否作为原文使用） */
export const hasTimedLyric = (lrc?: string | null): boolean => parseTimedLines(lrc).length > 0

/** 时间戳归一到 key（10ms 一档），同 lrc-file-parser 的 extendedLyrics key */
export const timeKey = (timeMs: number): number => Math.round(timeMs / TIME_KEY_PRECISION_MS)

/** 把 bundle 里的译文/罗马音转成 key → 文本队列（同 key 多行按序消费） */
const buildExtendedMap = (extended?: string | null): Map<number, string[]> => {
  const map = new Map<number, string[]>()
  for (const line of parseTimedLines(extended)) {
    const key = timeKey(line.timeMs)
    const bucket = map.get(key)
    if (bucket) bucket.push(line.text)
    else map.set(key, [line.text])
  }
  return map
}

/** 从队列里按顺序取出一条（消费式） */
const shiftBucket = (map: Map<number, string[]>, key: number): string => {
  const bucket = map.get(key)
  if (!bucket || !bucket.length) return ''
  const text = bucket.shift() ?? ''
  if (!bucket.length) map.delete(key)
  return text
}

export interface LineMatch {
  /** 原文行下标 */
  index: number
  /** 命中的译文时间戳 key */
  key: number
  /** 时间偏差（ms） */
  driftMs: number
}

/**
 * 在容差范围内找最近且未被占用的译文时间戳。
 *
 * 单向、最近、不可重用——旧实现按下标硬贴，遇到「译文缺行 / 原文有元数据行」
 * 就会整体错位；这里每次匹配都消耗掉一个 key。
 */
export const matchNearestKey = (
  availableKeys: number[],
  targetTimeMs: number,
  toleranceMs = DEFAULT_MATCH_TOLERANCE_MS,
  used: Set<number>,
): LineMatch | null => {
  let best: LineMatch | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (const key of availableKeys) {
    if (used.has(key)) continue
    const distance = Math.abs(key * TIME_KEY_PRECISION_MS - targetTimeMs)
    if (distance > toleranceMs) continue
    if (distance < bestDistance) {
      bestDistance = distance
      best = { index: -1, key, driftMs: key * TIME_KEY_PRECISION_MS - targetTimeMs }
    }
  }
  return best
}

/**
 * 估算两条时间轴的整体偏移。
 *
 * 场景：候选歌词与当前歌词是同一版但整体平移（例如版权方给了带前奏的版本）。
 * 取原文每行到最近译文 key 的偏差中位数作为偏移量，要求样本足够且足够一致，
 * 否则返回 0（不做平移）。
 */
export const estimateTimelineOffset = (
  original: TimedLine[],
  translationKeys: number[],
): { offsetMs: number, matched: number } => {
  if (!original.length || !translationKeys.length) return { offsetMs: 0, matched: 0 }
  const sorted = [...translationKeys].sort((a, b) => a - b)
  const diffs: number[] = []
  let cursor = 0
  for (const line of original) {
    // 单调游标：两条时间轴都已排序，线性扫描即可
    while (cursor + 1 < sorted.length && Math.abs(sorted[cursor + 1] * TIME_KEY_PRECISION_MS - line.timeMs) <= Math.abs(sorted[cursor] * TIME_KEY_PRECISION_MS - line.timeMs)) {
      cursor++
    }
    diffs.push(sorted[cursor] * TIME_KEY_PRECISION_MS - line.timeMs)
  }
  if (diffs.length < MIN_OFFSET_SAMPLES) return { offsetMs: 0, matched: 0 }
  diffs.sort((a, b) => a - b)
  const median = diffs[Math.floor(diffs.length / 2)]
  // 偏移必须「成片一致」：超过 70% 的样本落在中位数 ±800ms 内才认可
  const inliers = diffs.filter(d => Math.abs(d - median) <= 800)
  if (inliers.length / diffs.length < 0.7) return { offsetMs: 0, matched: 0 }
  if (Math.abs(median) < 300) return { offsetMs: 0, matched: inliers.length }
  return { offsetMs: median, matched: inliers.length }
}

/**
 * 把候选译文按时间轴合并到原文行上。
 *
 * 流程：
 * 1. 用原文行与译文 key 估算整体偏移（可选）。
 * 2. 平移译文 key，再用「最近且未占用」匹配。
 * 3. 剩余未匹配译文按时间单调补到各自最近的、尚未带译文的原文行（不跨行乱贴）。
 *
 * 返回 coverage / maxTimeDrift，供上层判断是否可信。
 */
export const mergeTranslationByTime = (
  original: TimedLine[],
  translationLrc?: string | null,
  toleranceMs = DEFAULT_MATCH_TOLERANCE_MS,
): { translations: Map<number, string>, coverage: number, maxTimeDriftMs: number, timelineOffsetMs: number, translationLineCount: number } => {
  const translations = new Map<number, string>()
  const translationLines = parseTimedLines(translationLrc)
  if (!original.length || !translationLines.length) {
    return {
      translations,
      coverage: 0,
      maxTimeDriftMs: 0,
      timelineOffsetMs: 0,
      translationLineCount: translationLines.length,
    }
  }

  const rawKeys = [...new Set(translationLines.map(line => timeKey(line.timeMs)))]
  const { offsetMs } = estimateTimelineOffset(original, rawKeys)
  const shift = offsetMs ? -offsetMs : 0

  // 平移后的 key → 文本队列
  const buckets = new Map<number, string[]>()
  for (const line of translationLines) {
    const key = timeKey(line.timeMs + shift)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(line.text)
    else buckets.set(key, [line.text])
  }
  const availableKeys = [...buckets.keys()].sort((a, b) => a - b)
  const used = new Set<number>()
  let maxDrift = 0

  // 第一轮：容差内最近匹配
  for (let i = 0; i < original.length; i++) {
    const hit = matchNearestKey(availableKeys, original[i].timeMs, toleranceMs, used)
    if (!hit) continue
    const text = shiftBucket(buckets, hit.key)
    if (!text) {
      // 该 key 的译文已被前面同 key 的行取完，继续尝试下一个
      used.add(hit.key)
      continue
    }
    used.add(hit.key)
    translations.set(i, text)
    if (Math.abs(hit.driftMs) > maxDrift) maxDrift = Math.abs(hit.driftMs)
  }

  // 第二轮：剩余译文按时间单调补位——只在「前后都有原句夹住」时补，
  // 避免把结尾的版权行/翻译署名贴到歌词上
  const leftovers: Array<{ key: number, text: string }> = []
  for (const key of availableKeys) {
    const bucket = buckets.get(key)
    if (!bucket) continue
    for (const text of bucket) leftovers.push({ key, text })
  }
  leftovers.sort((a, b) => a.key - b.key)
  if (leftovers.length) {
    for (const item of leftovers) {
      const timeMs = item.key * TIME_KEY_PRECISION_MS
      // 找原文中「最后一行 timeMs <= 该译文时间」的行
      let lo = 0
      let hi = original.length - 1
      let idx = -1
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (original[mid].timeMs <= timeMs + toleranceMs) {
          idx = mid
          lo = mid + 1
        } else {
          hi = mid - 1
        }
      }
      if (idx < 0 || idx >= original.length) continue
      if (translations.has(idx)) continue
      // 必须与邻行时间接近，才算「同一句拆行」
      const drift = Math.abs(timeMs - original[idx].timeMs)
      if (drift > Math.max(toleranceMs, 1200)) continue
      translations.set(idx, item.text)
      if (drift > maxDrift) maxDrift = drift
    }
  }

  return {
    translations,
    coverage: original.length ? translations.size / original.length : 0,
    maxTimeDriftMs: Math.round(maxDrift),
    timelineOffsetMs: Math.round(offsetMs),
    translationLineCount: translationLines.length,
  }
}

/**
 * 合并 bundle 为播放器行模型。
 *
 * extendedLyrics 的装配与 lrc-file-parser 保持一致：按 10ms key 归集，
 * 一行可以有多个 extended（译文 + 罗马音），因此这里用 key → 数组，消费式取出。
 */
export const buildLyricLines = (
  bundle: LyricBundle,
  options?: { toleranceMs?: number },
): { lines: LyricLine[], coverage: number, maxTimeDriftMs: number, timelineOffsetMs: number, translationLineCount: number } => {
  const original = parseTimedLines(bundle.lyric)
  const merged = mergeTranslationByTime(original, bundle.tlyric, options?.toleranceMs)

  // 罗马音按同样规则独立合并（不复用 used 集合，语义不同）
  const romaKeys = new Map<number, string[]>(buildExtendedMap(bundle.rlyric))

  const lines: LyricLine[] = original.map((line, index) => {
    const roma = shiftBucket(romaKeys, timeKey(line.timeMs))
    return {
      id: `${index}_${line.timeMs}`,
      timeMs: line.timeMs,
      text: line.text,
      translation: normalizeText(merged.translations.get(index) ?? ''),
      roma: normalizeText(roma),
    }
  })

  return {
    lines,
    coverage: merged.coverage,
    maxTimeDriftMs: merged.maxTimeDriftMs,
    timelineOffsetMs: merged.timelineOffsetMs,
    translationLineCount: merged.translationLineCount,
  }
}

/**
 * 把行模型再序列化回 LRC 文本（写回 store / 播放引擎用）。
 *
 * 关键：输出的时间标签格式必须能被 lrc-file-parser 的 `formatTimeLabel` 归一后对上，
 * 所以统一用 `[mm:ss.xx]`（百分秒，两位）。
 */
export const formatLrcTime = (timeMs: number): string => {
  const safe = Math.max(0, Math.round(timeMs))
  const totalSec = Math.floor(safe / 1000)
  const mm = String(Math.floor(totalSec / 60)).padStart(2, '0')
  const ss = String(totalSec % 60).padStart(2, '0')
  const cs = String(Math.floor((safe % 1000) / 10)).padStart(2, '0')
  return `[${mm}:${ss}.${cs}]`
}

/** 从行模型生成原文 LRC */
export const serializeLyric = (lines: LyricLine[]): string =>
  lines.map(line => `${formatLrcTime(line.timeMs)}${line.text}`).join('\n')

/** 从行模型生成译文 LRC（只输出有译文的行） */
export const serializeTranslation = (lines: LyricLine[]): string =>
  lines.filter(line => line.translation).map(line => `${formatLrcTime(line.timeMs)}${line.translation}`).join('\n')

/** 从行模型生成罗马音 LRC（只输出有罗马音的行） */
export const serializeRoma = (lines: LyricLine[]): string =>
  lines.filter(line => line.roma).map(line => `${formatLrcTime(line.timeMs)}${line.roma}`).join('\n')
