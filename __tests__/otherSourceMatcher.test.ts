import { test, eq, ok } from './harness'
import {
  DEFAULT_MAX_INTERVAL_DIFF_SEC,
  describeCandidate,
  filterStr,
  intervalToSeconds,
  rankCandidates,
  sortSingle,
} from '../src/core/lyrics/OtherSourceMatcher'

const track = (
  source: string,
  name: string,
  singer: string,
  albumName = '',
  interval = '03:30',
) => ({ source, name, singer, albumName, interval })

test('规范化（P7-a）：多歌手排序后比较，抵消顺序差异', () => {
  // Walkman sortSingle：分隔符统一成「、」再排序
  eq(sortSingle('T-ara、孝敏'), sortSingle('孝敏、T-ara'))
  eq(sortSingle('A、B'), 'A、B')
  eq(sortSingle('B、A'), 'A、B')
  eq(sortSingle('single'), 'single')
  eq(sortSingle(''), '')
  eq(sortSingle(null), '')

  // 全角/半角分隔符都要认
  eq(sortSingle('B，A'), 'A、B')
  eq(sortSingle('B;A'), 'A、B')
  eq(sortSingle('B/A'), 'A、B')
})

test('规范化（P7-a）：去空格与标点后小写', () => {
  eq(filterStr('  Hello, World! '), 'helloworld')
  eq(filterStr('T-ara'), 'tara')
  eq(filterStr('（你好）'), '你好')
  eq(filterStr(''), '')
  eq(filterStr(null), '')
  eq(filterStr(undefined), '')
})

test('时长解析（P7-a）：mm:ss / hh:mm:ss / 数字秒', () => {
  eq(intervalToSeconds('03:30'), 210)
  eq(intervalToSeconds('01:03:30'), 3810)
  eq(intervalToSeconds('00:45'), 45)
  eq(intervalToSeconds(''), 0)
  eq(intervalToSeconds(null), 0)
  eq(intervalToSeconds(undefined), 0)
  eq(intervalToSeconds(210), 210)
  eq(intervalToSeconds('bad'), 0)
})

test('候选排序（P7-a）：九级谓词把「歌名+歌手+时长全中」排最前', () => {
  const query = { name: 'Roly-Poly', singer: 'T-ara', albumName: 'John Travolta Wannabe', interval: '03:30', source: 'tx' }
  const groups = new Map<string, any[]>([
    ['wy', [track('wy', 'Roly-Poly', 'T-ara', 'John Travolta Wannabe', '03:30')]],
    ['kg', [track('kg', 'Roly-Poly', 'T-ara', '其他专辑', '03:31')]],
    ['kw', [track('kw', 'Roly-Poly (Live)', 'T-ara', '', '03:30')]],
    ['mg', [
      track('mg', 'Roly-Poly', 'BESTie', '', '03:30'),           // 同名不同歌手（翻唱）
      track('mg', 'Roly-Poly', 'T-ara', '', '03:30'),            // 同名同歌手
    ]],
  ])
  const ranked = rankCandidates(groups, query)
  ok(ranked.length >= 4, '每个平台至少各出 1 个')
  // 第一必须是 wy：歌名+歌手+专辑+时长全中
  eq(ranked[0].source, 'wy')
  eq(ranked[0].rankClass, 0)
  // 每个平台只挑一条：mg 挑了 T-ara，翻唱 BESTie 直接被淘汰
  const mgPicked = ranked.filter(item => item.source === 'mg')
  eq(mgPicked.length, 1, '同一平台只出一个候选')
  eq(mgPicked[0].singer, 'T-ara', '同名同歌手必须优先于翻唱')
})

test('候选排序（P7-a）：平台内三级全不命中则不出候选（Walkman 严格过滤）', () => {
  // Walkman rank() 的 picked 循环只有 hit1/hit2/hit3 三条分支，全不命中就 continue，
  // 该平台不产出候选。这是「宁可没译文、也不错配翻唱」的第一道闸。
  const query = { name: 'Song', singer: 'Original', interval: '03:00', source: 'tx' }
  const groups = new Map<string, any[]>([
    ['mg', [track('mg', '完全不同的歌', 'Cover Band', '别的专辑', '03:00')]],
  ])
  const ranked = rankCandidates(groups, query)
  eq(ranked.length, 0, '歌名/歌手/专辑三级都不命中 → 该平台不候选')
})

