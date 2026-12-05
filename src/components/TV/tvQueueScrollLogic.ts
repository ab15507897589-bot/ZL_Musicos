/**
 * 播放列表抽屉的焦点滚动目标计算（v1.9.34）
 *
 * 从 TVPlayerQueueDrawer.tsx 抽出的纯逻辑，便于单测。
 *
 * 旧实现的三个问题（用户反馈：「上下切换移动速度有变快，但到了底部最后一个，
 * 再往下就得等一会才能切换到下面一页，动画不顺畅，应该在倒数第二个就开始页面往下」）：
 *
 * 1. 判定「行**完全**离开视口才滚」（margin 仅 12px）→ 焦点行必须先整个滚出界，页面才动，
 *    缺提前量。
 * 2. 滚动目标让焦点行**贴视口底边**（offset = bottom - viewport），到底部被
 *    ScrollView 的 maxOffset 夹回，最后一行贴尾、下方无留白 → 更显得"卡住不动"。
 * 3. scrollYRef 只在 onScroll 更新，打开抽屉时的 scrollToOffset 没同步 →
 *    第一次按键基于错误的 y 判断"是否在视口内"，会误判。
 *
 * 本模块改用「锚点」模型：焦点行始终停在视口 anchorRatio 处。
 * 锚点靠上 → 焦点行下方永远有可视空间 → 到倒数第 2 行时下一行已经在画面里，
 * 这就是"倒数第二个就开始带页"的物理保证。
 */

/** 焦点行停留位置（0~1）。0.42 来自人工调优：视野里上方留 ~1.5 行、下方留 ~3 行 */
export const QUEUE_ROW_ANCHOR = 0.42

export interface QueueScrollInput {
  /** 目标行索引 */
  targetIndex: number
  /** 行跨度（行高 + 间距） */
  rowStride: number
  /** 单行高度 */
  rowHeight: number
  /** 列表可视区高度；0 表示尚未测量 */
  viewportH: number
  /** 当前滚动位置（优先用预测值，避免和 scrollToOffset 打架） */
  currentY: number
  /** 列表内容总高度 */
  contentH: number
  /** 焦点行停留位置，默认 QUEUE_ROW_ANCHOR */
  anchorRatio?: number
}

export interface QueueScrollPlan {
  /** 目标 offset（已按可滚动范围夹紧） */
  offset: number
  /** 是否需要真的滚动（差值 > 1px） */
  dirty: boolean
}

/**
 * 计算把 targetIndex 送到锚点位所需的滚动偏移。
 *
 * 夹紧规则：offset 落在 [0, contentH - viewportH]。
 * 底部因此会有富余（见 computeQueuePaddingBottom），末行也能停在锚点位。
 */
export const computeQueueScrollPlan = (input: QueueScrollInput): QueueScrollPlan => {
  const { targetIndex, rowStride, rowHeight, viewportH, currentY, contentH } = input

  // 未测量：保持旧的安全行为（不动）
  if (viewportH <= 0) return { offset: currentY, dirty: false }

  const ratio = Math.min(1, Math.max(0, input.anchorRatio ?? QUEUE_ROW_ANCHOR))
  const anchorY = Math.round(viewportH * ratio)
  const rowCenter = targetIndex * rowStride + Math.round(rowHeight / 2)
  const desired = Math.max(0, rowCenter - anchorY)
  const maxY = Math.max(0, contentH - viewportH)
  const offset = Math.min(desired, maxY)

  return { offset, dirty: Math.abs(offset - currentY) > 1 }
}

/**
 * 末行停靠所需的底部留白。
 *
 * 没有这层留白时，末行的 desired 会被 maxY 夹紧 → 它只能贴到视口底边，
 * 用户看到的就是"到底了、页面不动了"。
 * 留出 (1 - anchorRatio) 视口的空间后，末行也能被送到锚点位。
 */
export const computeQueuePaddingBottom = (
  viewportH: number,
  rowHeight: number,
  base: number,
  anchorRatio: number = QUEUE_ROW_ANCHOR,
): number => {
  if (viewportH <= 0) return base
  const ratio = Math.min(1, Math.max(0, anchorRatio))
  const need = Math.round(viewportH * (1 - ratio)) - rowHeight
  return Math.max(base, need)
}

/**
 * 长按方向键时的步进行数（体验增强项）。
 *
 * 前 holdFrames 帧每帧 1 行（保证短按精准），之后随 repeatCount 递增加速，
 * 上限 maxStep 行。
 */
export const computeRepeatStep = (
  repeatCount: number,
  holdFrames = 8,
  maxStep = 6,
): number => {
  if (repeatCount <= 0) return 1
  if (repeatCount <= holdFrames) return 1
  const extra = Math.floor((repeatCount - holdFrames) / 12)
  return Math.min(maxStep, 1 + extra)
}
