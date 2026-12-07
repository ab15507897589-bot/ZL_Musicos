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

/**
 * 核心取链真正会「往上要」的档位（与 core/music/utils.ts 的 TRY_QUALITYS_LIST 必须一致）。
 *
 * getPlayQuality 的真实行为是：preferred 不在这三个里 → 一律 128k，压根不看 meta.qualitys。
 * 播放页要显示「此刻档位」就必须照抄这条判据，否则会出现「按钮报无损、实际 128k」。
 */
export const TRY_QUALITYS_LIST: ReadonlyArray<LX.Quality> = ['flac24bit', 'flac', '320k']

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
 * 播放页音质钮要显示的短标签 —— **与 getPlayQuality 同构**，不许有升档分支。
 *
 * 真实取链逻辑（core/music/utils.ts getPlayQuality）：
 *   1. preferred 不在 TRY_QUALITYS_LIST 里 → 直接 128k（默认设置 '128k' 就走这条）
 *   2. 否则从 preferred 往下逐档找，要求「这首歌申报了该档」且「音源也申报支持该档」
 *   3. 全都找不到 → 128k
 *
 * 这三条必须一对一照抄，否则按钮显示的档位和实际请求的不是同一个。
 * 之前这里写了升档分支（preferredRank+1 往上找）、也没看源支持，结果默认配置下
 * 「歌只申报 320k/flac」时按钮报「高清/无损」，实际播放 128k —— 用户以为设置生效了。
 *
 * @param preferred player.playQuality（用户在设置里选的首选/上限）
 * @param qualitys 这首歌的 meta.qualitys（null/空 = 本地音频，无档位概念）
 * @param supported 该音源申报支持的档位 global.lx.qualityList[musicSource]
 */
export const resolveNowPlayingQualityLabel = (params: {
  preferred: LX.Quality
  qualitys?: ReadonlyArray<{ type: LX.Quality }> | null
  supported?: ReadonlyArray<LX.Quality> | null
}): string => {
  const { preferred, qualitys, supported } = params
  // 本地音频没有 qualitys：只能报首选档（但首选档若不在 TRY 列表，实际也是 128k）
  if (!qualitys || !qualitys.length) {
    return qualityShortLabel(TRY_QUALITYS_LIST.includes(preferred) ? preferred : '128k')
  }
  const preferredRank = TRY_QUALITYS_LIST.indexOf(preferred)
  if (preferredRank < 0) return qualityShortLabel('128k')

  const trackHas = new Set(qualitys.map(item => item.type))
  const sourceSupports = supported && supported.length ? new Set(supported) : null
  for (let i = preferredRank; i < TRY_QUALITYS_LIST.length; i++) {
    const q = TRY_QUALITYS_LIST[i]
    if (!trackHas.has(q)) continue
    if (sourceSupports && !sourceSupports.has(q)) continue
    return qualityShortLabel(q)
  }
  return qualityShortLabel('128k')
}

/** 这首歌是否有音质信息（决定播放页是否渲染音质钮） */
export const hasQualityInfo = (qualitys?: ReadonlyArray<unknown> | null): boolean => (
  Array.isArray(qualitys) && qualitys.length > 0
)
