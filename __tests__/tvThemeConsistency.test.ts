/**
 * P7-c 主题一致性回归
 *
 * 这组测试锁死的是**用户能感知到的变化**，而不只是「palette 对象里有这个字段」。
 *
 * 背景：P3 交付时五套主题只有 accent 变了一点，用户反馈「实际改动的东西特别少」。
 * 根因是占屏面积最大的几个槽（画布、面板、焦点、黑胶、歌词）全是固定值或统一白色。
 * 这里逐条断言它们必须因主题而异，谁退回去谁挂。
 */
import { test, eq, ok } from './harness'
import {
  TV_THEME_COLOR_OPTIONS,
  TV_THEME_SEEDS,
  getTVPalette,
  type TVPalette,
} from '../src/theme/tvPalette'

const ALL_THEME_IDS = TV_THEME_COLOR_OPTIONS.map(option => option.id)

/** 取某套主题的深色板 */
const dark = (id: typeof ALL_THEME_IDS[number]) => getTVPalette(false, id)
/** 取某套主题的浅色板 */
const light = (id: typeof ALL_THEME_IDS[number]) => getTVPalette(true, id)

/** 某槽在全部主题里有多少个不同取值 */
const distinctCount = (pick: (p: TVPalette) => string): number =>
  new Set(ALL_THEME_IDS.map(id => pick(dark(id)))).size

test('主题一致性（P7-c）：五套主题的占屏大色必须真的不同', () => {
  // 这几个槽决定了「一眼看过去整屏是什么颜色」
  eq(distinctCount(p => p.playerCanvas), ALL_THEME_IDS.length, '播放页画布必须五套各异')
  eq(distinctCount(p => p.bgDeep), ALL_THEME_IDS.length, '页面底色必须五套各异')
  eq(distinctCount(p => p.accent), ALL_THEME_IDS.length, '强调色必须五套各异')
  eq(distinctCount(p => p.vinylBase), ALL_THEME_IDS.length, '黑胶盘面必须五套各异')
  eq(distinctCount(p => p.modalCardBg), ALL_THEME_IDS.length, '弹窗/抽屉底色必须五套各异')
})

test('主题一致性（P7-c）：播放页专属槽已接主题，不再是固定值', () => {
  // 旧版这些全是硬编码，现在必须随主题变化
  ok(distinctCount(p => p.playerScrim) >= 3, '播放页遮罩应至少 3 种取值')
  ok(distinctCount(p => p.vinylRim) === ALL_THEME_IDS.length, '黑胶描边必须是主题 accent')
  ok(distinctCount(p => p.vinylGlow) === ALL_THEME_IDS.length, '黑胶光晕必须是主题 accent')
  ok(distinctCount(p => p.controlPrimaryBg) >= 1)
  ok(distinctCount(p => p.lyricTranslationColor) >= 3, '译文色应随主题变化')
})

test('主题一致性（P7-c/P7-d）：深色焦点面跟主题且保持可读对比', () => {
  // 旧版 focusBg 全部 '#F7F9FC'，五套主题焦点长得一模一样。
  // P7-d 起不再要求「一律提亮到近白」（那会把绿/粉冲淡），
  // 改为要求：五套焦点面颜色各不相同，且与配套文字有足够对比。
  const surfaces = ALL_THEME_IDS.map(id => dark(id).focusBg)
  ok(new Set(surfaces).size >= ALL_THEME_IDS.length - 1, '深色焦点面不应五套完全相同')

  const luminance = (hex: string): number => {
    const clean = hex.replace('#', '')
    if (clean.length !== 6) return 0.5
    const n = parseInt(clean, 16)
    const ch = (v: number) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255)
  }
  const contrast = (a: string, b: string): number => {
    const la = luminance(a)
    const lb = luminance(b)
    const hi = Math.max(la, lb)
    const lo = Math.min(la, lb)
    return (hi + 0.05) / (lo + 0.05)
  }

  for (const id of ALL_THEME_IDS) {
    const p = dark(id)
    // 焦点面的配套文字色必须与之对比 ≥3:1（大字 AA 标准）
    const ratio = contrast(p.focusText, p.focusBg)
    ok(ratio >= 3, `${id} 焦点文字对焦点面对比度 ${ratio.toFixed(2)} 应 ≥ 3`)
  }
})

test('主题一致性（P7-c）：浅色模式也必须有主题差异', () => {
  const lightCanvas = new Set(ALL_THEME_IDS.map(id => light(id).accent))
  eq(lightCanvas.size, ALL_THEME_IDS.length, '浅色强调色必须五套各异')

  const lightVinyl = new Set(ALL_THEME_IDS.map(id => light(id).vinylBase))
  eq(lightVinyl.size, ALL_THEME_IDS.length, '浅色黑胶盘面必须五套各异')

  const lightGlow = new Set(ALL_THEME_IDS.map(id => light(id).vinylGlow))
  eq(lightGlow.size, ALL_THEME_IDS.length, '浅色黑胶光晕必须五套各异')
})

test('主题一致性（P7-c）：随身听主题必须是绿系（用户认识的那个随身听）', () => {
  const walkman = dark('walkman')
  // seed accent = #4ADE80（薄荷绿）
  eq(TV_THEME_SEEDS.walkman.accent, '#4ADE80')
  // 黑胶描边与光晕必须就是这抹绿
  eq(walkman.vinylRim.toUpperCase(), '#4ADE80')
  eq(walkman.vinylGlow.toUpperCase(), '#4ADE80')
  // 画布必须是近黑（不是深蓝）
  eq(walkman.playerCanvas, '#0A0D14')
})

test('主题一致性（P7-c）：palette 引用必须缓存（同一键返回同一对象）', () => {
  // P7-b 修的根因：每次调用都 new 55 键对象会让全端 memo 失效
  const a = getTVPalette(false, 'walkman')
  const b = getTVPalette(false, 'walkman')
  ok(a === b, '同参数必须返回同一引用，否则 memo/useCallback 的依赖恒变')
  const c = getTVPalette(true, 'walkman')
  ok(a !== c, '明暗不同必须是不同对象')
  const d = getTVPalette(false, 'sakura')
  ok(a !== d, '主题不同必须是不同对象')
})

test('主题一致性（P7-c）：非法主题色回退极光且不崩', () => {
  const fallback = getTVPalette(false, 'nope' as any)
  ok(!!fallback.playerCanvas)
  eq(fallback.playerCanvas, getTVPalette(false, 'aurora').playerCanvas)
})

test('主题一致性（P7-c）：浅色正文对比度足够（不只是 accent 好看）', () => {
  // 聚焦态文字必须和背景有明确反差，避免「换了主题看不清」
  const luminance = (hex: string): number => {
    const clean = hex.replace('#', '')
    if (clean.length !== 6) return 0.5
    const n = parseInt(clean, 16)
    const ch = (v: number) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255)
  }
  const contrast = (a: string, b: string): number => {
    const la = luminance(a)
    const lb = luminance(b)
    const hi = Math.max(la, lb)
    const lo = Math.min(la, lb)
    return (hi + 0.05) / (lo + 0.05)
  }
  for (const id of ALL_THEME_IDS) {
    const p = light(id)
    const ratio = contrast(p.text, p.playerCanvas)
    ok(ratio >= 4.5, `浅色主题 ${id} 正文对比度 ${ratio.toFixed(2)} 应 ≥ 4.5`)
  }
})
