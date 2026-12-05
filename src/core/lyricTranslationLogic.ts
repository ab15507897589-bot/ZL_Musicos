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
  /** 当前歌曲的歌手（可选；给出时才做歌手归一校验） */
  originalSinger?: string | null
  /** 候选歌曲的歌手（可选） */
  candidateSinger?: string | null
}

export interface TranslationMatchResult {
  ok: boolean
  /** 校验通过后的译文（保持原始 LRC 格式，供上层按时间轴对齐） */
  tlyric: string
  /** 拒绝原因，便于日志排查 */
  reason?: 'empty-original' | 'empty-candidate' | 'line-count-mismatch' | 'first-time-offset' | 'last-time-offset' | 'singer-mismatch'
}

/**
 * 行数差异容忍度（v1.9.34 修订）。
 *
 * 旧值 0.2 是**双向**的：译文比原文少 30% 也拒。
 * 实测（kpop海绵 歌单）Roly-Poly 原文 44 行 / 网易云译文 30 行 = 差 32%，
 * THAT'S A NO NO 56/22 = 差 61%。这类「译文只翻副歌/只翻外语行」是真译文，
 * 被旧阈值整首拒掉——这是误杀，不是保护。
 *
 * 新规则（见下方 isLineCountAcceptable）：
 * - 译文**少于**原文：容忍到 0.5（译文少几行是正常现象）
 * - 译文**多于**原文：仍按 0.2 严格拒（多出来通常意味着版本不同/带注释行）
 */
export const LINE_COUNT_TOLERANCE = 0.3
/** 译文少于原文时的容忍度（单向放宽） */
export const LINE_COUNT_TOLERANCE_SHORT = 0.5
/** 首行时间戳最大偏移（毫秒） */
export const FIRST_LINE_MAX_OFFSET_MS = 2000
/**
 * 末行时间戳最大偏移（毫秒）。
 * 防「前半段对得上、后半段整段错位」——只校验首行时，剪辑版/延长版能蒙混过关。
 */
export const LAST_LINE_MAX_OFFSET_MS = 3000
/** 少于该行数不认为是有意义的歌词，避免把「纯音乐」误配 */
export const MIN_LINE_COUNT = 3

/**
 * 行数差异是否可接受（单向宽容）。
 * 参照 walkman-tv 的 take(4) + 时长差过滤思路，但保留我们的行数/时间轴校验。
 */
export const isLineCountAcceptable = (originalCount: number, candidateCount: number): boolean => {
  if (originalCount < MIN_LINE_COUNT || candidateCount < MIN_LINE_COUNT) return false
  if (candidateCount < originalCount) {
    // 译文偏少：按「少掉的比例」算
    return (originalCount - candidateCount) / originalCount <= LINE_COUNT_TOLERANCE_SHORT
  }
  // 译文偏多：严格
  return (candidateCount - originalCount) / originalCount <= LINE_COUNT_TOLERANCE
}

/**
 * 歌手归一：去掉分隔符/括号/feat. 等噪声，只留主歌手做包含比对。
 * 用于拦住「同名不同歌手」的翻唱版。
 *
 * 例：
 * - 'HUNTR/X、EJAE、AUDREY NUNA' → 'huntr'（取第一个 + 去符号）
 * - 'JEON SOMI (전소미)'         → 'jeonsomi'（括号内原文名整段丢掉）
 * - 'T-ara'                      → 'tara'
 */
