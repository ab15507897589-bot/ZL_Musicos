import { createContext } from 'react'
import { findNodeHandle } from 'react-native'
import type { ComponentRef } from 'react'
import type { Pressable } from 'react-native'
import { requestTVFocus } from '@/utils/nativeModules/utils'
import { createEdgeCooldown, createMeasureCache } from './tvFocusCacheLogic'

type Direction = 'up' | 'down' | 'left' | 'right'

type FocusTargetRef = ComponentRef<typeof Pressable>

interface FocusTarget {
  id: number
  scopeId: string
  ref: FocusTargetRef | null
  preferred: boolean
  rect: FocusRect | null
  nextFocusUp?: number
  nextFocusDown?: number
  nextFocusLeft?: number
  nextFocusRight?: number
  onPress?: () => void
  onLongPress?: () => void
}

type FocusStateListener = (focused: boolean) => void

interface FocusRect {
  x: number
  y: number
  width: number
  height: number
}

export const TVFocusScopeContext = createContext('tv-root')
const targets = new Map<number, FocusTarget>()
const focusListeners = new Map<number, FocusStateListener>()
let activeTargetId: number | null = null
let activeScopeId: string | null = null
let fallbackTimer: ReturnType<typeof setTimeout> | null = null
let nextTargetId = 1

const centerX = (rect: FocusRect) => rect.x + rect.width / 2
const centerY = (rect: FocusRect) => rect.y + rect.height / 2
const getDirectionalThreshold = (from: FocusRect, to: FocusRect, direction: Direction) => {
  const primarySize = direction === 'up' || direction === 'down'
    ? Math.min(from.height, to.height)
    : Math.min(from.width, to.width)
  return Math.max(14, primarySize * 0.28)
}

const isVisibleRect = (rect: FocusRect | null): rect is FocusRect => {
  return !!rect && rect.width > 1 && rect.height > 1
}

const requestNativeFocus = (target: FocusTarget) => {
  const tag = target.ref ? findNodeHandle(target.ref) : null
  if (tag) requestTVFocus(tag)
  target.ref?.focus?.()
}

const emitFocusState = (id: number | null, focused: boolean) => {
  if (!id) return
  focusListeners.get(id)?.(focused)
}

const clearActiveTarget = () => {
  if (activeTargetId) emitFocusState(activeTargetId, false)
  activeTargetId = null
}

export const blurActiveTVTarget = clearActiveTarget

const setActiveTarget = (target: FocusTarget) => {
  if (activeTargetId && activeTargetId !== target.id) emitFocusState(activeTargetId, false)
  activeTargetId = target.id
  emitFocusState(target.id, true)
  requestNativeFocus(target)
}

const getScopedTargets = () => {
  const list = Array.from(targets.values())
  return activeScopeId ? list.filter(target => target.scopeId === activeScopeId) : list
}

// 单目标测量超时（v1.9.25 实测反馈「关闭手机互联后焦点全死，重启才恢复」）：
// 视图卸载/重挂瞬间的 measureInWindow 在部分机型上永远不回调，Promise 挂起 →
// moveInFlight 卡 true → 所有方向键进队列被丢。测量必须可失败，失败的目标按不可见处理
const MEASURE_TIMEOUT_MS = 900

/**
 * 测量结果短缓存（v1.9.33 性能修复）。
 *
 * 问题：每次方向键都要对**全部已注册目标**逐个 measureInWindow，这是跨 bridge 的
 * 异步往返。队列页 189 首时，一次按键 = 189 次 measure，长按连发时测量永远在途，
 * 表现为「上下移动特别慢 / 长按到底卡住」。
 *
 * 方案：同一目标在 MEASURE_CACHE_TTL_MS 内复用上次 rect，连续按键时只有
 * 新进入视口的行需要真正测量，其余全部命中缓存。
 *
 * 为什么 TTL 取 200ms 而不是更长：列表滚动时行的位置会变，缓存过长会导致
 * 焦点判定用陈旧坐标。200ms 足以覆盖一次连续按键的连发窗口（实测按键间隔 60~120ms），
 * 又不会跨过一次明显的滚动动画。
 */
