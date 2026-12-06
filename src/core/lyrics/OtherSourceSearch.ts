/**
 * 跨源搜索的网络部分（P7-a / v1.9.35）
 *
 * 与 OtherSourceMatcher.ts（纯排序逻辑）分开的原因：
 * 排序逻辑要被单测直接 import，而这里会 import musicSdk（依赖 RN 运行时）。
 *
 * 全程只有 **一次** `searchMusic` 调用（内部按平台并行，但每个平台只搜一次），
 * 取代旧实现对外层 4 个 source 各调一次 `findMusic` 的扇出。
 */

import { searchMusic } from '@/utils/musicSdk'
import {
  DEFAULT_MAX_INTERVAL_DIFF_SEC,
  SEARCH_LIMIT_PER_SOURCE,
  groupBySource,
  rankCandidates,
  type MatcherCandidate,
  type MatcherQuery,
} from './OtherSourceMatcher'

export interface SearchResult {
  candidates: MatcherCandidate[]
  searchMs: number
  sourceCount: number
}

/**
 * 搜索其他平台的同名歌曲并排序。
 *
 * 返回结果已按可信度排序，调用方按顺序取前 N 个试歌词即可。
 */
export const searchOtherSources = async(
  query: MatcherQuery,
  options?: { maxIntervalDiffSec?: number, limitPerSource?: number },
): Promise<SearchResult> => {
  const startedAt = Date.now()
  const limit = options?.limitPerSource ?? SEARCH_LIMIT_PER_SOURCE
  let lists: any[] = []
  try {
    lists = await searchMusic({
      name: query.name,
      singer: query.singer,
      source: query.source,
      limit,
    } as any) as any[]
  } catch {
    lists = []
  }
  const groups = groupBySource(Array.isArray(lists) ? lists : [])
  // 排除当前音源自身（searchMusic 内部已排除，这里再兜一层，兼容未来改动）
  groups.delete(query.source)
  const candidates = rankCandidates(groups, query, options?.maxIntervalDiffSec ?? DEFAULT_MAX_INTERVAL_DIFF_SEC)
  return {
    candidates,
    searchMs: Date.now() - startedAt,
    sourceCount: groups.size,
  }
}
