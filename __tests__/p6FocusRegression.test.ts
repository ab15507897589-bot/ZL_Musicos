import { test, eq, ok } from './harness'
import {
  buildGridFocusProps,
  resolveGridNeighbors,
} from '../src/screens/TV/songlistGridFocus'

/**
 * P6 审查修复回归（焦点）。
 *
 * 这一组断言的核心是**区分三种情况**（这是第一版实现踩的坑）：
 *   A. 邻居存在 + 句柄拿到 → 传句柄
 *   B. 邻居存在 + 句柄没挂载 → 不传（交回引擎），**绝不退化成自指**
 *   C. 邻居本来不存在 → 走 crossRow* / edge* 兜底，最后才自指
 *
 * 第一版把 B 和 C 混成一件事（一律 `?? selfHandle`），后果是：
 * 冷启动头一两帧 ref 全空时，所有方向都被写成自指 → 引擎判硬边界 → 按键没反应。
 */

test('焦点回归（P6修）：邻居存在但句柄没挂载 → 不传，不能退化成自指', () => {
  // 3 列共 6 张，中间卡（index 1）的左右邻居都存在
  const neighbors = resolveGridNeighbors({ index: 1, total: 6, cols: 3 })
  eq(neighbors.left, 0)
  eq(neighbors.right, 2)

  // 只有自己挂载了（104），邻居都还没挂上
  const props = buildGridFocusProps({
    neighbors,
    getLocalHandle: () => null,
    selfHandle: 104,
  })
  eq(props.nextFocusLeft, undefined, '邻居存在但没句柄 → 交回引擎；传 104 会让引擎判硬边界')
  eq(props.nextFocusRight, undefined)
  // 上邻（index 4? 不，index 1 在首行）—— 首行按上本来没邻居，走兜底自指
  eq(props.nextFocusUp, 104, '首行按上确实没有去处，自指正确')
})

test('焦点回归（P6修）：邻居存在且句柄齐全 → 正常传句柄', () => {
  const handles: Record<number, number> = { 0: 100, 1: 101, 2: 102, 3: 103, 4: 104, 5: 105 }
  const props = buildGridFocusProps({
    neighbors: resolveGridNeighbors({ index: 1, total: 6, cols: 3 }),
    getLocalHandle: i => handles[i] ?? null,
    selfHandle: 101,
  })
  eq(props.nextFocusLeft, 100)
  eq(props.nextFocusRight, 102)
  eq(props.nextFocusDown, 104)
})

test('焦点回归（P6修）：首行按上走 edgeUp（顶栏），不是自指 —— 阻塞缺陷本体', () => {
  const handles: Record<number, number> = { 0: 100, 1: 101, 2: 102 }
  const base = {
    neighbors: resolveGridNeighbors({ index: 1, total: 3, cols: 3 }),
    getLocalHandle: (i: number) => handles[i] ?? null,
    selfHandle: 101,
  }
  // 有顶栏句柄 → 用它（旧实现传 null 会落 self，按上完全没反应）
  eq(buildGridFocusProps({ ...base, edgeUp: 900 }).nextFocusUp, 900)
  // 顶栏也没挂载 → 才自指
  eq(buildGridFocusProps({ ...base, edgeUp: null }).nextFocusUp, 101)
  eq(buildGridFocusProps({ ...base, edgeUp: undefined }).nextFocusUp, 101)
})

test('焦点回归（P6修）：第二行按上有 crossRowUp 时不看 edgeUp', () => {
  // 3 列共 6 张，index 4 是第二行第 2 列
  const handles: Record<number, number> = { 1: 201, 4: 204 }
  const props = buildGridFocusProps({
    neighbors: resolveGridNeighbors({ index: 4, total: 6, cols: 3 }),
    getLocalHandle: i => handles[i] ?? null,
    selfHandle: 204,
    crossRowUp: 301,   // 第一行同列
    edgeUp: 900,       // 顶栏（不该被用到）
  })
  eq(props.nextFocusUp, 201, '行内上邻有句柄时优先用它，轮不到 crossRowUp/edgeUp')
})

test('焦点回归（P6修）：行内没有下邻时才走 crossRowDown（跨到另一行）', () => {
  const handles: Record<number, number> = { 1: 201 }
  // 单行布局（cols = total）：index 1 的下邻不存在 → 才会用 crossRowDown
  const props = buildGridFocusProps({
    neighbors: resolveGridNeighbors({ index: 1, total: 3, cols: 3 }),
    getLocalHandle: i => handles[i] ?? null,
    selfHandle: 201,
    crossRowDown: 401,
  })
  eq(props.nextFocusDown, 401, '第二行没卡时不传 crossRowDown，有卡时必须走它')

  // 对照：多行布局下行内下邻存在，优先用它，crossRowDown 不参与
  const multiRowHandles: Record<number, number> = { 1: 201, 4: 204 }
  const multi = buildGridFocusProps({
    neighbors: resolveGridNeighbors({ index: 1, total: 6, cols: 3 }),
    getLocalHandle: i => multiRowHandles[i] ?? null,
    selfHandle: 201,
    crossRowDown: 401,
  })
  eq(multi.nextFocusDown, 204, '行内下邻有句柄时优先，轮不到 crossRowDown')
})

test('焦点回归（P6修）：行首按左有 edgeLeft 时用它，没有才自指', () => {
  const handles: Record<number, number> = { 0: 100, 1: 101 }
  const base = {
    neighbors: resolveGridNeighbors({ index: 0, total: 2, cols: 2 }),
    getLocalHandle: (i: number) => handles[i] ?? null,
    selfHandle: 100,
  }
  eq(buildGridFocusProps({ ...base, edgeLeft: 777 }).nextFocusLeft, 777)
  eq(buildGridFocusProps({ ...base, edgeLeft: null }).nextFocusLeft, 100)
})

test('焦点回归（P6修）：全部句柄为空且无线索 → 四向全 undefined，交回引擎', () => {
  // 邻居都在但都没挂载，首行按上也没顶栏句柄 → 引擎几何兜底，而不是自指锁死
  const props = buildGridFocusProps({
    neighbors: resolveGridNeighbors({ index: 1, total: 6, cols: 3 }),
    getLocalHandle: () => null,
    selfHandle: null,
  })
  eq(props.nextFocusLeft, undefined)
  eq(props.nextFocusRight, undefined)
  eq(props.nextFocusDown, undefined)
  eq(props.nextFocusUp, undefined)
})

test('焦点回归（P6修）：句柄 0 视为无效（不是有效 node handle）', () => {
  const props = buildGridFocusProps({
    neighbors: resolveGridNeighbors({ index: 1, total: 6, cols: 3 }),
    getLocalHandle: () => 0,
    selfHandle: 0,
  })
  eq(props.nextFocusLeft, undefined)
  eq(props.nextFocusUp, undefined)
})
