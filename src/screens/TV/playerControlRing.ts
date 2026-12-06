/**
 * 播放页控制栏的焦点相邻关系（P7-b / v1.9.35）
 *
 * 为什么需要：Player.tsx 里 5 个 TVRoundControl 的 nextFocusLeft/Right/Down 全是
 * 手写的 `a.getNodeHandle() ?? b.getNodeHandle() ?? undefined`，一共 15 处。
 * P6 要再加「收藏」「音质」两个按钮 → 变成 7 个，21 处硬编码，
 * 任何一处漏改就是焦点窜位（按右跳两格、或横向跳回自己造成死锁）。
 *
 * 这里改成「按可见按钮数组 + 位置生成相邻映射」，纯函数可测。
 *
 * 关键语义（对齐 Apple tvOS / Apple Music 的控制条）：
 * - 左右按数组顺序线性移动；两端**自指**（不绕回另一端），
 *   引擎把「自指」识别为硬边界，不会飞到别处。
 * - 每个按钮的 down 指向自己：控制栏在最底部，按下没有去处。
 * - 控制栏整体位于歌词区下方，所以每个按钮的 up 由调用方指向歌词区焦点。
 */

export type PlayerControlId =
  | 'mode'
  | 'prev'
  | 'play'
  | 'next'
  | 'favorite'
  | 'quality'
  | 'queue'

/** 控制栏从左到右的标准顺序（P6 加收藏/音质后仍用这一份） */
export const PLAYER_CONTROLS: PlayerControlId[] = [
  'mode',
  'prev',
  'play',
  'next',
  'favorite',
  'quality',
  'queue'
]

export interface ControlNeighbors {
  left: PlayerControlId
  right: PlayerControlId
  down: PlayerControlId
}

/**
 * 生成整条控制栏的相邻关系。
 *
 * @param visible 实际渲染的按钮顺序（按能力过滤后的子集，例如没有音质信息时去掉 quality）
 * @returns id → 邻居映射
 */
export const buildControlNeighbors = (
  visible: PlayerControlId[] = PLAYER_CONTROLS,
): Record<string, ControlNeighbors> => {
  const result: Record<string, ControlNeighbors> = {}
  const count = visible.length
  if (!count) return result

  for (let i = 0; i < count; i++) {
    const id = visible[i]
    // 两端自指：引擎把 nextFocus* === 自身 handle 判为硬边界（见 tvFocusManager.markEdgeDeadEnd）
    result[id] = {
      left: i > 0 ? visible[i - 1] : id,
      right: i < count - 1 ? visible[i + 1] : id,
      down: id,
    }
  }
  return result
}

/**
 * 按能力筛出实际可见的按钮。
 *
 * 真实约束（来自现有 Player.tsx 与 P6 需求）：
 * - 没有音质信息（`meta.qualitys` 为空，常见于本地音频）→ 不渲染音质按钮
 * - 没有歌曲 → 收藏按钮无意义
 */
export const resolveVisibleControls = (options: {
  hasMusic: boolean
  hasQuality: boolean
  /** 播放模式按钮在任何状态都显示（纯 UI，不依赖歌曲） */
  includeMode?: boolean
}): PlayerControlId[] => {
  const { hasMusic, hasQuality, includeMode = true } = options
  const out: PlayerControlId[] = []
  if (includeMode) out.push('mode')
  out.push('prev', 'play', 'next')
  if (hasMusic) out.push('favorite')
  if (hasMusic && hasQuality) out.push('quality')
  out.push('queue')
  return out
}

/**
 * 把邻居映射翻译成 ready-to-spread 的 props。
 *
 * 传 handles 而不是 ref：节点句柄在首帧渲染后才可用，调用方用 `getNodeHandle()`
 * 现取现传；取不到（组件还没挂载）时回退成 `undefined`，让引擎按空间算法兜底，
 * 而不是传一个错误的句柄导致焦点飞走。
 */
export const resolveControlFocusProps = (
  id: PlayerControlId,
  neighbors: Record<string, ControlNeighbors>,
  handles: Partial<Record<PlayerControlId, number | null | undefined>>,
): { nextFocusLeft?: number, nextFocusRight?: number, nextFocusDown?: number } => {
  const own = neighbors[id]
  if (!own) return {}
  const pick = (target: PlayerControlId): number | undefined => {
    const handle = handles[target]
    return typeof handle === 'number' ? handle : undefined
  }
  const self = pick(id)
  return {
    // 自指时优先用自己的句柄；拿不到就不传，交回引擎
    nextFocusLeft: pick(own.left) ?? (own.left === id ? self : undefined),
    nextFocusRight: pick(own.right) ?? (own.right === id ? self : undefined),
    nextFocusDown: pick(own.down) ?? self
  }
}
