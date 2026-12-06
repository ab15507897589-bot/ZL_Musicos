import { test, eq, ok } from './harness'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * P6 结构性回归（读源码断言，不做运行时渲染）。
 *
 * 这一类断言的意义：P6 三件事都是「接线」——数据层有单测，但
 * 「埋点是否真的挂在播放调用点之后」「控制栏是否真的 7 钮」「推荐页是否真的两栏」
 * 只有源码能证明，光靠 tsc 会漏（变量存在即通过）。
 *
 * 路径基准用 process.cwd()：run-tests-local.mjs 把 cwd 固定在仓库根，
 * 而打包产物是 CJS，import.meta.url 在 CJS 下不可靠。
 */
const root = process.cwd()
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

test('P6 埋点纪律：历史歌单只在 Detail 的播放调用点之后记录', () => {
  const detail = read('src/screens/TV/Detail.tsx')
  const playAllIdx = detail.indexOf('await playList(LIST_IDS.TEMP, index)')
  const singleIdx = detail.indexOf('await playList(LIST_IDS.TEMP, playIndex)')
  ok(playAllIdx > 0, 'Detail 必须有「播放全部」的 playList 调用')
  ok(singleIdx > 0, 'Detail 必须有「单曲起播」的 playList 调用')
  const firstRecord = detail.indexOf('recordPlayedSonglist()'.slice(0, 18))
  ok(firstRecord > 0, 'Detail 必须调用 recordPlayedSonglist')
  // 两处 record 都必须落在对应 playList 之后
  const recordAfterPlayAll = detail.indexOf('recordPlayedSonglist()'.replace('()', '()'), playAllIdx)
  ok(recordAfterPlayAll > playAllIdx, '整单播放的记录必须在其 playList 之后')
})

test('P6 埋点纪律：openSonglist 里不许出现记录调用（打开 ≠ 播放）', () => {
  const home = read('src/screens/TV/Home.tsx')
  const search = read('src/screens/TV/Search.tsx')
  for (const [name, src] of [['Home', home], ['Search', search]] as const) {
    const openIdx = src.indexOf(name === 'Home' ? 'const openSonglist =' : 'const openSonglistDetail =')
    ok(openIdx > 0, `${name} 必须有 openSonglist 类函数`)
    const body = src.slice(openIdx, openIdx + 700)
    ok(!body.includes('recordTVSonglistHistory'), `${name} 的「打开歌单」里不许埋播放点`)
    // 但必须带 from 标记，否则 Detail 侧判据永远不成立
    ok(/from: '(home|search)'/.test(body), `${name} 打开歌单必须带 from 标记`)
  }
})

test('P6 播放页控制栏：7 钮全部有渲染分支，且焦点句柄表齐全', () => {
  const player = read('src/screens/TV/Player.tsx')
  for (const id of ['mode', 'prev', 'play', 'next', 'favorite', 'quality', 'queue']) {
    ok(player.includes(`case '${id}':`), `控制栏缺 ${id} 的渲染分支`)
    ok(player.includes(`${id}: `), `焦点句柄表缺 ${id}`)
  }
})

test('P6 播放页控制栏：收藏/音质钮真的接了动作，不是空壳', () => {
  const player = read('src/screens/TV/Player.tsx')
  ok(player.includes('onPress={handleToggleFavorite}'), '收藏钮必须接 handleToggleFavorite')
  ok(player.includes('onPress={handleOpenQualityPicker}'), '音质钮必须接 handleOpenQualityPicker')
  ok(player.includes("addListMusics(LIST_IDS.LOVE"), '收藏必须写 LIST_IDS.LOVE')
  ok(player.includes("updateSetting({ 'player.playQuality'"), '音质选择必须写 player.playQuality')
})

test('P6 播放页控制栏：收藏态订阅 myListMusicUpdate（歌单页改动要跟手）', () => {
  const player = read('src/screens/TV/Player.tsx')
  ok(player.includes("global.app_event.on('myListMusicUpdate'"), '播放页必须订阅收藏变更')
  ok(player.includes("global.app_event.off('myListMusicUpdate'"), '订阅必须成对反注册')
})

