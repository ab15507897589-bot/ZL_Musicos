import { test, eq, ok } from './harness'
import {
  PLAYER_CONTROLS,
  buildControlNeighbors,
  resolveControlFocusProps,
  resolveVisibleControls,
} from '../src/screens/TV/playerControlRing'

test('控制栏顺序（P7-b）：标准 7 钮从左到右', () => {
  eq(PLAYER_CONTROLS, ['mode', 'prev', 'play', 'next', 'favorite', 'quality', 'queue'])
})

test('相邻关系（P7-b）：中间按钮左右各一格，down 指向自己', () => {
  const n = buildControlNeighbors()
  eq(n.play.left, 'prev')
  eq(n.play.right, 'next')
  eq(n.play.down, 'play')

  eq(n.next.left, 'play')
  eq(n.next.right, 'favorite')
})

test('相邻关系（P7-b）：两端自指，不绕回另一端', () => {
  const n = buildControlNeighbors()
  // 最左
  eq(n.mode.left, 'mode', '最左的左键必须自指（硬边界），不能绕到 queue')
  // 最右
  eq(n.queue.right, 'queue', '最右的右键必须自指')
  eq(n.queue.down, 'queue')
})

test('相邻关系（P7-b）：按可见子集生成，链不断', () => {
  // 没有收藏和音质（本地音频常见）
  const n = buildControlNeighbors(['mode', 'prev', 'play', 'next', 'queue'])
  eq(n.mode.left, 'mode')
  eq(n.next.right, 'queue', 'next 的右边直接接 queue，不指向不存在的 favorite')
  eq(n.queue.left, 'next')
  eq(n.queue.right, 'queue')
  eq(Object.keys(n).length, 5)
})

test('相邻关系（P7-b）：单按钮时三个方向全自指', () => {
  const n = buildControlNeighbors(['play'])
  eq(n.play.left, 'play')
  eq(n.play.right, 'play')
  eq(n.play.down, 'play')
})

test('相邻关系（P7-b）：空数组返回空映射，不崩', () => {
  eq(buildControlNeighbors([]), {})
})

test('可见按钮（P7-b）：有歌有音质 → 全 7 钮', () => {
  eq(resolveVisibleControls({ hasMusic: true, hasQuality: true }), [
    'mode', 'prev', 'play', 'next', 'favorite', 'quality', 'queue',
  ])
})

test('可见按钮（P7-b）：无歌 → 无收藏无音质，基础 5 钮', () => {
  eq(resolveVisibleControls({ hasMusic: false, hasQuality: false }), [
    'mode', 'prev', 'play', 'next', 'queue',
  ])
})

test('可见按钮（P7-b）：有歌但无音质信息 → 6 钮（去掉 quality）', () => {
  eq(resolveVisibleControls({ hasMusic: true, hasQuality: false }), [
    'mode', 'prev', 'play', 'next', 'favorite', 'queue',
  ])
})

test('可见按钮（P7-b）：可去掉播放模式钮', () => {
  eq(resolveVisibleControls({ hasMusic: true, hasQuality: true, includeMode: false }), [
    'prev', 'play', 'next', 'favorite', 'quality', 'queue',
  ])
})

test('焦点 props（P7-b）：句柄齐全时直接映射', () => {
  const n = buildControlNeighbors()
  const handles = { mode: 1, prev: 2, play: 3, next: 4, favorite: 5, quality: 6, queue: 7 }
  const p = resolveControlFocusProps('play', n, handles)
  eq(p.nextFocusLeft, 2)
  eq(p.nextFocusRight, 4)
  eq(p.nextFocusDown, 3)
})

test('焦点 props（P7-b）：邻居句柄缺失时不传错值，交回引擎', () => {
  const n = buildControlNeighbors()
  // 只有 play 自己挂载了
  const p = resolveControlFocusProps('play', n, { play: 3 })
  eq(p.nextFocusLeft, undefined, 'prev 没挂载 → 不能传个错误句柄')
  eq(p.nextFocusRight, undefined)
  eq(p.nextFocusDown, 3, 'down 自指，自己挂载了就能传')
})

test('焦点 props（P7-b）：自指且自身句柄也缺失 → 全 undefined', () => {
  const n = buildControlNeighbors()
  const p = resolveControlFocusProps('mode', n, {})
  eq(p.nextFocusLeft, undefined)
  eq(p.nextFocusDown, undefined)
})

test('焦点 props（P7-b）：未知 id 返回空对象', () => {
  const n = buildControlNeighbors()
  const p = resolveControlFocusProps('nope' as any, n, {})
  eq(p, {})
})

test('焦点链完整性（P7-b）：从最左按右能走到最右，且不串位', () => {
  const visible = resolveVisibleControls({ hasMusic: true, hasQuality: true })
  const n = buildControlNeighbors(visible)
  const walked: string[] = []
  let cur = visible[0]
  for (let i = 0; i < visible.length - 1; i++) {
    walked.push(cur)
    cur = n[cur].right
  }
  walked.push(cur)
  eq(walked, visible, '一路按右必须依次经过每个按钮，正好停在最后一个')
  ok(n[cur].right === cur, '到最右后右键自指')
})