const MEASURE_CACHE_TTL_MS = 200
// 缓存实现抽到 tvFocusCacheLogic.ts，便于纯逻辑单测（详见该文件顶部注释）
const measureRectCache = createMeasureCache<FocusRect>({ ttlMs: MEASURE_CACHE_TTL_MS })

/** 强制失效某个目标的测量缓存（注册/更新/卸载时调用） */
const invalidateMeasureCache = (id: number) => {
  measureRectCache.invalidate(id)
}

/** 清空全部测量缓存（作用域切换、列表数据整体变化等场景） */
export const invalidateAllTVMeasureCache = () => {
  measureRectCache.clear()
}

const measureTarget = async(target: FocusTarget) => new Promise<FocusTarget | null>(resolve => {
  if (!target.ref?.measureInWindow) {
    resolve(null)
    return
  }

  // 命中缓存：直接复用上次 rect，跳过跨 bridge 测量。
  // createMeasureCache 内部已做可见性校验，零尺寸的陈旧项会被判为 null。
  const cached = measureRectCache.get(target.id)
  if (cached) {
    target.rect = cached
    resolve(target)
    return
  }

  let settled = false
  const finish = (value: FocusTarget | null) => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    resolve(value)
  }
  const timer = setTimeout(() => finish(null), MEASURE_TIMEOUT_MS)

  target.ref.measureInWindow((x, y, width, height) => {
    target.rect = { x, y, width, height }
    if (isVisibleRect(target.rect)) {
      measureRectCache.set(target.id, target.rect)
      finish(target)
    } else {
      measureRectCache.invalidate(target.id)
      finish(null)
    }
  })
})

const measureTargets = async() => {
  const measured = await Promise.all(getScopedTargets().map(measureTarget))
  return measured.filter(Boolean) as FocusTarget[]
}

const getActiveTarget = (measured: FocusTarget[]) => {
  if (activeTargetId) {
    const active = measured.find(target => target.id === activeTargetId)
    if (active) return active
  }
  return measured.find(target => target.preferred) ?? measured[0] ?? null
}

const getNativeHandle = (target: FocusTarget) => target.ref ? findNodeHandle(target.ref) : null

const getExplicitNextFocusHandle = (target: FocusTarget, direction: Direction) => {
  switch (direction) {
    case 'up': return target.nextFocusUp
    case 'down': return target.nextFocusDown
    case 'left': return target.nextFocusLeft
    case 'right': return target.nextFocusRight
  }
}

const getCandidateScore = (from: FocusRect, to: FocusRect, direction: Direction) => {
  const fromX = centerX(from)
  const fromY = centerY(from)
  const toX = centerX(to)
  const toY = centerY(to)
  const dx = toX - fromX
  const dy = toY - fromY
  const sameColumnPenalty = Math.abs(dx)
  const sameRowPenalty = Math.abs(dy)
  const minDistance = getDirectionalThreshold(from, to, direction)

  switch (direction) {
    case 'up':
      if (dy >= -minDistance) return null
      return Math.abs(dy) * 1000 + sameColumnPenalty
    case 'down':
      if (dy <= minDistance) return null
      return Math.abs(dy) * 1000 + sameColumnPenalty
    case 'left':
      if (dx >= -minDistance) return null
      return Math.abs(dx) * 1000 + sameRowPenalty
    case 'right':
      if (dx <= minDistance) return null
      return Math.abs(dx) * 1000 + sameRowPenalty
  }
}

/**
 * 两个矩形在垂直方向是否有实质重叠（用于左右移动判定「同一排」）。
 * 留出微小阈值防止相邻两行因 1px 亚像素贴边而误判为同一排。
 */
const hasVerticalOverlap = (from: FocusRect, to: FocusRect) => {
  const overlap = Math.min(from.y + from.height, to.y + to.height) - Math.max(from.y, to.y)
  const minOverlap = Math.min(4, Math.min(from.height, to.height) * 0.15)
  return overlap > minOverlap
}

/**
 * 两个矩形在水平方向是否有重叠（用于上下移动判定「同一列」）。
 */