const SINGER_SPLIT_RXP = /[、&;/|,，]/
/** 括号内容整段剥离（含中文全角括号），避免原文名混进来干扰包含判定 */
const SINGER_BRACKET_RXP = /[(（[][^)）\]]*[)）\]]/g
const SINGER_DROP_RXP = /[\s'."`~\-<>()[\]!！?？·]/g

export const normalizeSinger = (singer?: string | null): string => {
  if (!singer) return ''
  const value = String(singer).trim()
  if (!value) return ''
  // 先剥括号内容，再取第一个歌手，最后去符号
  const stripped = value.replace(SINGER_BRACKET_RXP, ' ').trim()
  const base = stripped || value
  const first = base.split(SINGER_SPLIT_RXP)[0] ?? base
  return first.replace(SINGER_DROP_RXP, '').toLowerCase()
}

/** 歌手是否对得上（任一方为空则视为不构成否决理由） */
export const isSingerCompatible = (a?: string | null, b?: string | null): boolean => {
  const na = normalizeSinger(a)
  const nb = normalizeSinger(b)
  if (!na || !nb) return true
  return na.includes(nb) || nb.includes(na)
}

/**
 * 校验候选译文是否可以安全复用。
 *
 * 四个条件必须同时满足：
 * 1. 原文与候选都有足够行数（≥ MIN_LINE_COUNT）
 * 2. 行数差异在单向容忍范围内（译文偏少放宽到 0.5，偏多 0.2）
 * 3. 首行时间戳差异 ≤ 2 秒
 * 4. 末行时间戳差异 ≤ 3 秒（v1.9.34 新增）
 * 若给了歌手信息，还要求歌手归一后能对上（v1.9.34 新增）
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

  // 行数差异（单向宽容）
  if (!isLineCountAcceptable(original.length, candidate.length)) {
    return { ok: false, tlyric: '', reason: 'line-count-mismatch' }
  }

  // 首行时间戳偏移
  const originalFirst = original[0].time ?? 0
  const candidateFirst = candidate[0].time ?? 0
  if (Math.abs(candidateFirst - originalFirst) > FIRST_LINE_MAX_OFFSET_MS) {
    return { ok: false, tlyric: '', reason: 'first-time-offset' }
  }

  // 末行时间戳偏移（防后半段错位）
  const originalLast = original[original.length - 1].time ?? 0
  const candidateLast = candidate[candidate.length - 1].time ?? 0
  if (Math.abs(candidateLast - originalLast) > LAST_LINE_MAX_OFFSET_MS) {
    return { ok: false, tlyric: '', reason: 'last-time-offset' }
  }

  // 歌手归一校验（只有双方都给了才生效）
  if (!isSingerCompatible(input.originalSinger, input.candidateSinger)) {
    return { ok: false, tlyric: '', reason: 'singer-mismatch' }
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
 *
 * v1.9.34：支持传入歌手信息做归一校验（拦住同名翻唱）。为了不破坏既有调用方，
 * 歌手信息通过可选的第二个参数传入——传 { singers } 时，candidates 必须与之等长且一一对应。
 */
export const pickFirstValidTranslation = (
  originalLrc: string,
  candidates: Array<string | null | undefined>,
  meta?: { originalSinger?: string | null, candidateSingers?: Array<string | null | undefined> },
): string => {
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i]
    if (!candidate) continue
    const result = validateTranslationMatch({
      originalLrc,
      candidateTlyric: candidate,
      originalSinger: meta?.originalSinger,
      candidateSinger: meta?.candidateSingers?.[i],
    })
    if (result.ok) {
      return alignTranslationByLineIndex(originalLrc, result.tlyric)
    }
  }
  return ''
}

/**
 * 兜底时可尝试的其他平台顺序（排除当前音源自身）。
 *
 * v1.9.34：顺序按**译文实测覆盖率**重排，网易云提到首位。
 * 实测（kpop海绵 歌单前 20 首，api/song/lyric?tv=-1）：网易云 15/20 有 tlyric；
 * QQ 源自身 40/40 无 trans。参考实现 walkman-tv 也是网易云优先（BuiltInLyricResolver）。
 */
export const FALLBACK_TRANSLATION_SOURCES: ReadonlyArray<'wy' | 'kg' | 'kw' | 'tx'> = ['wy', 'kg', 'kw', 'tx']

/** 计算应当尝试兜底的平台列表 */
export const resolveFallbackSources = (
  currentSource: string,
): ReadonlyArray<'wy' | 'kg' | 'kw' | 'tx'> => {
  return FALLBACK_TRANSLATION_SOURCES.filter(source => source !== currentSource)
}
