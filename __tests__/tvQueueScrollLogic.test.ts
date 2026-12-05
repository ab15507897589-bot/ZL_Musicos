import { test, eq, ok } from './harness'
import {
  QUEUE_ROW_ANCHOR,
  computeQueuePaddingBottom,
  computeQueueScrollPlan,
  computeRepeatStep,
} from '../src/components/TV/tvQueueScrollLogic'

const ROW_HEIGHT = 76
const ROW_GAP = 6
const STRIDE = ROW_HEIGHT + ROW_GAP  // 82

test('抽屉锚点滚动（v1.9.34）：未测量时不动作', () => {
  const plan = computeQueueScrollPlan({
    targetIndex: 5,
    rowStride: STRIDE,
    rowHeight: ROW_HEIGHT,
    viewportH: 0,
    currentY: 0,
    contentH: 0,
  })
  eq(plan.dirty, false)
  eq(plan.offset, 0)
})

test('抽屉锚点滚动（v1.9.34）：焦点行送到视口 42% 处', () => {
  eq(QUEUE_ROW_ANCHOR, 0.42)

  const viewportH = 1000
  const targetIndex = 10
  const rowCenter = targetIndex * STRIDE + Math.round(ROW_HEIGHT / 2)
  const expected = rowCenter - Math.round(viewportH * QUEUE_ROW_ANCHOR)

  const plan = computeQueueScrollPlan({
    targetIndex,
    rowStride: STRIDE,
    rowHeight: ROW_HEIGHT,
    viewportH,
    currentY: 0,
    contentH: 200 * STRIDE,
  })
  eq(plan.offset, expected)
  ok(plan.dirty, '应产生滚动')

  // 已经是目标位置 → 不再滚
  const again = computeQueueScrollPlan({
    targetIndex,
    rowStride: STRIDE,
    rowHeight: ROW_HEIGHT,
    viewportH,
    currentY: expected,
    contentH: 200 * STRIDE,
  })
  eq(again.dirty, false)
})

test('抽屉锚点滚动（v1.9.34）：末行被夹紧到 maxY，但有富余留白', () => {
  const viewportH = 1000
  const total = 50
  const paddingBase = 18
  const pad = computeQueuePaddingBottom(viewportH, ROW_HEIGHT, paddingBase)
  const contentH = total * STRIDE + pad
  const maxY = contentH - viewportH
  ok(maxY > 0, '内容高于视口，应有滚动空间')

  const plan = computeQueueScrollPlan({
    targetIndex: total - 1,
    rowStride: STRIDE,
    rowHeight: ROW_HEIGHT,
    viewportH,
    currentY: 0,
    contentH,
  })
  // 末行位置：desired < maxY 时停在锚点，否则夹紧
  const rowCenter = (total - 1) * STRIDE + Math.round(ROW_HEIGHT / 2)
  const desired = rowCenter - Math.round(viewportH * QUEUE_ROW_ANCHOR)
  eq(plan.offset, Math.min(desired, maxY))
  ok(plan.offset <= maxY, '不得超过可滚动上限')

  // 若没有底部留白，末行会被硬夹紧
  const noPadContentH = total * STRIDE + paddingBase
  const noPadPlan = computeQueueScrollPlan({
    targetIndex: total - 1,
    rowStride: STRIDE,
    rowHeight: ROW_HEIGHT,
    viewportH,
    currentY: 0,
    contentH: noPadContentH,
  })
  ok(noPadPlan.offset <= noPadContentH - viewportH)
  // 留白方案能让末行更靠近锚点位（offset 更小 → 末行更靠上）
  // 注意：用 Math.round 吸收浮点误差（1000*0.58 实际是 579.9999999999999）
  ok(pad >= Math.round(viewportH * (1 - QUEUE_ROW_ANCHOR)) - ROW_HEIGHT, '留白必须够铺下方空间')
})

test('抽屉锚点滚动（v1.9.34）：倒数第二行时下方已露出下一行', () => {
  const viewportH = 1000
  const total = 50
  const anchorY = viewportH * QUEUE_ROW_ANCHOR
  // 锚点在 42% → 锚点下方还有 58% 视口 = 580px
  // 每行 82px → 下方可容纳 floor(580/82)=7 行
  const rowsBelow = Math.floor((viewportH - anchorY) / STRIDE)
  ok(rowsBelow >= 2, `锚点下方应至少能看到 2 行，实际 ${rowsBelow}`)
})

test('底部留白计算（v1.9.34）', () => {
  // 1080 视口、76 行高 → 至少 1080*0.58-76 = 550
  const pad = computeQueuePaddingBottom(1080, ROW_HEIGHT, 18)
  eq(pad, Math.max(18, Math.round(1080 * 0.58) - ROW_HEIGHT))
  ok(pad >= 1080 * 0.58 - ROW_HEIGHT - 1)

  // 未测量 → 回退到 base
  eq(computeQueuePaddingBottom(0, ROW_HEIGHT, 18), 18)

  // base 更大时保留 base
  eq(computeQueuePaddingBottom(400, ROW_HEIGHT, 999), 999)
})

test('长按步进（v1.9.34）：前几帧精准，之后逐级加速并封顶', () => {
  eq(computeRepeatStep(0), 1)
  eq(computeRepeatStep(1), 1)
  eq(computeRepeatStep(8), 1)
  eq(computeRepeatStep(9), 1)
  eq(computeRepeatStep(21), 2)
  eq(computeRepeatStep(33), 3)
  // 封顶 6
  eq(computeRepeatStep(999), 6)
  // 自定义参数
  eq(computeRepeatStep(5, 4, 3), 1)
  eq(computeRepeatStep(17, 4, 3), 2)
})