const hasHorizontalOverlap = (from: FocusRect, to: FocusRect) =>
  Math.min(from.x + from.width, to.x + to.width) > Math.max(from.x, to.x)

/**
 * 从候选里挑出「同排 / 同列」的那些。
 *
 * 1. 左右移动（horizontalMove）：严格限定在当前水平带（有垂直重叠）内，
 *    到排头/排尾找不到同排候选时直接返回空数组、原地停住，绝不退回全屏打分斜飞到
 *    上方顶栏或下方无关卡片（对齐 Apple tvOS / Netflix / YouTube TV 的 Focus Group 边界约束；
 *    需要跨栏切换的场景通过显式 nextFocusLeft/Right 指定）。
 * 2. 上下移动：优先选有水平重叠的同列候选，没有时再退回全局打分（例如从靠右的顶栏
 *    按「下」进入靠左的 Hero 按钮）。
 */
const getSameBandCandidates = (from: FocusRect, candidates: Array<{ target: FocusTarget, score: number }>, direction: Direction) => {
  const horizontalMove = direction === 'left' || direction === 'right'
  const inBand = candidates.filter(({ target }) => {
    if (!target.rect) return false
    return horizontalMove ? hasVerticalOverlap(from, target.rect) : hasHorizontalOverlap(from, target.rect)
  })
  if (horizontalMove) return inBand
  return inBand.length ? inBand : candidates
}

export const setActiveTVFocusScope = (scopeId: string) => {
  if (activeScopeId !== scopeId) {
    clearActiveTarget()
    activeScopeId = scopeId
    // 作用域切换后上一屏的坐标全部失效，缓存必须清空
    invalidateAllTVMeasureCache()
    clearEdgeCooldown()
  }
  scheduleTVInitialFocus()
}

export const clearActiveTVFocusScope = (scopeId: string) => {
  if (activeScopeId === scopeId) {
    clearActiveTarget()
    activeScopeId = null
  }
}

export const isActiveTVFocusScope = (scopeId: string) => activeScopeId === scopeId
export const getActiveTVFocusScope = () => activeScopeId

/** 查询当前焦点目标对应的原生组件 ref（同步只读，用于主壳判断焦点是否在顶栏） */
export const getActiveTVTargetRef = (): FocusTargetRef | null => {
  const active = activeTargetId ? targets.get(activeTargetId) : null
  if (!active) return null
  if (activeScopeId && active.scopeId !== activeScopeId) return null
  return active.ref
}

/** 同步判断某个 Focusable ref 当前是否正处于焦点状态 */
export const isTVTargetRefFocused = (ref: FocusTargetRef | null): boolean => {
  if (!ref) return false
  const activeRef = getActiveTVTargetRef()
  if (!activeRef) return false
  if (activeRef === ref) return true
  const activeHandle = findNodeHandle(activeRef)
  const targetHandle = findNodeHandle(ref)
  return Boolean(activeHandle && targetHandle && activeHandle === targetHandle)
}

export const registerTVFocusTarget = (scopeId: string, ref: FocusTargetRef | null, preferred: boolean, onPress?: () => void) => {
  const id = nextTargetId++
  targets.set(id, { id, scopeId, ref, preferred, rect: null, onPress })

  if (preferred && (!activeScopeId || activeScopeId === scopeId)) scheduleTVInitialFocus()

  return id
}

export const updateTVFocusTarget = (id: number, patch: Partial<Omit<FocusTarget, 'id'>>) => {
  const target = targets.get(id)
  if (!target) return
  // 位置/引用可能变化，缓存作废
  invalidateMeasureCache(id)
  targets.set(id, { ...target, ...patch })
}

export const unregisterTVFocusTarget = (id: number) => {
  if (activeTargetId === id) emitFocusState(id, false)
  focusListeners.delete(id)
  targets.delete(id)
  invalidateMeasureCache(id)
  if (activeTargetId === id) activeTargetId = null
}

export const notifyTVTargetFocused = (id: number) => {
  if (activeTargetId && activeTargetId !== id) emitFocusState(activeTargetId, false)
  activeTargetId = id
  emitFocusState(id, true)
}

