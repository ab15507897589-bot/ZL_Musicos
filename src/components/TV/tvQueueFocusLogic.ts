/**
 * 播放列表抽屉的**选中行**状态机（P7-b / v1.9.35）
 *
 * 与 P4-d 的 tvQueueScrollLogic.ts 的根本区别：
 * - P4-d 管「这一帧该把 offset 滚到哪」——它在 JS 里预测滚动位置、算 42% 锚点、
 *   再调 scrollToOffset 与系统焦点滚动打架，这是快按/长按卡顿的根源。
 * - 本模块**只**管「按了方向键之后选中第几行」。滚动完全交给原生焦点与
 *   FlatList 的 scrollToIndex(viewPosition)，不做任何位置预测。
 *
 * 于是这里全是纯加减与边界判断，没有 rAF、没有 offset、没有长按跳行。
 */

export type QueueFocusZone = 'actions' | 'list'

/** 顶部操作区按钮数：0=全部加入歌单，1=清空列表 */
export const QUEUE_ACTION_COUNT = 2

export interface QueueFocusState {
  zone: QueueFocusZone
  /** list 区选中行；actions 区无意义 */
  row: number
  /** actions 区选中按钮 */
  action: 0 | 1
}

export interface QueueFocusMove {
  next: QueueFocusState
  /** 状态是否真的变了（没变就不要再 setState，省一次渲染） */
  changed: boolean
}

const clampRow = (row: number, length: number): number => {
  if (length <= 0) return 0
  return Math.min(Math.max(0, row), length - 1)
}

export const createQueueFocusState = (length: number, initialRow = 0): QueueFocusState => ({
  zone: length > 0 ? 'list' : 'actions',
  row: clampRow(initialRow, length),
  action: 0,
})

/**
 * 方向键 → 下一个选中态。
 *
 * 规则（对齐 Apple tvOS 列表行为）：
 * - list 区升序边界：row 0 再按上 → 进 actions 区（没有可操作按钮时原地不动）
 * - actions 区降序边界：按下 → 回 list 第 0 行（列表为空则原地不动）
 * - actions 区左右切换两个按钮
 * - 一次按键只走一行：**不做长按加速**。Android repeat 会自然连发，一次一行就是跟手的
 * - 任何方向都不吞事件，边界处返回 changed=false 而不是「假装动一下」
 */
export const moveQueueFocus = (
  state: QueueFocusState,
  eventType: 'up' | 'down' | 'left' | 'right',
  length: number,
  hasActions = true,
): QueueFocusMove => {
  const total = Math.max(0, length)

  if (state.zone === 'actions') {
    if (eventType === 'down') {
      if (total <= 0) return { next: state, changed: false }
      return { next: { ...state, zone: 'list', row: 0 }, changed: true }
    }
    if (!hasActions) return { next: state, changed: false }
    if (eventType === 'left' && state.action !== 0) {
      return { next: { ...state, action: 0 }, changed: true }
    }
    if (eventType === 'right' && state.action !== 1) {
      return { next: { ...state, action: 1 }, changed: true }
    }
    return { next: state, changed: false }
  }

  // list 区
  if (eventType === 'up') {
    if (state.row > 0) {
      return { next: { ...state, row: clampRow(state.row - 1, total) }, changed: true }
    }
    if (!hasActions || total <= 0) return { next: state, changed: false }
    return { next: { ...state, zone: 'actions', action: 0 }, changed: true }
  }
  if (eventType === 'down') {
    const nextRow = clampRow(state.row + 1, total)
    if (nextRow === state.row) return { next: state, changed: false }
    return { next: { ...state, row: nextRow }, changed: true }
  }
  // 左右在列表里不移动选中（列表是单列），交给调用方决定是否另有语义
  return { next: state, changed: false }
}

/**
 * 队列长度变化后的收口。
 *
 * 覆盖三种真实场景：
 * - 删掉当前选中行之后：row 越界 → 夹到最后一行
 * - 清空队列：自动跳到 actions 区（否则没有可聚焦的行）
 * - 队列从空变为有值：从 actions 区回 list 第 0 行
 */
export const reconcileQueueFocus = (
  state: QueueFocusState,
  length: number,
  hasActions = true,
): QueueFocusMove => {
  const total = Math.max(0, length)
  if (total === 0) {
    if (state.zone === 'actions' && state.action === 0) return { next: state, changed: false }
    return { next: { ...state, zone: 'actions', action: 0 }, changed: true }
  }
  if (state.zone === 'actions') {
    // 队列重新有值：留在操作区是合法状态（用户可能正要点按钮），不动
    if (!hasActions) return { next: { ...state, zone: 'list', row: 0 }, changed: true }
    return { next: state, changed: false }
  }
  const row = clampRow(state.row, total)
  if (row === state.row) return { next: state, changed: false }
  return { next: { ...state, row }, changed: true }
}

/** 打开抽屉时的初始焦点：正在播放那首，找不到就用第 0 行 */
export const resolveInitialQueueRow = (
  ids: Array<string | null | undefined>,
  currentId?: string | null,
): number => {
  if (!ids.length) return 0
  if (!currentId) return 0
  const index = ids.findIndex(id => id === currentId)
  return index >= 0 ? index : 0
}

/**
 * 当前选中行是否已经落在可见范围内（决定要不要调 scrollToIndex）。
 *
 * 这里只做「要不要滚」的判断，不自己算像素——真实滚动交给
 * FlatList.scrollToIndex({ viewPosition })，由原生测量。
 *
 * viewportRatio 用 0.42 与 P4-d 保持同一观感（焦点行停在视口约 42%），
 * 但那是**初始定位与跨屏跳转**的落点参数，不参与逐帧跟随。
 */
export const needsScrollToRow = (
  row: number,
  firstVisible: number,
  visibleCount: number,
  margin = 1,
): boolean => {
  if (visibleCount <= 0) return false
  const top = firstVisible + margin
  const bottom = firstVisible + visibleCount - 1 - margin
  return row < top || row > bottom
}
