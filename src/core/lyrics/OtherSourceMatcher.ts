/**
 * 跨源候选搜索与排序（P7-a / v1.9.35）—— **纯逻辑，零网络依赖**
 *
 * 直接对应 walkman-tv `OtherSourceFinder.kt:40-93` 的 `rank()`。
 *
 * 与旧实现（已废弃的 core/lyricTranslation.ts）的关键差异：
 * 1. **候选排序移植 Walkman**：先按时长/歌名/歌手/专辑过滤，再按 9 级谓词排列，
 *    而不是 `slice(0,3)` 后碰运气。
 * 2. 多歌手用「排序后比较」，避免 `T-ara、孝敏` 与 `孝敏、T-ara` 被判为不同。
 *
 * 真正发请求的 `searchOtherSources` 在 OtherSourceSearch.ts（那里才 import musicSdk），
 * 这样本文件可以被单测直接 import，不会把 React Native 运行时拖进来。
 */

/** Walkman `maxIntervalDiff` 默认 5 秒；跨源取词放宽到 10 秒（LyricsFetcher 用法） */
export const DEFAULT_MAX_INTERVAL_DIFF_SEC = 10
/** 搜索每个平台返回的条数上限 */
export const SEARCH_LIMIT_PER_SOURCE = 10

/** 搜索入参（与 findMusic 的入参结构一致） */
export interface MatcherQuery {
  name: string
  singer: string
  albumName?: string
  /** mm:ss */
  interval?: string
  /** 当前音源，搜索时会排除它 */
  source: string
}

/** 候选曲目（保留 SDK 原始对象，取词时需要 songmid/hash 等字段） */
export interface MatcherCandidate {
  raw: any
  source: string
  name: string
  singer: string
  albumName: string
  durationSec: number
  /** 命中级别，数字越小越可信；用于日志 */
  rankClass: number
}