export const subscribeTVTargetFocusState = (id: number, listener: FocusStateListener) => {
  focusListeners.set(id, listener)
  listener(activeTargetId === id)
  return () => {
    if (focusListeners.get(id) === listener) focusListeners.delete(id)
  }
}

export const focusPreferredTVTarget = async() => {
  const measured = await measureTargets()
  // 已有仍挂载的活动焦点时不抢：preferred 调度只该兜底（无焦点/焦点目标已卸载），
  // 不该覆盖。否则 FlatList 滚回顶部时 preferred 首行重挂载会把焦点从当前行拽回首行、
  // 进屏的双次调度（260ms+580ms）也会抢回用户刚移动过的焦点
  if (activeTargetId) {
    const active = measured.find(target => target.id === activeTargetId)
    if (active) return true
  }
  // 取最后一个 preferred 目标（最近注册的——弹窗按钮比页面按钮晚注册，
  // 这样弹窗打开时初始焦点落在弹窗按钮而非背景按钮）
  let target: FocusTarget | null = null
  for (const t of measured) {
    if (t.preferred) target = t
  }
  if (!target) target = measured[0]
  if (!target) return false
  setActiveTarget(target)
  return true
}

export const scheduleTVInitialFocus = () => {
  if (fallbackTimer) clearTimeout(fallbackTimer)
  fallbackTimer = setTimeout(() => {
    fallbackTimer = null
    void focusPreferredTVTarget()
  }, 260)
}

// Issue #11：列表页按住方向键连发时，moveTVFocusInner 的 measureTargets（对全部
// 注册目标逐个 measureInWindow 异步往返）还在途，后续 repeat 事件到达就被丢弃——
// 老电视上尤其明显（「延迟、不跟手」）。这里做合并排队：移动在途时只记下最新
// 方向，当前移动完成后立刻接着执行，长按即连续步进不丢帧。
let moveInFlight = false
let queuedMoveDirection: Direction | null = null

/**
 * 边界短路（v1.9.33 性能修复）。
 *
 * 问题：焦点已到列表末尾时继续按住方向键，moveTVFocusInner 每一轮都要
 * measureTargets（全量测量）→ 找不到候选 → 返回 false，但长按连发会不停重入，
 * 每次都走完整的异步测量链路，表现就是「一直往下然后卡住」。
 *
 * 方案：某方向判定「无路可走」后，在 EDGE_COOLDOWN_MS 内对同一方向直接返回 false，
 * 不再进入测量。一旦焦点发生变化（方向成功 / 主动聚焦 / 作用域切换）立刻清除冷却，
 * 保证不会误伤正常导航。
 */
const EDGE_COOLDOWN_MS = 400
// 冷却逻辑同样抽到纯函数模块，便于单测
const edgeCooldown = createEdgeCooldown(EDGE_COOLDOWN_MS)

const markEdgeDeadEnd = (direction: Direction) => {
  edgeCooldown.markDeadEnd(direction)
}

const isEdgeCooldownActive = (direction: Direction) => edgeCooldown.isCooling(direction)

const clearEdgeCooldown = () => {
  edgeCooldown.clear()
}

export const moveTVFocus = async(direction: Direction): Promise<boolean> => {
  // 边界冷却期内同一方向直接短路，避免长按到底反复全量测量
  if (isEdgeCooldownActive(direction)) return false

  if (moveInFlight) {
    queuedMoveDirection = direction
    return false
  }
  moveInFlight = true
  try {
    // 总看门狗：即便某个环节意外挂起（measure 超时之外的路径），moveInFlight 也必须
    // 在有限时间内复位，否则一次卡顿就演变成「焦点永久死锁、重启才能恢复」
    return await Promise.race([
      moveTVFocusInner(direction),
      new Promise<boolean>(resolve => setTimeout(() => resolve(false), 1600)),
    ])
  } finally {
    moveInFlight = false
    if (queuedMoveDirection) {
      const next = queuedMoveDirection
      queuedMoveDirection = null
      void moveTVFocus(next)
    }
  }
}

