/**
 * 歌词统一数据模型（P7-a / v1.9.35）
 *
 * 取代 v1.9.33~34 的「跨平台借 tlyric + 按行号硬贴」方案。
 * 设计来源：walkman-tv 的 LyricsFetcher / LyricParser / OtherSourceFinder——
 * 歌词以「完整 bundle」为单位流转，译文与原文按**时间戳**关联，不按下标。
 */

/** 一个音源返回的完整歌词包（结构对齐 LX.Music.LyricInfo，可直存缓存） */
export interface LyricBundle {
  lyric: string
  tlyric?: string | null
  rlyric?: string | null
  lxlyric?: string | null
}

/** 带时间轴的单行（解析中间产物） */
export interface TimedLine {
  /** 毫秒时间戳 */
  timeMs: number
  text: string
}

/** 播放器使用的统一歌词行 */
export interface LyricLine {
  id: string
  timeMs: number
  text: string
  /** 该行译文；无译文为空串 */
  translation: string
  /** 该行罗马音；无罗马音为空串 */
  roma: string
}

export type TranslationState = 'ready' | 'none' | 'pending' | 'failed'

export interface LyricDiagnostics {
  /** 跨源搜索耗时（ms） */
  searchMs?: number
  /** 单个候选取词耗时（ms） */
  lyricMs?: number
  /** 候选总数 */
  candidateCount?: number
  /** 译文覆盖率 0~1（匹配到的原文行 / 原文总行数） */
  translationCoverage?: number
  /** 译文与原文时间轴的最大偏差（ms） */
  maxTimeDriftMs?: number
  /** 整体时间轴偏移估算值（ms） */
  timelineOffsetMs?: number
  /** 放弃原因（便于排查，不进 UI） */
  rejectReason?: string
  /** 采用的候选平台 */
  matchedSource?: string
}

/** 译文合并结果 */
export interface TranslationMergeResult {
  /** 行下标 → 译文文本 */
  translations: Map<number, string>
  coverage: number
  maxTimeDriftMs: number
  timelineOffsetMs: number
  /** 译文行数（用于诊断） */
  translationLineCount: number
  originalLineCount: number
}

/** 单首歌曲的解析结果（一次性快照） */
export interface LyricResolution {
  trackId: string
  bundle: LyricBundle
  lines: LyricLine[]
  translationState: TranslationState
  diagnostics: LyricDiagnostics
}
