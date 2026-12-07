import { test, eq, ok } from './harness'
import { buildGridFocusProps, resolveGridNeighbors } from '../src/screens/TV/songlistGridFocus'

test('歌单网格（P6）：行内左右只在同一行走', () => {
  // 3 列，共 7 张：0 1 2 / 3 4 5 / 6
  const n0 = resolveGridNeighbors({ index: 0, total: 7, cols: 3 })
  eq(n0.left, null, '行首按左没有行内邻居')
  eq(n0.right, 1)
  const n2 = resolveGridNeighbors({ index: 2, total: 7, cols: 3 })
  eq(n2.right, null, '行尾按右没有行内邻居，不能跳到下一行行首')
  eq(n2.left, 1)
})

test('歌单网格（P6）：上下按同列跨行', () => {
  const n4 = resolveGridNeighbors({ index: 4, total: 7, cols: 3 })
  eq(n4.up, 1)
  eq(n4.down, 7 - 1, '末行不满一列时回退到该行最后一张（6）')
  const n1 = resolveGridNeighbors({ index: 1, total: 7, cols: 3 })
  eq(n1.up, null, '第一行按上没有行内上邻')
  eq(n1.down, 4)
})

test('歌单网格（P6）：末行缺列时上下回退到最后一张，不留死路', () => {
  // 3 列共 4 张：0 1 2 / 3
  const n2 = resolveGridNeighbors({ index: 2, total: 4, cols: 3 })
  eq(n2.down, 3, '第 2 列在末行没有对应卡，回退到末行最后一张')
  const n5 = resolveGridNeighbors({ index: 5, total: 6, cols: 3 })
  eq(n5.down, null)
})

test('歌单网格（P6）：单列布局上下连续、左右自指', () => {
  const n = resolveGridNeighbors({ index: 1, total: 3, cols: 1 })
  eq(n.up, 0)
  eq(n.down, 2)
  eq(n.left, null)
  eq(n.right, null)
})

test('歌单网格（P6）：空列表安全返回全 null', () => {
  eq(resolveGridNeighbors({ index: 0, total: 0, cols: 3 }), { up: null, down: null, left: null, right: null })
})

test('歌单网格（P6）：越界 index 被夹到合法范围', () => {
  const n = resolveGridNeighbors({ index: 99, total: 4, cols: 3 })
  eq(n.right, null, '夹到最后一张后行尾右键无邻居')
  const nNeg = resolveGridNeighbors({ index: -5, total: 4, cols: 3 })
  eq(nNeg.left, null)
  eq(nNeg.right, 1)
})

test('歌单网格（P6）：句柄齐全时翻译成真实 nextFocus 值', () => {
  const handles: Record<number, number> = { 0: 100, 1: 101, 2: 102, 3: 103, 4: 104, 5: 105 }
  // 3 列共 6 张：0 1 2 / 3 4 5 —— index 4 是第 2 行第 2 列
  const props = buildGridFocusProps({
    neighbors: resolveGridNeighbors({ index: 4, total: 6, cols: 3 }),
    getLocalHandle: (i) => handles[i] ?? null,
    selfHandle: 104,
  })
  eq(props.nextFocusUp, 101, '上邻 = 第 1 行第 2 列')
  eq(props.nextFocusLeft, 103)
  eq(props.nextFocusRight, 105, '不是行尾（4%3=1），右邻是 5')
  eq(props.nextFocusDown, 104, '已在末行（row 1 = lastRow），下面没有行 → 自指')
})

test('歌单网格（P6）：真行尾的右键才自指', () => {
  const handles: Record<number, number> = { 0: 100, 1: 101, 2: 102 }
  const props = buildGridFocusProps({
    neighbors: resolveGridNeighbors({ index: 2, total: 3, cols: 3 }),
    getLocalHandle: (i) => handles[i] ?? null,
    selfHandle: 102,
  })
  eq(props.nextFocusRight, 102, '行尾本来就没邻居 → 自指是正确的硬边界')
})

test('歌单网格（P6）：行首按左交给 edgeLeft（左栏按钮），拿不到就自指', () => {
  const base = {
    neighbors: resolveGridNeighbors({ index: 0, total: 6, cols: 3 }),
    getLocalHandle: (i: number) => 200 + i,
    selfHandle: 200,
  }
  eq(buildGridFocusProps({ ...base, edgeLeft: 999 }).nextFocusLeft, 999)
  eq(buildGridFocusProps({ ...base, edgeLeft: null }).nextFocusLeft, 200)
})

test('歌单网格（P6）：跨行显式接线优先于自指', () => {
  const props = buildGridFocusProps({
    // 第一行（0~2），没有行内上邻
    neighbors: resolveGridNeighbors({ index: 1, total: 6, cols: 3 }),
    getLocalHandle: (i) => 300 + i,
    selfHandle: 301,
    crossRowUp: 777,
  })
  eq(props.nextFocusUp, 777, '第一行按上走顶栏/另一行插槽的显式句柄')
})

test('歌单网格（P6）：句柄为 0/null 时不传错值（交回引擎）', () => {
  const props = buildGridFocusProps({
    neighbors: resolveGridNeighbors({ index: 1, total: 3, cols: 3 }),
    getLocalHandle: () => null,
    selfHandle: null,
  })
  eq(props.nextFocusUp, undefined, '自身也没挂载时 up 交回引擎，不能传 0')
  eq(props.nextFocusLeft, undefined)
})
