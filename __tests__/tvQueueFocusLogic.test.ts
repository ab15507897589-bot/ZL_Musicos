import { test, eq, ok } from './harness'
import {
  QUEUE_ACTION_COUNT,
  createQueueFocusState,
  moveQueueFocus,
  needsScrollToRow,
  reconcileQueueFocus,
  resolveInitialQueueRow,
} from '../src/components/TV/tvQueueFocusLogic'

test('初始态（P7-b）：有歌进列表首行，空队列进操作区', () => {
  const withItems = createQueueFocusState(10, 3)
  eq(withItems.zone, 'list')
  eq(withItems.row, 3)

  const empty = createQueueFocusState(0)
  eq(empty.zone, 'actions')
  eq(empty.action, 0)

  // 越界的初始行被夹紧
  eq(createQueueFocusState(5, 99).row, 4)
  eq(createQueueFocusState(5, -3).row, 0)
})

test('列表内移动（P7-b）：一次按键只走一行，不加速', () => {
  let state = createQueueFocusState(10, 0)
  for (let i = 1; i <= 5; i++) {
    const move = moveQueueFocus(state, 'down', 10)
    eq(move.changed, true)
    state = move.next
    eq(state.row, i, `第 ${i} 次按下应到第 ${i} 行`)
  }
  // 反向
  const up = moveQueueFocus(state, 'up', 10)
  eq(up.next.row, 4)
})

test('列表边界（P7-b）：末行再按下返回 changed=false，不假装移动', () => {
  const state = createQueueFocusState(10, 9)
  const move = moveQueueFocus(state, 'down', 10)
  eq(move.changed, false)
  eq(move.next.row, 9)
  eq(move.next, state, '边界处必须返回同一个对象，避免无谓 setState')
})

test('列表边界（P7-b）：首行按上进入操作区，再按下回第 0 行', () => {
  const atTop = createQueueFocusState(10, 0)
  const toActions = moveQueueFocus(atTop, 'up', 10)
  eq(toActions.changed, true)
  eq(toActions.next.zone, 'actions')
  eq(toActions.next.action, 0)

  const back = moveQueueFocus(toActions.next, 'down', 10)
  eq(back.changed, true)
  eq(back.next.zone, 'list')
  eq(back.next.row, 0)
})

test('操作区（P7-b）：左右切换两个按钮，边界不越界', () => {
  let state = createQueueFocusState(0)
  eq(state.zone, 'actions')

  const right = moveQueueFocus(state, 'right', 0)
  eq(right.next.action, 1)
  eq(right.changed, true)

  const rightAgain = moveQueueFocus(right.next, 'right', 0)
  eq(rightAgain.changed, false, '已在最右，不能再动')

  const left = moveQueueFocus(right.next, 'left', 0)
  eq(left.next.action, 0)

  const leftAgain = moveQueueFocus(left.next, 'left', 0)
  eq(leftAgain.changed, false, '已在最左，不能再动')

  eq(QUEUE_ACTION_COUNT, 2)
})

test('操作区（P7-b）：空队列时按下不动（没有行可去）', () => {
  const state = createQueueFocusState(0)
  const move = moveQueueFocus(state, 'down', 0)
  eq(move.changed, false)
  eq(move.next.zone, 'actions')
})

test('操作区（P7-b）：无操作按钮时不上行到操作区', () => {
  const atTop = createQueueFocusState(10, 0)
  const move = moveQueueFocus(atTop, 'up', 10, false)
  eq(move.changed, false)
  eq(move.next.zone, 'list')
})

test('列表内（P7-b）：左右不移动选中行', () => {
  const state = createQueueFocusState(10, 4)
  eq(moveQueueFocus(state, 'left', 10).changed, false)
  eq(moveQueueFocus(state, 'right', 10).changed, false)
})

test('长度变化收口（P7-b）：删掉末行后夹紧到最后一行', () => {
  const state = createQueueFocusState(10, 9)
  const move = reconcileQueueFocus(state, 7)
  eq(move.changed, true)
  eq(move.next.row, 6)
})

test('长度变化收口（P7-b）：清空队列自动跳操作区', () => {
  const state = createQueueFocusState(10, 5)
  const move = reconcileQueueFocus(state, 0)
  eq(move.changed, true)
  eq(move.next.zone, 'actions')
  eq(move.next.action, 0)
})

test('长度变化收口（P7-b）：队列从空变有值时不被强行拉回列表', () => {
  // 用户在操作区正要点「全部加入歌单」，此时队列有了新内容不应抢焦点
  const inActions = { zone: 'actions' as const, row: 0, action: 1 as const }
  const move = reconcileQueueFocus(inActions, 5)
  eq(move.changed, false)
  eq(move.next.zone, 'actions')
  eq(move.next.action, 1)
})

test('长度变化收口（P7-b）：无操作按钮时从操作区强制回列表', () => {
  const inActions = { zone: 'actions' as const, row: 0, action: 0 as const }
  const move = reconcileQueueFocus(inActions, 5, false)
  eq(move.changed, true)
  eq(move.next.zone, 'list')
  eq(move.next.row, 0)
})

test('长度变化收口（P7-b）：状态本就合法时返回原对象', () => {
  const state = createQueueFocusState(10, 3)
  const move = reconcileQueueFocus(state, 10)
  eq(move.changed, false)
  eq(move.next, state)
})

test('初始行（P7-b）：定位到正在播放那首，找不到回第 0 行', () => {
  const ids = ['a', 'b', 'c', 'd']
  eq(resolveInitialQueueRow(ids, 'c'), 2)
  eq(resolveInitialQueueRow(ids, 'zzz'), 0)
  eq(resolveInitialQueueRow(ids, null), 0)
  eq(resolveInitialQueueRow(ids, undefined), 0)
  eq(resolveInitialQueueRow([], 'a'), 0)
})

test('滚动判定（P7-b）：只在选中行快出可见区时才请求滚动', () => {
  // 视口能显示 10 行，margin 1 → 安全区是 [first+1, first+8]。
  // 注意 margin 的语义：贴边行**也**要请求滚动，把焦点行拉向 42% 锚点位置
  // （在列表最顶/最底时 scrollToIndex 会被夹紧成 no-op，代价为零）。
  eq(needsScrollToRow(5, 0, 10), false, '中间行不需要滚')
  eq(needsScrollToRow(0, 0, 10), true, '首行贴边 → 请求滚（顶部会被夹紧成 no-op）')
  eq(needsScrollToRow(9, 0, 10), true, '末行贴边 → 请求滚')
  // margin=3、视口 10 行 → 安全区是 [3, 6]
  eq(needsScrollToRow(3, 0, 10, 3), false, '3 正好是安全区下沿，不滚')
  eq(needsScrollToRow(2, 0, 10, 3), true, '2 在安全区外，要滚')
  eq(needsScrollToRow(6, 0, 10, 3), false, '6 正好是安全区上沿，不滚')
  eq(needsScrollToRow(7, 0, 10, 3), true, '7 在安全区外，要滚')

  // 视口下移后的相对位置
  eq(needsScrollToRow(12, 10, 10), false, '12 在 10~19 的中间')
  eq(needsScrollToRow(19, 10, 10), true, '19 贴底要滚')
  eq(needsScrollToRow(9, 10, 10), true, '9 在视口上方要滚')

  // margin=0 时完全是「看不见才滚」
  eq(needsScrollToRow(0, 0, 10, 0), false)
  eq(needsScrollToRow(9, 0, 10, 0), false)
  eq(needsScrollToRow(10, 0, 10, 0), true)

  // 未测量时不主动滚
  eq(needsScrollToRow(0, 0, 0), false)
})