const SINGER_SPLIT_RXP = /[、&;；/,，|]/
const DROP_CHARS_RXP = /[\s'.,，&"、()（）`~\-<>|/\[\]!！]/g

/** 多歌手排序后拼接，抵消顺序差异（Walkman `sortSingle`） */
export const sortSingle = (singer?: string | null): string => {
  const value = String(singer ?? '')
  if (!SINGER_SPLIT_RXP.test(value)) return value
  return value.replace(SINGER_SPLIT_RXP, '、').split('、').sort().join('、')
}

/** 去空格与标点后小写（Walkman `filterStr`） */
export const filterStr = (value?: string | null): string =>
  String(value ?? '').replace(DROP_CHARS_RXP, '').toLowerCase()

/** `mm:ss` / `hh:mm:ss` → 秒；无值返回 0 */
export const intervalToSeconds = (interval?: string | number | null): number => {
  if (interval == null || interval === '') return 0
  if (typeof interval === 'number') return Number.isFinite(interval) ? Math.round(interval) : 0
  const parts = String(interval).split(':')
  let total = 0
  let unit = 1
  while (parts.length) {
    total += (parseInt(parts.pop() as string, 10) || 0) * unit
    unit *= 60
  }
  return total
}

interface Annotated {
  candidate: MatcherCandidate
  fName: string
  fSinger: string
  fAlbum: string
  fInterval: number
}

const annotate = (raw: any): Annotated => {
  const candidate: MatcherCandidate = {
    raw,
    source: String(raw?.source ?? ''),
    name: String(raw?.name ?? ''),
    singer: String(raw?.singer ?? ''),
    albumName: String(raw?.albumName ?? ''),
    durationSec: intervalToSeconds(raw?.interval),
    rankClass: 99,
  }
  return {
    candidate,
    fName: filterStr(candidate.name),
    fSinger: filterStr(sortSingle(candidate.singer)),
    fAlbum: filterStr(candidate.albumName),
    fInterval: candidate.durationSec,
  }
}

/**
 * Walkman `rank()` 的完整移植。
 *
 * 每个平台先各自挑一条最可信的候选（三级命中），所有平台的命中再按 9 级谓词
 * 全局重排——这样「歌名精确 + 歌手精确」永远排在「只是时长接近」前面。
 */
export const rankCandidates = (
  groups: Map<string, any[]>,
  query: MatcherQuery,
  maxIntervalDiffSec = DEFAULT_MAX_INTERVAL_DIFF_SEC,
): MatcherCandidate[] => {
  const fName = filterStr(query.name)
  const fSinger = filterStr(sortSingle(query.singer))
  const fAlbum = filterStr(query.albumName ?? '')
  const fInterval = intervalToSeconds(query.interval)

  const intervalOk = (intv: number): boolean => {
    if (!fInterval && !intv) return true
    const a = fInterval || intv
    const b = intv || fInterval
    return Math.abs(a - b) <= maxIntervalDiffSec
  }
  const includesName = (name: string) => (fName ? fName.includes(name) || name.includes(fName) : false)
  const includesSinger = (singer: string) => (fSinger ? fSinger.includes(singer) || singer.includes(fSinger) : true)
  const equalsAlbum = (album: string) => (fAlbum ? album === fAlbum : true)

  const picked: Annotated[] = []
  for (const list of groups.values()) {
    if (!Array.isArray(list) || !list.length) continue
    const annotated = list.filter(raw => raw && raw.source && raw.name).map(annotate)
    const intervalFiltered = annotated.filter(item => intervalOk(item.fInterval))
    const pool = intervalFiltered.length ? intervalFiltered : annotated

    const hit1 = pool.find(item => item.fName === fName && includesSinger(item.fSinger))
    if (hit1) { picked.push(hit1); continue }
    const hit2 = pool.find(item => item.fSinger === fSinger && includesName(item.fName))
    if (hit2) { picked.push(hit2); continue }
    const hit3 = pool.find(item => equalsAlbum(item.fAlbum) && includesSinger(item.fSinger) && includesName(item.fName))
    if (hit3) { picked.push(hit3); continue }
  }
  if (!picked.length) return []

  // 9 级谓词：越靠前越可信
  const predicates: Array<[number, (item: Annotated) => boolean]> = [
    [0, item => item.fSinger === fSinger && item.fName === fName && intervalOk(item.fInterval)],
    [1, item => item.fName === fName && item.fSinger === fSinger && item.fAlbum === fAlbum],
    [2, item => item.fSinger === fSinger && item.fName === fName],
    [3, item => item.fName === fName && intervalOk(item.fInterval)],
    [4, item => item.fSinger === fSinger && intervalOk(item.fInterval)],
    [5, item => intervalOk(item.fInterval)],
    [6, item => item.fName === fName],
    [7, item => item.fSinger === fSinger],
    [8, item => item.fAlbum === fAlbum],
  ]

  const remaining = [...picked]
  const out: MatcherCandidate[] = []
  for (const [rankClass, predicate] of predicates) {
    const matched = remaining.filter(predicate)
    if (!matched.length) continue
    for (const item of matched) {
      item.candidate.rankClass = rankClass
      out.push(item.candidate)
    }
    const ids = new Set(matched.map(item => item.candidate.raw))
    for (let i = remaining.length - 1; i >= 0; i--) {
      if (ids.has(remaining[i].candidate.raw)) remaining.splice(i, 1)
    }
  }
  for (const item of remaining) {
    item.candidate.rankClass = 9
    out.push(item.candidate)
  }
  return out
}

/** 搜索结果分组：source → 原始列表 */
export const groupBySource = (lists: any[]): Map<string, any[]> => {
  const groups = new Map<string, any[]>()
  for (const entry of lists) {
    const source = String(entry?.source ?? '')
    if (!source) continue
    if (!Array.isArray(entry?.list)) continue
    groups.set(source, entry.list)
  }
  return groups
}

/** 供诊断使用：把候选压成一行短标签 */
export const describeCandidate = (candidate: MatcherCandidate): string =>
  `${candidate.source}:${candidate.name}/${candidate.singer}/${candidate.albumName}@${candidate.durationSec}s#${candidate.rankClass}`