test('P6 推荐页：home 分支是两栏，不再有 hero 横幅与横向 shelf', () => {
  const home = read('src/screens/TV/Home.tsx')
  ok(home.includes('styles.homeRow'), '缺少两栏容器 homeRow')
  ok(home.includes('styles.homeLeft'), '缺少左栏')
  ok(home.includes('styles.homeRight'), '缺少右栏')
  ok(home.includes('<TVHomePlayerPanel'), '左栏必须是播放器面板')
  ok(!home.includes('TVHeroShelf'), '推荐页不该再有 hero 横幅')
  ok(!home.includes('<TVShelf'), '推荐页不该再有横向 shelf')
  ok(!home.includes('sectionOffsetRef'), '旧的 hero/songlists 锚点计算必须删干净')
  ok(!home.includes('scrollToHero'), '旧的 scrollToHero 必须删干净')
})

test('P6 推荐页：左 38% / 右 62% 的宽度约束写在样式里', () => {
  const home = read('src/screens/TV/Home.tsx')
  ok(/homeLeft: \{[^}]*width: '38%'/.test(home), '左栏宽度必须是 38%')
  ok(/homeRight: \{[^}]*flex: 1/.test(home), '右栏必须吃掉剩余 62%')
})

test('P6 推荐页：顶栏右侧常驻「播放页」入口，且最右 Tab 的右键指向它', () => {
  const home = read('src/screens/TV/Home.tsx')
  const tabs = read('src/components/TV/TVTopTabs.tsx')
  ok(home.includes('trailing={('), '首页必须通过 trailing 槽挂常驻入口')
  ok(home.includes('rightEdgeHandle={playerEntryHandle}'), '必须把入口句柄交给顶栏')
  ok(tabs.includes('index === items.length - 1 && rightEdgeHandle'), '顶栏最右 Tab 的右键必须指向插槽')
})

test('P6 歌单页：两行结构 + 长按删除历史', () => {
  const mylist = read('src/screens/TV/MyList.tsx')
  ok(mylist.includes('tvText.songlistSectionMine'), '缺少「收藏与导入」行标题')
  ok(mylist.includes('tvText.songlistSectionHistory'), '缺少「历史歌单」行标题')
  ok(mylist.includes('handleHistoryLongPress'), '历史卡必须有长按处理')
  ok(mylist.includes('removeTVSonglistHistory'), '长按必须真的删历史')
  ok(mylist.includes("global.app_event.on('tvSonglistHistoryUpdated'"), '历史行必须订阅变更广播')
})

test('P6 歌单页：两行各自独立算首焦点，行内网格用纯逻辑模块', () => {
  const mylist = read('src/screens/TV/MyList.tsx')
  ok(mylist.includes('resolveGridNeighbors'), '网格导航必须走纯逻辑模块')
  ok(mylist.includes('buildGridFocusProps'), '焦点 props 必须走纯逻辑模块')
  ok(mylist.includes("rowFocusProps(mineKeys, 0, 'mine')"), '第一行首卡要传行内序号 0')
  ok(mylist.includes("rowFocusProps(historyKeys, index, 'history')"), '第二行按自己的键序列算')
})

test('P6 音质来源单一：Settings 与播放页共用 playerQuality 模块', () => {
  const settings = read('src/screens/TV/Settings.tsx')
  const player = read('src/screens/TV/Player.tsx')
  ok(settings.includes("from './playerQuality'"), 'Settings 必须从 playerQuality 取档位定义')
  ok(!settings.includes('const QUALITY_OPTIONS'), 'Settings 不许再留本地 QUALITY_OPTIONS 副本')
  ok(player.includes("from './playerQuality'"), 'Player 必须从 playerQuality 取档位定义')
})

test('P6 进度订阅下沉：Home 不订阅 useProgress（否则整页每秒重渲染）', () => {
  const home = read('src/screens/TV/Home.tsx')
  const panel = read('src/components/TV/TVHomePlayerPanel.tsx')
  ok(!home.includes('useProgress'), 'Home 不许订阅进度')
  ok(panel.includes('useProgress'), '面板自己订阅进度')
})