const moveTVFocusInner = async(direction: Direction) => {
  const measured = await measureTargets()
  const active = getActiveTarget(measured)
  if (!active?.rect) {
    const preferred = measured.find(target => target.preferred) ?? measured[0]
    if (!preferred) return false
    setActiveTarget(preferred)
    return true
  }

  const explicitHandle = getExplicitNextFocusHandle(active, direction)
  if (explicitHandle) {
    // 显式指向自身（nextFocus*={selfHandle}）：边缘硬截停，直接原地不动且不重发原生聚焦
    if (explicitHandle === getNativeHandle(active)) {
      markEdgeDeadEnd(direction)
      return false
    }
    const explicitTarget = measured.find(item => getNativeHandle(item) === explicitHandle) ?? null
    if (explicitTarget) {
      clearEdgeCooldown()
      setActiveTarget(explicitTarget)
      return true
    }
  }

  const candidates: Array<{ target: FocusTarget, score: number }> = []
  for (const target of measured) {
    if (target.id === active.id || !target.rect) continue
    const score = getCandidateScore(active.rect, target.rect, direction)
    if (score == null) continue
    candidates.push({ target, score })
  }
  if (!candidates.length) {
    markEdgeDeadEnd(direction)
    return false
  }

  // 同排（左右移动）/ 同列（上下移动）优先，避免顶部导航条抢走同一排的卡片，详见 getSameBandCandidates
  const pool = getSameBandCandidates(active.rect, candidates, direction)

  let best: { target: FocusTarget, score: number } | null = null
  for (const candidate of pool) {
    if (!best || candidate.score < best.score) best = candidate
  }

  if (!best) {
    markEdgeDeadEnd(direction)
    return false
  }
  clearEdgeCooldown()
  setActiveTarget(best.target)
  return true
}

/** 按组件 ref 直接聚焦某个目标（测量后 setActiveTarget）。
 * 供页面里「程序性移动焦点」的场景使用（如详情页从操作按钮下键进列表首行）。
 * 旧做法靠 preferred 翻转+重调度间接实现，初始焦点改为仅挂载时调度后不再可用（09-22）。 */
export const focusTVTargetByRef = async(ref: FocusTargetRef | null) => {
  if (!ref) return false
  const measured = await measureTargets()
  const handle = findNodeHandle(ref)
  const target = measured.find(item => getNativeHandle(item) === handle) ?? null
  if (!target) return false
  setActiveTarget(target)
  return true
}

export const pressActiveTVTarget = () => {
  const active = activeTargetId ? targets.get(activeTargetId) : null
  if (activeScopeId && active?.scopeId !== activeScopeId) return
  active?.onPress?.()
}

/** 当前聚焦目标是否具备长按能力 */
export const activeTargetHasLongPress = () => {
  const active = activeTargetId ? targets.get(activeTargetId) : null
  if (activeScopeId && active?.scopeId !== activeScopeId) return false
  return !!active?.onLongPress
}

/** 触发当前聚焦目标的长按动作 */
export const longPressActiveTVTarget = () => {
  const active = activeTargetId ? targets.get(activeTargetId) : null
  if (activeScopeId && active?.scopeId !== activeScopeId) return
  active?.onLongPress?.()
}

/** 弹窗激活标记：弹窗打开时控制器让路，弹窗自己处理按键。
 * 计数式获取/释放（v1.9.25 实测反馈「结果弹窗按 OK 后焦点卡住」）：
 * 旧实现是单布尔 + 二维码弹层「每个按键重新断言」——弹窗关闭把标志置 false 后、
 * 重断言生效前的窗口期，焦点控制器会抢先处理不该处理的按键（注册顺序在前），
 * 触发幻影按压/长按计时器。计数式下弹窗关闭只释放自己那一份，
 * 二维码弹层仍持有的让路不消失，从结构上消灭空窗。 */
let tvDialogActiveCount = 0
export const setTVDialogActive = (active: boolean) => {
  tvDialogActiveCount = Math.max(0, tvDialogActiveCount + (active ? 1 : -1))
}
export const isTVDialogActive = () => tvDialogActiveCount > 0
