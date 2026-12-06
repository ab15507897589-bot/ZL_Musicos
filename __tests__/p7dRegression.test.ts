/**
 * P7-d 回归：把本轮实测确认的 bug 逐条锁死
 *
 * 每一条都对应一个用户可感知的现象；旧实现在这些断言上会失败或行为错误。
 */
import { test, eq, ok } from './harness'
import { TV_THEME_COLOR_OPTIONS, getTVPalette, relativeLuminance } from '../src/theme/tvPalette'
import { needsScrollToRow, moveQueueFocus, createQueueFocusState } from '../src/components/TV/tvQueueFocusLogic'

const ALL = TV_THEME_COLOR_OPTIONS.map(o => o.id)
const dark = (id: typeof ALL[number]) => getTVPalette(false, id)
const light = (id: typeof ALL[number]) => getTVPalette(true, id)

test('P7-d 队列：needsScrollToRow 必须真的参与判断（长按到底能滚）', () => {
  // 189 首、视口显示 10 行、当前可见 [0,9]
  // 用户长按到第 60 行时必须请求滚动，否则列表停在原处（旧 bug）
  eq(needsScrollToRow(60, 0, 10), true, '第 60 行早已出可见区，必须滚')
  eq(needsScrollToRow(188, 0, 10), true, '末行必须能滚到')
  // 中间行不该反复滚
  eq(needsScrollToRow(5, 0, 10), false)
})

test('P7-d 队列：连续长按逐行推进，不会卡在某个区间', () => {
  // 模拟从 0 一路按到 188，每步都应 changed=true（除了到底）
  let state = createQueueFocusState(189, 0)
  let steps = 0
  while (state.row < 188) {
    const move = moveQueueFocus(state, 'down', 189)
    if (!move.changed) break
    state = move.next
    steps++
    if (steps > 200) break
  }
  eq(state.row, 188, '必须能推进到第 188 行（189 首的最后一行）')
  eq(steps, 188, '每步一行，共 188 步')
  // 到底后不再假动
  eq(moveQueueFocus(state, 'down', 189).changed, false)
})

test('P7-d 主题：浅色画布必须五套各异（旧版全是 #F2F4F8）', () => {
  const canvases = ALL.map(id => light(id).bgDeep)
  eq(new Set(canvases).size, ALL.length, '浅色画布必须五套各异，不能都是 #F2F4F8')
  // 旧实现这个断言必然失败
  ok(canvases.indexOf('#F2F4F8') < 0 || canvases.filter(c => c === '#F2F4F8').length < 2,
    '最多一套可以凑巧接近旧常量')
})

test('P7-d 主题：浅色正文也必须五套各异（带色调的深色）', () => {
  const texts = ALL.map(id => light(id).text)
  eq(new Set(texts).size, ALL.length, '浅色正文应随主题色相变化')
})

test('P7-d 主题：浅色面板/卡片不再五套同值（蓝与青这类邻近色相允许舍入重合）', () => {
  const cards = ALL.map(id => light(id).cardBg)
  // 极光(222°) 与深海(190°) 只差 30°，低饱和白底在 8bit 下可能落到同一值——
  // 这是合理的，真正要防的是「五套全都一样」（旧版就是 'rgba(255,255,255,0.74)' 单值）
  ok(new Set(cards).size >= 4, `卡片底色应至少 4 种取值，实际 ${new Set(cards).size}`)
  // 且不能再是纯白常量
  ok(cards.every(c => !/^rgba\(255,255,255,/.test(c)), '卡片底色不应再是纯白 rgba(255,255,255,…)')
})

test('P7-d 主题：绿/粉保持本色，不被冲成近白', () => {
  // 旧版 buildPeakSurface 提亮 78% + 强制亮度 ≥0.72，
  // 薄荷绿 #4ADE80 会被冲成 #E4FAE9（亮度 0.93 的近白）
  const walkman = dark('walkman')
  const sakura = dark('sakura')
  // 焦点面亮度应落在「能看出颜色」的区间，而不是近白
  ok(relativeLuminance(walkman.focusBg) < 0.85, `随身听焦点面 ${walkman.focusBg} 太接近白`)
  ok(relativeLuminance(sakura.focusBg) < 0.88, `樱焦点面 ${sakura.focusBg} 太接近白`)
  // 且必须比旧常量 #F7F9FC 更暗（说明真的带上了颜色而不是变白）
  ok(relativeLuminance(walkman.focusBg) < relativeLuminance('#F7F9FC'))
})

test('P7-d 主题：焦点面与配套文字始终可读', () => {
  const contrast = (a: string, b: string): number => {
    const la = relativeLuminance(a)
    const lb = relativeLuminance(b)
    const hi = Math.max(la, lb)
    const lo = Math.min(la, lb)
    return (hi + 0.05) / (lo + 0.05)
  }
  for (const id of ALL) {
    const p = dark(id)
    const ratio = contrast(p.focusText, p.focusBg)
    ok(ratio >= 3, `${id} 焦点文字对比度 ${ratio.toFixed(2)} 应 ≥ 3（大字 AA）`)
  }
})

test('P7-d 主题：浅色正文对浅色画布对比度足够', () => {
  const contrast = (a: string, b: string): number => {
    const la = relativeLuminance(a)
    const lb = relativeLuminance(b)
    const hi = Math.max(la, lb)
    const lo = Math.min(la, lb)
    return (hi + 0.05) / (lo + 0.05)
  }
  for (const id of ALL) {
    const p = light(id)
    const ratio = contrast(p.text, p.bgDeep)
    ok(ratio >= 4.5, `浅色 ${id} 正文对比度 ${ratio.toFixed(2)} 应 ≥ 4.5`)
  }
})
