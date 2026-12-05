import { test, eq, ok } from './harness'
import { createEdgeCooldown, createMeasureCache } from '../src/components/TV/tvFocusCacheLogic'

type Rect = { x: number, y: number, width: number, height: number }

const makeRect = (y: number, h = 50): Rect => ({ x: 0, y, width: 100, height: h })

test('测量缓存（v1.9.33）：TTL 内复用，过期重测，零尺寸失效', () => {
  let clock = 1000
  const now = () => clock
  const cache = createMeasureCache<Rect>({ ttlMs: 200, now })

  // 首次写入后立即可读
  cache.set(1, makeRect(0))
  eq(cache.get(1), makeRect(0))
  eq(cache.size(), 1)

  // TTL 内重复 get 不改变内容
  clock = 1100
  eq(cache.get(1), makeRect(0))
  eq(cache.size(), 1)

  // 过期后返回 null 并清掉
  clock = 1300
  eq(cache.get(1), null)
  eq(cache.size(), 0)

  // 零尺寸 rect 不写入缓存（写入即被丢弃）
  cache.set(2, { x: 0, y: 0, width: 0, height: 0 })
  eq(cache.size(), 0)
  eq(cache.get(2), null)

  // 尺寸恰好为 1 也不可见（阈值 > 1）
  cache.set(3, { x: 0, y: 0, width: 1, height: 1 })
  eq(cache.size(), 0)

  // 正常尺寸可写入
  cache.set(4, makeRect(80))
  eq(cache.size(), 1)
  eq(cache.get(4), makeRect(80))
})

test('测量缓存：invalidate 与 clear 行为正确', () => {
  let clock = 5000
  const now = () => clock
  const cache = createMeasureCache<Rect>({ ttlMs: 200, now })

  cache.set(10, makeRect(0))
  cache.set(11, makeRect(100))
  eq(cache.size(), 2)

  cache.invalidate(10)
  eq(cache.get(10), null)
  ok(cache.get(11))

  cache.clear()
  eq(cache.size(), 0)
})

test('测量缓存：不同目标互不干扰', () => {
  let clock = 0
  const now = () => clock
  const cache = createMeasureCache<Rect>({ ttlMs: 200, now })

  cache.set(1, makeRect(0))
  cache.set(2, makeRect(78))
  cache.set(3, makeRect(156))

  eq(cache.get(1), makeRect(0))
  eq(cache.get(2), makeRect(78))
  eq(cache.get(3), makeRect(156))

  // 推进到 150ms：三条都还在 TTL 内
  clock = 150
  ok(cache.get(1))
  ok(cache.get(2))
  ok(cache.get(3))

  // 推进到 250ms：三条都过期（同一时刻写入，同时失效）
  clock = 250
  eq(cache.get(1), null)
  eq(cache.get(2), null)
  eq(cache.get(3), null)

  // 只刷新其中一条后，其余仍为过期态
  cache.set(2, makeRect(78))
  ok(cache.get(2))
  eq(cache.get(1), null)
  eq(cache.get(3), null)
})

test('边界冷却（v1.9.33）：同方向短路、异方向放行、超时自解、清除生效', () => {
  let clock = 0
  const now = () => clock
  const cd = createEdgeCooldown(400, now)

  // 未标记时任何方向都不冷却
  eq(cd.isCooling('down'), false)

  // 标记 down 后只有 down 冷却
  cd.markDeadEnd('down')
  eq(cd.isCooling('down'), true)
  eq(cd.isCooling('up'), false)
  eq(cd.isCooling('left'), false)
  eq(cd.isCooling('right'), false)
  eq(cd.current(), 'down')

  // 冷却期内重复查询仍为 true
  clock = 300
  eq(cd.isCooling('down'), true)

  // 超时自动解除
  clock = 401
  eq(cd.isCooling('down'), false)
  eq(cd.current(), null)

  // 清除后立即放行（模拟焦点成功移动）
  cd.markDeadEnd('down')
  eq(cd.isCooling('down'), true)
  cd.clear()
  eq(cd.isCooling('down'), false)
})

test('边界冷却：长按到底的测量次数被压到 1 次（队列场景回归）', () => {
  let clock = 0
  const now = () => clock
  const cd = createEdgeCooldown(400, now)

  // 模拟 moveTVFocus：冷却中直接短路，不进入测量
  let measureCount = 0
  const move = (direction: 'up' | 'down' | 'left' | 'right') => {
    if (cd.isCooling(direction)) return false
    measureCount += 1          // 真实测量（到底了，找不到候选）
    cd.markDeadEnd(direction)  // 标记死路
    return false
  }

  // 长按连发 30 次（期间时钟推进 300ms，仍在 400ms 冷却期内）
  for (let i = 0; i < 30; i++) {
    move('down')
    clock += 10
  }

  eq(measureCount, 1, '长按 30 次应只真实测量 1 次')

  // 冷却结束（时钟再推进 200ms）后可以再次测量
  clock += 200
  move('down')
  eq(measureCount, 2, '冷却结束后应允许重新测量')
})

test('测量缓存：189 行列表首次全量、之后 TTL 内零测量（长按场景）', () => {
  let clock = 0
  const now = () => clock
  const cache = createMeasureCache<Rect>({ ttlMs: 200, now })

  const ROWS = 189
  let realMeasureCalls = 0

  const measureAll = () => {
    for (let i = 0; i < ROWS; i++) {
      const hit = cache.get(i)
      if (hit) continue
      realMeasureCalls += 1
      cache.set(i, makeRect(i * 78))
    }
  }

  // 首次：全量测量
  measureAll()
  eq(realMeasureCalls, ROWS)

  // TTL 内连续按键 30 次：应完全命中缓存
  clock = 100
  for (let i = 0; i < 30; i++) measureAll()
  eq(realMeasureCalls, ROWS, 'TTL 内 30 次按键不应产生新的真实测量')

  // 过期后再测：重新全量
  clock = 400
  measureAll()
  eq(realMeasureCalls, ROWS * 2)
})