test('候选排序（P7-a）：同名同歌手但专辑不同仍会出候选（hit2 兜底）', () => {
  // 翻唱常见形态：歌名、歌手都对，专辑与时长不同 → hit2 命中，允许进入后续取词。
  // 注意 Walkman 的第 0 级谓词只看「歌名 + 歌手 + 时长」，不含专辑，
  // 所以专辑不同仍可能拿 rankClass 0 —— 专辑只用于第 1/8 级区分。
  const query = { name: 'Song', singer: 'Singer', albumName: 'Original Album', interval: '03:00', source: 'tx' }
  const groups = new Map<string, any[]>([
    ['mg', [track('mg', 'Song', 'Singer', 'Another Album', '03:05')]],
  ])
  const ranked = rankCandidates(groups, query)
  eq(ranked.length, 1)
  eq(ranked[0].albumName, 'Another Album')
})

test('候选排序（P7-a）：专辑只在时长不合时参与分级（Walkman 谓词顺序）', () => {
  // Walkman 的第 0 级谓词是「歌名+歌手+时长」，不含专辑，
  // 所以只要时长也对，专辑不同仍是 rankClass 0；
  // 专辑（第 1 级）只有在时长达不到时才会成为区分依据。
  const query = { name: 'Song', singer: 'Singer', albumName: 'Album', interval: '03:00', source: 'tx' }

  // 场景 A：两个都时长匹配 → 都是 0 级，专辑不参与降级
  const bothInTime = rankCandidates(new Map<string, any[]>([
    ['wy', [track('wy', 'Song', 'Singer', 'Other', '03:00')]],
    ['mg', [track('mg', 'Song', 'Singer', 'Album', '03:00')]],
  ]), query)
  eq(bothInTime.length, 2)
  eq(bothInTime.every(item => item.rankClass === 0), true)

  // 场景 B：时长不合 → 专辑匹配的那个拿到更靠前的级别
  const offTime = rankCandidates(new Map<string, any[]>([
    ['wy', [track('wy', 'Song', 'Singer', 'Other', '09:00')]],
    ['mg', [track('mg', 'Song', 'Singer', 'Album', '09:00')]],
  ]), query)
  eq(offTime.length, 2)
  eq(offTime.find(item => item.albumName === 'Album')?.rankClass, 1)
  eq(offTime.find(item => item.albumName === 'Other')?.rankClass, 2)
})

test('候选排序（P7-a）：时长差超阈值被过滤，但保留兜底', () => {
  const query = { name: 'Song', singer: 'Singer', interval: '03:00', source: 'tx' }
  // 时长差 60 秒 —— 超出默认 10 秒
  const groups = new Map<string, any[]>([
    ['wy', [track('wy', 'Song', 'Singer', '', '04:00')]],
  ])
  const ranked = rankCandidates(groups, query)
  // 平台内过滤后为空会退回 annotated（保证至少有一个候选可试）
  eq(ranked.length, 1)
  eq(DEFAULT_MAX_INTERVAL_DIFF_SEC, 10)
})

test('候选排序（P7-a）：空组/脏数据不崩', () => {
  const query = { name: 'Song', singer: 'Singer', interval: '03:00', source: 'tx' }
  eq(rankCandidates(new Map(), query).length, 0)
  eq(rankCandidates(new Map([['wy', [] as any[]]]), query).length, 0)
  // 缺 source / name 的脏条目被过滤
  const dirty = new Map<string, any[]>([['wy', [{ name: 'Song' }, null as any, { source: 'wy' }]]])
  eq(rankCandidates(dirty, query).length, 0)
})

test('候选排序（P7-a）：每个平台只挑一条最可信的', () => {
  const query = { name: 'Song', singer: 'Singer', albumName: 'Album', interval: '03:00', source: 'tx' }
  const groups = new Map<string, any[]>([
    ['wy', [
      track('wy', 'Song', 'Other', '', '03:00'),        // 同名错歌手
      track('wy', 'Song', 'Singer', 'Album', '03:00'), // 全中
      track('wy', 'Song', 'Singer', '', '03:00'),      // 次优
    ]],
  ])
  const ranked = rankCandidates(groups, query)
  eq(ranked.length, 1)
  eq(ranked[0].albumName, 'Album')
})

test('候选排序（P7-a）：歌手为空时不构成否决', () => {
  const query = { name: 'Song', singer: '', interval: '03:00', source: 'tx' }
  const groups = new Map<string, any[]>([
    ['wy', [track('wy', 'Song', '任何人', '', '03:00')]],
  ])
  const ranked = rankCandidates(groups, query)
  eq(ranked.length, 1)
})

test('describeCandidate（P7-a）：诊断标签含平台/歌名/歌手/时长/级别', () => {
  const groups = new Map<string, any[]>([
    ['wy', [track('wy', 'Song', 'Singer', 'Album', '03:00')]],
  ])
  const ranked = rankCandidates(groups, { name: 'Song', singer: 'Singer', albumName: 'Album', interval: '03:00', source: 'tx' })
  const label = describeCandidate(ranked[0])
  ok(label.startsWith('wy:Song/Singer/Album@180s#'))
})
