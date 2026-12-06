/**
 * 音质档位的展示与选择逻辑（P6 从 Settings.tsx 抽出，供播放页音质钮与设置页共用）。
 *
 * 之前 QUALITY_OPTIONS / qualityLabel / getMaxSupportedQuality 是 Settings.tsx 的模块私有常量，
 * 播放页要显示「当前音质」就只能再抄一份 —— 两处各写一份，改档位必然漏一处。
 * 这里改成唯一来源，纯函数零 RN 依赖，可单测。
 */

/** 四档（与设置页原有四档一致；新增档位只改这里） */
export const QUALITY_OPTIONS: ReadonlyArray<{ q: LX.Quality, label: string, short: string }> = [
  { q: '128k', label: '流畅 · 128K', short: '流畅' },
  { q: '320k', label: '高清 · 320K', short: '高清' },
  { q: 'flac', label: '无损 · FLAC', short: '无损' },
  { q: 'flac24bit', label: 'Hi-Res · FLAC 24bit', short: 'Hi-Res' },
]

export const qualityLabel = (q: LX.Quality): string => QUALITY_OPTIONS.find(o => o.q == q)?.label ?? q

export const qualityShortLabel = (q: LX.Quality): string => QUALITY_OPTIONS.find(o => o.q == q)?.short ?? q

/**
 * 当前音源申报的最高音质。
 * global.lx.qualityList 在源初始化时填充（只覆盖使用中的源），未初始化的源要切过去用一次才知道，
 * 所以这里拿不到返回 null，由调用方决定文案。
 */
export const getMaxSupportedQuality = (qualityList?: LX.QualityList | null): LX.Quality | null => {
  const all = new Set<LX.Quality>()
  for (const qs of Object.values(qualityList ?? {})) qs?.forEach(q => all.add(q))
  for (let i = QUALITY_OPTIONS.length - 1; i >= 0; i--) {
    if (all.has(QUALITY_OPTIONS[i].q)) return QUALITY_OPTIONS[i].q
  }
  return null
}

/**
 * 播放页音质钮要显示的短标签。
 *
 * 注意区分两件事：
 * - `player.playQuality` 是**首选/上限**（用户在设置里选的档位）；
 * - 当前这首歌实际拿到的码率是 `musicInfo.meta.qualitys` 里与上限匹配的那档。
 * 播放页按钮要显示「这首歌此刻的档位」，没有 qualitys 信息（本地音频）时退回首选档。
 */
export const resolveNowPlayingQualityLabel = (params: {
  preferred: LX.Quality
  qualitys?: ReadonlyArray<{ type: LX.Quality }> | null
}): string => {
  const { preferred, qualitys } = params
  if (!qualitys || !qualitys.length) return qualityShortLabel(preferred)
  const preferredRank = QUALITY_OPTIONS.findIndex(o => o.q === preferred)
  // 从上限往下找第一个这首歌真有的档（和 getPlayQuality 的降档方向一致）
  const candidates = qualitys.map(item => item.type)
  if (preferredRank >= 0) {
    for (let i = preferredRank; i >= 0; i--) {
      const q = QUALITY_OPTIONS[i].q
      if (candidates.includes(q)) return qualityShortLabel(q)
    }
    // 上限比这首歌最低档还低：直接报它的最低档
    for (let i = preferredRank + 1; i < QUALITY_OPTIONS.length; i++) {
      const q = QUALITY_OPTIONS[i].q
      if (candidates.includes(q)) return qualityShortLabel(q)
    }
  }
  return qualityShortLabel(candidates[0])
}

/** 这首歌是否有音质信息（决定播放页是否渲染音质钮） */
export const hasQualityInfo = (qualitys?: ReadonlyArray<unknown> | null): boolean => (
  Array.isArray(qualitys) && qualitys.length > 0
)
