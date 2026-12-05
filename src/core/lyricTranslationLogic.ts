/**
 * 歌词翻译兜底（v1.9.33）
 *
 * 背景：平台歌词接口虽然都返回 tlyric 字段，但 QQ 音乐对绝大多数歌曲（尤其韩语/华语）
 * 返回空，导致 TV 端即使打开了「歌词翻译」开关也看不到译文。
 *
 * 方案：当前音源没有译文时，按「歌名 + 歌手」到其他平台找同名歌曲，取其 tlyric
 * 按时间轴对齐复用。
 *
 * 铁律：**宁可没有译文，也不能错配**。跨平台同名歌曲可能是翻唱、现场版、加速版，
 * 时间轴完全对不上。因此必须过置信度校验，不达标一律放弃。
 */

export interface LyricLineLike {
  time?: number
  text: string
}

/** 解析 LRC 文本为 [{time(ms), text}]，时间轴行才算有效行 */
export const parseLrcLines = (lrc?: string | null): LyricLineLike[] => {
  if (!lrc) return []
  const lines: LyricLineLike[] = []
  const timeRxp = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/
  for (const raw of lrc.split('\n')) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const match = timeRxp.exec(trimmed)
    if (!match) continue
    const minute = parseInt(match[1], 10)
    const second = parseInt(match[2], 10)
    const fracRaw = match[3]
    // 兼容百分秒（2 位）与毫秒（3 位）
    let ms = 0
    if (fracRaw) {
      const padded = fracRaw.length === 1 ? fracRaw + '00' : fracRaw.length === 2 ? fracRaw + '0' : fracRaw
      ms = parseInt(padded.slice(0, 3), 10)
    }
    const text = trimmed.slice(match[0].length).trim()
    if (!text) continue
    lines.push({ time: minute * 60_000 + second * 1000 + ms, text })
  }
  return lines
}

export interface TranslationMatchInput {
  /** 当前歌曲的原文歌词 */
  originalLrc?: string | null
  /** 候选歌曲的译文歌词 */
  candidateTlyric?: string | null
}

export interface TranslationMatchResult {
  ok: boolean
  /** 校验通过后的译文（保持原始 LRC 格式，供上层按时间轴对齐） */
  tlyric: string
  /** 拒绝原因，便于日志排查 */
  reason?: 'empty-original' | 'empty-candidate' | 'line-count-mismatch' | 'first-time-offset' | 'too-few-lines'
}

/** 行数差异容忍度：候选行数与原文行数之差不得超过该比例 */
export const LINE_COUNT_TOLERANCE = 0.2
/** 首行时间戳最大偏移（毫秒） */
export const FIRST_LINE_MAX_OFFSET_MS = 2000
/** 少于该行数不认为是有意义的歌词，避免把「纯音乐」误配 */
export const MIN_LINE_COUNT = 3

/**
 * 校验候选译文是否可以安全复用。
 *
 * 三个条件必须同时满足：
 * 1. 原文与候选都有足够行数（≥ MIN_LINE_COUNT）
 * 2. 行数差异不超过 LINE_COUNT_TOLERANCE（20%）
 * 3. 首行时间戳差异不超过 FIRST_LINE_MAX_OFFSET_MS（2 秒）
 *
 * 任何一条不满足 → 放弃。这是防止「播放 A 歌、显示 B 歌译文」的关键。
 */
export const validateTranslationMatch = (
  input: TranslationMatchInput,
): TranslationMatchResult => {
  const original = parseLrcLines(input.originalLrc)
  const candidate = parseLrcLines(input.candidateTlyric)

  if (original.length < MIN_LINE_COUNT) {
    return { ok: false, tlyric: '', reason: 'empty-original' }
  }
  if (candidate.length < MIN_LINE_COUNT) {
    return { ok: false, tlyric: '', reason: 'empty-candidate' }
  }

  // 行数差异：以原文行数为基准
  const diffRatio = Math.abs(candidate.length - original.length) / original.length
  if (diffRatio > LINE_COUNT_TOLERANCE) {
    return { ok: false, tlyric: '', reason: 'line-count-mismatch' }
  }

  // 首行时间戳偏移
  const originalFirst = original[0].time ?? 0
  const candidateFirst = candidate[0].time ?? 0
  if (Math.abs(candidateFirst - originalFirst) > FIRST_LINE_MAX_OFFSET_MS) {
    return { ok: false, tlyric: '', reason: 'first-time-offset' }
  }

  return { ok: true, tlyric: input.candidateTlyric ?? '' }
}

/**
 * 按行号把译文贴到原文时间轴上。
 *
 * 为什么不用时间戳精确匹配：不同平台的 LRC 时间戳精度不同（有的到百分秒，
 * 有的到毫秒，还有的整行时间戳都不同），逐时间戳对齐会大面积匹配失败。
 * 校验阶段已保证「行数接近 + 首行时间接近」，说明两版歌词结构一致，
 * 此时按行号对应是可靠且鲁棒的。
 */
export const alignTranslationByLineIndex = (
  originalLrc: string,
  translationLrc: string,
): string => {
  const originalLines = originalLrc.split('\n')
  const translationLines = translationLrc.split('\n')

  // 提取译文的纯文本行（去掉时间轴标签）
  const timeRxp = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/
  const translationTexts: string[] = []
  for (const raw of translationLines) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const match = timeRxp.exec(trimmed)
    const text = match ? trimmed.slice(match[0].length).trim() : trimmed
    if (text) translationTexts.push(text)
  }
  if (!translationTexts.length) return ''

  // 逐行复用原文的时间轴标签
  const result: string[] = []
  let translationIndex = 0
  for (const raw of originalLines) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const match = timeRxp.exec(trimmed)
    if (!match) continue
    const text = translationTexts[translationIndex]
    translationIndex += 1
    if (!text) continue
    result.push(`[${match[1]}:${match[2]}${match[3] ? '.' + match[3] : ''}]${text}`)
  }
  return result.join('\n')
}

/**
 * 从多个候选里选第一个通过校验的。
 */
export const pickFirstValidTranslation = (
  originalLrc: string,
  candidates: Array<string | null | undefined>,
): string => {
  for (const candidate of candidates) {
    if (!candidate) continue
    const result = validateTranslationMatch({
      originalLrc,
      candidateTlyric: candidate,
    })
    if (result.ok) {
      return alignTranslationByLineIndex(originalLrc, result.tlyric)
    }
  }
  return ''
}

/** 兜底时可尝试的其他平台顺序（排除当前音源自身） */
export const FALLBACK_TRANSLATION_SOURCES: ReadonlyArray<'wy' | 'kg' | 'kw' | 'tx'> = ['wy', 'kg', 'kw', 'tx']

/** 计算应当尝试兜底的平台列表 */
export const resolveFallbackSources = (
  currentSource: string,
): ReadonlyArray<'wy' | 'kg' | 'kw' | 'tx'> => {
  return FALLBACK_TRANSLATION_SOURCES.filter(source => source !== currentSource)
}
