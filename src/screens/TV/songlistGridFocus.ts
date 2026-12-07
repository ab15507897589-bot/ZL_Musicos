/**
 * 歌单网格的卡内焦点导航（P6：我的歌单页拆成「收藏与导入 / 历史歌单」两行后抽出来）。
 *
 * 为什么需要：MyList 原来只有一排 grid，卡内 nextFocus* 用「index±cols」现算。
 * 拆成两行之后每行是独立 grid，行内左右走、行尾越界要交给引擎兜底或直指下一行同一列，
 * 手写极易出错（越界传 null → 焦点悬空；传错行 → 焦点飞掉）。
 *
 * 纯函数、零 RN 依赖，可单测。
 */

export interface GridNeighborOptions {
  /** 当前卡在行内的序号（0 起） */
  index: number
  /** 行内卡片总数 */
  total: number
  /** 每行几列 */
  cols: number
}

export interface GridNeighborIndexes {
  /** 上一行同列（没有则 null） */
  up: number | null
  /** 下一行同列（没有则 null） */
  down: number | null
  /** 行内左邻（行首为 null） */
  left: number | null
  /** 行内右邻（行尾为 null） */
  right: number | null
}

/**
 * 计算行内四向邻居。
 *
 * 语义（与 MyList/Home 现有写法一致，本轮只是收口）：
 * - 左右只在**同一行内**移动，到行首/行尾返回 null，由调用方决定「自指」还是「交给引擎」；
 * - 上下按同列跨行：行不足一列时回退到该行最后一张（避免中间行右端缺列时按键无路可走）；
 * - 末行缺列同样回退到最后一张。
 */
export const resolveGridNeighbors = ({ index, total, cols }: GridNeighborOptions): GridNeighborIndexes => {
  if (total <= 0) return { up: null, down: null, left: null, right: null }
  const safeCols = Math.max(1, cols)
  const idx = Math.max(0, Math.min(total - 1, index))
  const row = Math.floor(idx / safeCols)
  const col = idx % safeCols
  const lastRow = Math.floor((total - 1) / safeCols)

  const atSameCol = (rowIndex: number): number | null => {
    if (rowIndex < 0 || rowIndex > lastRow) return null
    const candidate = rowIndex * safeCols + col
    if (candidate < total) return candidate
    // 该行不满（末行常见）：退到该行最后一张
    const rowLast = Math.min((rowIndex + 1) * safeCols - 1, total - 1)
    return rowLast >= 0 ? rowLast : null
  }

  return {
    up: atSameCol(row - 1),
    down: atSameCol(row + 1),
    left: col === 0 ? null : idx - 1,
    // 行尾或末行最后一张都没有右邻：idx + 1 越界时必须给 null，
    // 否则会算出「自己」当右邻（等于自指），语义和边界判定都对不上
    right: (col === safeCols - 1 || idx + 1 >= total) ? null : idx + 1,
  }
}

/**
 * 把「行内邻居」翻译成实际要传给卡片的 nextFocus* 值。
 *
 * 三种情况的处理**必须分开**（这是本轮修缺陷的核心）：
 *
 * 1. 邻居存在、句柄也拿到了 → 传该句柄。
 * 2. 邻居存在、但句柄拿不到（相邻卡还没挂载 / 刚被裁掉）→ **不传（undefined）**，
 *    交回引擎按几何算法兜底。绝不能传 `selfHandle`：引擎把
 *    `nextFocus* === 自身句柄` 判成硬边界并加 400ms 冷却，用户按键就像没反应。
 * 3. 邻居本来就不存在（行首/行尾/首行按上）→ 走 crossRow* / edge* 兜底；
 *    还是没有则自指（这是**真的**没有去处，自指语义正确）。
 *
 * 首帧 ref 全为空时走情况 2 与 3 的组合，因此不会出现「冷启动头两帧按上不去」。
 */
export const buildGridFocusProps = (options: {
  neighbors: GridNeighborIndexes
  /** 取本行某 index 的句柄 */
  getLocalHandle: (index: number) => number | null
  /** 本卡自身句柄 */
  selfHandle: number | null
  /** 第一行按下要去的另一行同列句柄（没有则不传） */
  crossRowDown?: number | null
  /** 第二行按上要去的另一行同列句柄（没有则不传） */
  crossRowUp?: number | null
  /** 首行按上要去的目标（顶栏 Tab）；不传则自指 */
  edgeUp?: number | null
  /** 行首按左要去的目标（如另一栏的按钮）；不传则自指 */
  edgeLeft?: number | null
  /** 行尾按右要去的目标；不传则自指 */
  edgeRight?: number | null
}): { nextFocusUp?: number, nextFocusDown?: number, nextFocusLeft?: number, nextFocusRight?: number } => {
  const { neighbors, getLocalHandle, selfHandle } = options
  const pick = (value: number | null | undefined): number | undefined => (
    typeof value === 'number' && value > 0 ? value : undefined
  )
  const self = pick(selfHandle)

  /**
   * 一个方向的计算：
   * @param neighborIndex 行内邻居下标（null = 该方向没有邻居）
   * @param fallbacks 邻居不存在时依次尝试的兜底句柄
   */
  const resolveDir = (
    neighborIndex: number | null,
    fallbacks: Array<number | null | undefined>,
  ): number | undefined => {
    if (neighborIndex != null) {
      const handle = getLocalHandle(neighborIndex)
      // 情况 2：邻居在但没挂载 → 交给引擎，绝不退化成自指
      return pick(handle)
    }
    // 情况 3：本来就没有邻居 → 兜底链
    for (const candidate of fallbacks) {
      const handle = pick(candidate)
      if (handle != null) return handle
    }
    return self
  }

  return {
    nextFocusUp: resolveDir(neighbors.up, [options.crossRowUp, options.edgeUp]),
    nextFocusDown: resolveDir(neighbors.down, [options.crossRowDown]),
    nextFocusLeft: resolveDir(neighbors.left, [options.edgeLeft]),
    nextFocusRight: resolveDir(neighbors.right, [options.edgeRight]),
  }
}
