/**
 * 焦点引擎的两个纯逻辑工具（v1.9.33 性能修复）：
 * 从 tvFocusManager 抽出来便于单测，本身零 React Native 依赖。
 *
 * 1. createMeasureCache —— 测量结果短缓存。解决「每次方向键都对全部目标
 *    逐个 measureInWindow（跨 bridge 异步往返）」导致的列表长按时极慢。
 * 2. createEdgeCooldown —— 边界短路。解决「焦点到底后长按仍反复全量测量 → 卡住」。
 */

export interface FocusRectLike {
  x: number
  y: number
  width: number
  height: number
}

export const isVisibleRectLike = (rect: FocusRectLike | null): rect is FocusRectLike => {
  return !!rect && rect.width > 1 && rect.height > 1
}

export interface MeasureCacheOptions {
  /** 缓存有效期（毫秒） */
  ttlMs: number
  /** 注入时钟，便于测试 */
  now?: () => number
}

export interface MeasureCache<T extends FocusRectLike> {
  /** 读缓存；命中且可见返回 rect，否则返回 null */
  get: (id: number) => T | null
  /** 写缓存 */
  set: (id: number, rect: T) => void
  /** 失效单个目标 */
  invalidate: (id: number) => void
  /** 清空全部 */
  clear: () => void
  /** 当前条目数（测试用） */
  size: () => number
}

/**
 * 创建测量缓存。
 *
 * 关键设计：**命中缓存也要重新校验可见性**——缓存里存的可能是「当时可见」的坐标，
 * 目标随后可能被滚出视口或尺寸归零；直接复用陈旧 rect 会让焦点跳到不可见目标上。
 */
export const createMeasureCache = <T extends FocusRectLike>(
  options: MeasureCacheOptions,
): MeasureCache<T> => {
  const now = options.now ?? (() => Date.now())
  const store = new Map<number, { rect: T, at: number }>()

  return {
    get(id) {
      const hit = store.get(id)
      if (!hit) return null
      if (now() - hit.at >= options.ttlMs) {
        store.delete(id)
        return null
      }
      if (!isVisibleRectLike(hit.rect)) {
        store.delete(id)
        return null
      }
      return hit.rect
    },
    set(id, rect) {
      if (!isVisibleRectLike(rect)) {
        store.delete(id)
        return
      }
      store.set(id, { rect, at: now() })
    },
    invalidate(id) {
      store.delete(id)
    },
    clear() {
      store.clear()
    },
    size() {
      return store.size
    },
  }
}

export type FocusDirection = 'up' | 'down' | 'left' | 'right'

export interface EdgeCooldown {
  /** 标记某方向为死路，在冷却期内直接短路 */
  markDeadEnd: (direction: FocusDirection) => void
  /** 该方向是否处于冷却期（true 表示应直接短路，不进入测量） */
  isCooling: (direction: FocusDirection) => boolean
  /** 清除冷却（焦点成功移动 / 作用域切换时调用） */
  clear: () => void
  /** 当前冷却方向（测试用） */
  current: () => FocusDirection | null
}

/**
 * 创建边界冷却器。
 *
 * 语义：某方向找不到候选后就短路一段时间，避免长按连发不停重入完整测量链路。
 * 冷却只对**同一方向**生效，其他方向不受影响；一旦焦点成功移动立即清除，
 * 保证不会误伤正常导航。
 */
export const createEdgeCooldown = (
  cooldownMs: number,
  now: () => number = () => Date.now(),
): EdgeCooldown => {
  let state: { direction: FocusDirection, until: number } | null = null

  return {
    markDeadEnd(direction) {
      state = { direction, until: now() + cooldownMs }
    },
    isCooling(direction) {
      if (!state) return false
      if (state.direction !== direction) return false
      if (now() >= state.until) {
        state = null
        return false
      }
      return true
    },
    clear() {
      state = null
    },
    current() {
      return state ? state.direction : null
    },
  }
}
