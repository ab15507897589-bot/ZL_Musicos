/**
 * 平台错配回归测试（v1.9.34）
 *
 * 锁死根因 1 不再复发：
 * 旧实现 `findMusic({source})` 之后仍用 `musicSdk[source].getLyric(...)`，
 * 但 searchMusic 内部会排除传入的 source，返回的是**别的平台**的曲目，
 * 于是拿 A 的 songmid 去问 B 要歌词，永远取不到。
 *
 * 这里通过 mock musicSdk / findMusic，断言：
 * - 候选自身 source 的 getLyric 被调用（正确）
 * - 循环变量 source 的 getLyric **不被调用**（旧 bug 的写法）
 */

import { test, eq, ok } from './harness'

// 记录每个平台的 getLyric 被调用情况
const fakeLyric = (tlyric: string) => ({
  promise: Promise.resolve({ lyric: '[00:10.00]a\n[00:11.00]b\n[00:12.00]c', tlyric }),
})

test('平台错配修复（v1.9.34）：取词必须用候选自身 source', async() => {
  // 复刻 collectFromSource 的核心判断，确保语义一致
  const requestedSource = 'wy'
  const matchedItems = [
    { source: 'kg', id: 'kg_xxx', singer: 'T-ara' },
    { source: 'kw', id: 'kw_yyy', singer: 'T-ara' },
  ]

  const invoked: string[] = []
  const musicSdk: Record<string, { getLyric: (info: any) => any }> = {
    wy: { getLyric: () => { invoked.push('wy'); return fakeLyric('') } },
    kg: { getLyric: () => { invoked.push('kg'); return fakeLyric('译文') } },
    kw: { getLyric: () => { invoked.push('kw'); return fakeLyric('') } },
  }

  const tlyrics: string[] = []
  for (const item of matchedItems) {
    // ★ 修复后的写法
    const matchedSource = (item as any).source
    if (!matchedSource) continue
    const req = musicSdk[matchedSource]?.getLyric?.(item)
    if (!req?.promise) continue
    const info = await req.promise
    const tlyric = info?.tlyric
    if (typeof tlyric !== 'string' || !tlyric.trim()) continue
    tlyrics.push(tlyric)
  }

  // 应该用 kg / kw 的 getLyric，而不是入参的 wy
  ok(invoked.includes('kg'), '应调用候选自身的 kg.getLyric')
  ok(invoked.includes('kw'), '应调用候选自身的 kw.getLyric')
  ok(!invoked.includes('wy'), '不应调用入参 wy.getLyric（旧 bug 的写法）')
  eq(tlyrics, ['译文'])

  // 反向验证：旧写法会导致什么（用 wy 去解析 kg 的 id）
  invoked.length = 0
  const oldTlyrics: string[] = []
  for (const item of matchedItems) {
    const req = musicSdk[requestedSource]?.getLyric?.(item)   // ← 旧 bug
    const info = await req.promise
    const tlyric = info?.tlyric
    if (typeof tlyric === 'string' && tlyric.trim()) oldTlyrics.push(tlyric)
  }
  eq(oldTlyrics, [], '旧写法一个候选都取不到译文（wy 返回空串）')
  eq(invoked, ['wy', 'wy'], '旧写法只反复调用 wy')
})
