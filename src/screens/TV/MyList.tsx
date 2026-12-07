import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { ScrollView, View, findNodeHandle, type TextStyle, type ViewStyle } from 'react-native'
import TVAppleScaffold from '@/components/TV/TVAppleScaffold'
import TVTopTabs from '@/components/TV/TVTopTabs'
import TVText from '@/components/TV/TVText'
import TVPosterCard from '@/components/TV/TVPosterCard'
import TVGlassPanel from '@/components/TV/TVGlassPanel'
import type Focusable from '@/components/TV/Focusable'
import { showTVDialog } from '@/components/TV/TVDialog'
import { tvColors, tvSize } from '@/theme/tv'
import { useTVTheme } from '@/theme/tvTheme'
import { useMyList } from '@/store/list/hook'
import { getListMusics } from '@/core/list'
import { getPicUrl } from '@/core/music/online'
import { getTVUserListCovers, resolvePlaylistCover, saveTVUserListCover, subscribeTVUserListCovers } from '@/core/tvListCovers'
import {
  loadTVSonglistHistory,
  removeTVSonglistHistory,
  songlistHistoryKey,
  type TVSonglistHistoryItem,
} from '@/core/tvSonglistHistory'
import { debugLog } from '@/utils/nativeModules/utils'
import { LIST_IDS } from '@/config/constant'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { pushTVDetailScreen, pushTVPlayerScreen, pushTVRenameScreen } from '@/navigation/navigation'
import { useTVFocusRef } from '@/components/TV/useTVFocusRef'
import { focusTVTargetByRef } from '@/components/TV/tvFocusManager'
import { useTVFocusRefresh } from '@/components/TV/useTVFocusRefresh'
import { useTVNavigationBack } from '@/utils/hooks/useTVNavigationBack'
import { useTVRemoteActions } from '@/utils/hooks/useTVRemoteActions'
import { tvText } from './labels'
import { createTVTabs, getSourceName } from './utils'
import type { TVTabPanelProps } from './tvTabShell'
import { buildGridFocusProps, resolveGridNeighbors } from './songlistGridFocus'

type FocusNode = ComponentRef<typeof Focusable> | null
type FocusRefMap = Record<string, FocusNode>
interface SonglistResult { ok: boolean, message: string }

// 手机端导入/改名/删除的结果缓存在模块级：本页被切走再回来时组件会重新挂载、
// state 会被重置，这里留一份，保证用户回到本页仍能看到「上次的结果」。
let lastSonglistResultCache: SonglistResult | null = null

// 面板内边距。抽成常量是为了让「聚焦滚动」的坐标换算与 styles.panel 用同一个值，不会各写一份。
const PANEL_PADDING = tvSize(28)
const CARD_GAP = tvSize(18)

function TVMyList({
  componentId,
  embedded,
  topTabRef,
  onPrimaryFocusNodeChange,
  onRegisterScrollTop,
}: TVTabPanelProps) {
  const palette = useTVTheme()
  const musicInfo = usePlayerMusicInfo()
  const allLists = useMyList()
  // 「我的歌单」只展示用户自己建的（含手机导入的）列表，试听列表/我的收藏不在这里重复出现
  const userSonglists = useMemo(
    () => allLists.filter((item): item is LX.List.UserListInfo => item.id !== LIST_IDS.DEFAULT && item.id !== LIST_IDS.LOVE),
    [allLists],
  )
  // 卡片带歌曲数：自动命名的歌单名几乎一样，没数量分不出哪张是哪张（09-19 实测：加完歌不知道加到哪张了）；
  // 歌单内容/列表结构变化时实时重算，从播放列表加完歌回本页，数量立刻更新
  const [songCounts, setSongCounts] = useState<Record<string, number>>({})
  // 卡片封面：优先取收藏时保存的歌单封面 → 歌单内第一首带封面的歌曲 → 异步向平台补拉首曲封面并持久化
  const [cardCovers, setCardCovers] = useState<Record<string, string>>({})
  const [savedCovers, setSavedCovers] = useState<Record<string, string>>({})
  useEffect(() => subscribeTVUserListCovers(setSavedCovers), [])

  useEffect(() => {
    let mounted = true
    const load = async() => {
      const storedCovers = await getTVUserListCovers()
      const targetIds = [LIST_IDS.LOVE, ...userSonglists.map(list => list.id)]
      const missingOnline: Array<{ listId: string, music: LX.Music.MusicInfoOnline }> = []
      const results = await Promise.all(targetIds.map(async(id): Promise<[string, number, string]> => {
        const musics = await getListMusics(id)
        // 「我的收藏」不读持久化封面，始终跟随当前收藏歌曲（清空后自动回退音符图标）
        const savedForId = id === LIST_IDS.LOVE ? undefined : storedCovers[id]
        const pic = resolvePlaylistCover(
          savedForId,
          musics as unknown as ReadonlyArray<{ meta?: { picUrl?: string | null }, pic?: string | null }>,
        )
        if (!pic && musics.length) {
          const firstOnline = musics.find((m): m is LX.Music.MusicInfoOnline => m.source !== 'local')
          if (firstOnline) missingOnline.push({ listId: id, music: firstOnline })
        }
        return [id, musics.length, pic]
      }))
      if (!mounted) return
      setSongCounts(Object.fromEntries(results.map(([id, count]) => [id, count])))
      setCardCovers(Object.fromEntries(results.map(([id, , pic]) => [id, pic])))
      // 对歌单内歌曲不自带 picUrl 的平台（如部分 KW/KG 收藏歌单），静默补拉首曲真实专辑图并缓存
      for (const entry of missingOnline.slice(0, 6)) {
        void getPicUrl({ musicInfo: entry.music, listId: entry.listId, isRefresh: false, allowToggleSource: false })
          .then(url => {
            if (!mounted || !url) return
            setCardCovers(prev => (prev[entry.listId] ? prev : { ...prev, [entry.listId]: url }))
            if (entry.listId !== LIST_IDS.LOVE) {
              void saveTVUserListCover(entry.listId, url)
            }
          })
          .catch(() => {})
      }
    }
    void load()
    const handleMusicUpdate = (ids: string[]) => {
      if (ids.some(id => id === LIST_IDS.LOVE || userSonglists.some(list => list.id === id))) void load()
    }
    const handleListsChanged = () => { void load() }
    global.app_event.on('myListMusicUpdate', handleMusicUpdate)
    global.state_event.on('mylistUpdated', handleListsChanged)
    return () => {
      mounted = false
      global.app_event.off('myListMusicUpdate', handleMusicUpdate)
      global.state_event.off('mylistUpdated', handleListsChanged)
    }
  }, [userSonglists])

  // ── P6 第二行：历史歌单（从推荐/搜索点进去并播放过的平台歌单，最多 20 条）──
  const [historyItems, setHistoryItems] = useState<TVSonglistHistoryItem[]>([])
  useEffect(() => {
    let alive = true
    void loadTVSonglistHistory().then(list => { if (alive) setHistoryItems(list) }).catch(() => { })
    const onUpdated = (list: unknown[]) => {
      if (!alive || !Array.isArray(list)) return
      setHistoryItems(list as TVSonglistHistoryItem[])
    }
    global.app_event.on('tvSonglistHistoryUpdated', onUpdated)
    return () => {
      alive = false
      global.app_event.off('tvSonglistHistoryUpdated', onUpdated)
    }
  }, [])

  // 手机端操作歌单的结果（由设置页广播），直接显示在本页
  const [importResult, setImportResult] = useState<SonglistResult | null>(() => lastSonglistResultCache)
  const firstCardFocus = useTVFocusRef()
  const cardRefs = useRef<FocusRefMap>({})
  const listRefresh = useTVFocusRefresh()
  // 顶部导航接线契约：首排卡片按上直达导航栏（不接的话靠几何回退兜底，布局一变就脆）
  const activeTabFocus = useRef<FocusNode>(null)
  const getActiveTabHandle = () => {
    const node = embedded ? topTabRef?.current : activeTabFocus.current
    return node ? findNodeHandle(node) : null
  }

  // ── 「聚焦即滚动」 ──────────────────────────────────────────────
  // 本页 ScrollView 原先没有任何滚动管理：卡片换行到第二排及以后时，整排在屏幕外，
  // 但焦点引擎用 measureInWindow 仍量得到（rect 只是 y 越界）→ 焦点能移过去、用户却看不见。
  // Home.tsx 已有同款做法；这里按「聚焦到哪张卡，就把那张卡所在的【整排】露出来」实现，
  // 比 Home 多一步：Home 每屏只有一排（shelf），本页是 flexWrap 多排网格，只滚到面板顶不够
  // （实测 960x540dp 6 张卡时仍有 5 张在屏外）。
  const contentScrollRef = useRef<ComponentRef<typeof ScrollView>>(null)
  const scrollYRef = useRef(0) // 当前滚动位移（onScroll，仅写 ref → 不触发重渲染）
  const viewportHRef = useRef(0) // ScrollView 可视高度（onLayout）
  // P6：两行各一个面板，各自记录「面板顶在滚动内容坐标系里的 y」
  const panelTopsRef = useRef<{ mine: number, history: number }>({ mine: 0, history: 0 })
  const cardBoxes = useRef<Record<string, { y: number, height: number, panel: 'mine' | 'history' }>>({})
  // 未测量前用 null 表示「列数未知」：此时不猜测列数（猜 4 列会让上下键按错的列映射斜跳），
  // 跨行交给引擎几何兜底，测量回来后立刻切换成真实列数。
  const [gridCols, setGridCols] = useState<number | null>(null)
  const [gridCardWidth, setGridCardWidth] = useState(tvSize(226))

  const recordCardBox = (key: string, panel: 'mine' | 'history', y: number, height: number) => {
    const prev = cardBoxes.current[key]
    if (prev && prev.y === y && prev.height === height && prev.panel === panel) return
    cardBoxes.current[key] = { y, height, panel }
  }

  // 两行各自的键序列（卡内导航与「首卡焦点」都按行独立算）
  const mineKeys = useMemo(
    () => ['mylist_love', ...userSonglists.map(item => `mylist_${item.id}`)],
    [userSonglists],
  )
  const historyKeys = useMemo(
    () => historyItems.map(item => `hist_${songlistHistoryKey(item)}`),
    [historyItems],
  )
  const getCardHandle = (key?: string | null) => (key && cardRefs.current[key] ? findNodeHandle(cardRefs.current[key]) : null)

  // 首排卡片获焦时回滚 y=0 完整露出页头；其余排仅在未完整入屏时滚最小距离
  const revealCardRow = useCallback((key: string) => {
    const scroller = contentScrollRef.current
    if (!scroller) return
    const box = cardBoxes.current[key]
    const viewport = viewportHRef.current
    if (!box || viewport <= 0) return
    const margin = tvSize(12)
    // 卡片是 grid 的直接子节点，onLayout.y 相对 grid；grid 又在面板内、距面板顶一个 PANEL_PADDING
    const rowTop = panelTopsRef.current[box.panel] + PANEL_PADDING + box.y
    const rowBottom = rowTop + box.height
    const y = scrollYRef.current
    if (rowBottom > y + viewport - margin) {
      scroller.scrollTo({ y: rowBottom - viewport + margin, animated: true })
    } else if (rowTop < y + margin) {
      scroller.scrollTo({ y: Math.max(0, rowTop - margin), animated: true })
    }
  }, [])

  // 网格列数按容器实宽算一次，两行共用（面板同宽同内边距）
  const handleGridLayout = useCallback((width: number) => {
    const usableW = Math.max(0, width - 2)
    const minCardW = tvSize(188)
    const nextCols = Math.max(2, Math.floor((usableW + CARD_GAP) / (minCardW + CARD_GAP)))
    const nextWidth = Math.max(120, Math.floor((usableW - CARD_GAP * (nextCols - 1)) / nextCols))
    setGridCols(prev => (prev === nextCols ? prev : nextCols))
    setGridCardWidth(prev => (Math.abs(prev - nextWidth) <= 1 ? prev : nextWidth))
  }, [])

  /**
   * 行内卡片的四向导航（P6 抽到 songlistGridFocus.ts）。
   *
   * 跨行接线：
   * - 第一行按下 → 第二行同列卡（第二行没有卡就自指，不传错值）
   * - 第二行按上 → 第一行同列卡
   * - 第一行按上 → 顶栏 Tab；行首按左 / 行尾按右由引擎兜底（不传 edge 时自指）
   */
  const rowFocusProps = (keys: string[], indexInRow: number, row: 'mine' | 'history') => {
    // 列数未测量（null）：不猜列数，等价于「单行」，上下全部走 crossRow*/edgeUp 兜底。
    // 猜一个数会让上下键按错误的列映射斜跳；不猜最多是暂时要按两下。
    const cols = gridCols ?? Math.max(1, keys.length)
    const neighbors = resolveGridNeighbors({ index: indexInRow, total: keys.length, cols })
    const key = keys[indexInRow]
    const otherKeys = row === 'mine' ? historyKeys : mineKeys
    const otherHandle = otherKeys.length
      ? getCardHandle(otherKeys[Math.min(indexInRow, otherKeys.length - 1)])
      : null
    return buildGridFocusProps({
      neighbors,
      getLocalHandle: (i) => getCardHandle(keys[i]),
      selfHandle: getCardHandle(key),
      crossRowDown: row === 'mine' && otherKeys.length ? otherHandle : null,
      crossRowUp: row === 'history' ? otherHandle : null,
      // 首行按上 → 顶栏当前 Tab。旧实现有这条，拆两行时被漏掉，导致首排按上撞硬边界原地不动。
      edgeUp: getActiveTabHandle(),
      edgeLeft: null,
      edgeRight: null,
    })
  }

  useEffect(() => {
    const handleImportResult = (result: SonglistResult) => {
      lastSonglistResultCache = result
      setImportResult(result)
    }
    global.app_event.on('songlistImportResult', handleImportResult)
    return () => { global.app_event.off('songlistImportResult', handleImportResult) }
  }, [])

  // 页面挂载后补一次延迟刷新：首次渲染时卡片 ref 为空 → 顶部 Tab 的 nextFocusDown 拿不到句柄，
  // 引擎找不到「下」的目标，焦点会「悬空」。
  const mountRefreshRef = useRef(false)
  useEffect(() => {
    if (mountRefreshRef.current) return
    mountRefreshRef.current = true
    const timer = setTimeout(() => { listRefresh() }, 350)
    return () => { clearTimeout(timer) }
  }, [listRefresh])

  useTVNavigationBack(embedded ? undefined : componentId)
  useTVRemoteActions({
    playPause: () => { if (musicInfo.id) pushTVPlayerScreen(componentId) },
  }, componentId, { enabled: !embedded })

  const primaryFocusCbRef = useRef(onPrimaryFocusNodeChange)
  primaryFocusCbRef.current = onPrimaryFocusNodeChange
  useEffect(() => {
    return () => { primaryFocusCbRef.current?.(null) }
  }, [])
  useEffect(() => {
    if (!onRegisterScrollTop) return
    onRegisterScrollTop(() => {
      scrollYRef.current = 0
      contentScrollRef.current?.scrollTo({ y: 0, animated: true })
    })
    return () => { onRegisterScrollTop(null) }
  }, [onRegisterScrollTop])

  // 性能关键：ref 回调必须保持稳定引用，并且只在「节点真的换了」时才触发刷新。
  // 若每次渲染都新建箭头函数，React 会在每次提交时先以 null、再以节点调用它，
  // cardRefs 里的引用随之看似变化 → listRefresh() → setState → 再渲染，
  // 于是形成每帧一次的重渲染死循环，遥控器移动焦点会明显卡顿。
  const cardRefCallbacks = useRef<Record<string, (node: FocusNode) => void>>({})
  const notifiedCardNodes = useRef<Record<string, FocusNode>>({})

  const getCardRefCallback = (key: string, syncFirst = false) => {
    const cacheKey = `${key}_${syncFirst ? 1 : 0}`
    let callback = cardRefCallbacks.current[cacheKey]
    if (!callback) {
      callback = (node: FocusNode) => {
        cardRefs.current[key] = node
        if (!node) return
        const needSyncFirst = syncFirst && firstCardFocus.ref.current !== node
        if (needSyncFirst) {
          firstCardFocus.ref.current = node as any
          primaryFocusCbRef.current?.(node)
        }
        const freshNode = notifiedCardNodes.current[key] !== node
        if (freshNode) notifiedCardNodes.current[key] = node
        if (freshNode || needSyncFirst) listRefresh()
      }
      cardRefCallbacks.current[cacheKey] = callback
    }
    return callback
  }

  const openMySonglist = (list: LX.List.UserListInfo) => {
    pushTVDetailScreen(componentId, { type: 'userlist', id: list.id, title: list.name, subtitle: list.source ? getSourceName(list.source) : undefined, source: list.source, userlist: list })
  }

  // 长按链路埋点：手机页运行日志可查，长按失灵时日志缺哪一环问题就在哪一环
  // （v1.9.25 老板拍板：歌单增删全部集中在手机页——电视端长按只保留「改名」，
  //  屏上键盘可输入，输不了中文时引导去手机页）
  const handleManageSonglistLogged = (list: LX.List.UserListInfo) => {
    debugLog(`长按改名: ${list.name}`)
    pushTVRenameScreen(componentId, { id: list.id, name: list.name })
  }

  // 历史歌单：点开＝回到那个平台歌单（重新拉取，不缓存歌曲）
  const openHistorySonglist = (item: TVSonglistHistoryItem) => {
    pushTVDetailScreen(componentId, {
      type: 'songlist',
      id: item.id,
      source: item.source as LX.OnlineSource,
      title: item.name,
      subtitle: item.author,
      songlist: {
        id: item.id,
        source: item.source as LX.OnlineSource,
        name: item.name,
        author: item.author ?? '',
        img: item.cover ?? undefined,
        play_count: item.playCount,
      },
    })
  }

  /**
   * 长按历史卡 → 从历史移除（只动历史列表，不动平台歌单）。
   *
   * 删除后必须**显式回焦**：卡片卸载会 unregisterTVFocusTarget，把引擎的 activeTargetId 清空；
   * 下一次按键只能 measured.find(preferred) ?? measured[0] —— 落到作用域内最先注册的目标（顶栏），
   * 用户观感是「删完一张，光标跳回页面顶部」。
   * 目标选择：优先删掉位置上的下一张（保持浏览连续性），没有了回退到「我的收藏」常驻卡。
   */
  const handleHistoryLongPress = useCallback((item: TVSonglistHistoryItem) => {
    debugLog(`长按移除历史歌单: ${item.name}`)
    showTVDialog({
      title: tvText.historyRemove,
      message: `「${item.name}」\n${tvText.historyRemoveConfirm}`,
      buttons: [
        { label: tvText.cancelAction, tone: 'dark' },
        {
          label: tvText.historyRemove,
          tone: 'danger',
          autoFocus: true,
          onPress: () => {
            const removedKey = `hist_${songlistHistoryKey(item)}`
            const removedIndex = historyKeys.indexOf(removedKey)
            void removeTVSonglistHistory({ id: item.id, source: item.source })
              .then(next => {
                const nextKeys = next.map(it => `hist_${songlistHistoryKey(it)}`)
                const targetKey = nextKeys.length
                  ? nextKeys[Math.min(removedIndex < 0 ? 0 : removedIndex, nextKeys.length - 1)]
                  : 'mylist_love'
                requestAnimationFrame(() => {
                  const target = cardRefs.current[targetKey] ?? cardRefs.current['mylist_love']
                  if (target) void focusTVTargetByRef(target)
                })
              })
              .catch(() => { })
          },
        },
      ],
    })
  }, [historyKeys])

  const hasLists = userSonglists.length > 0
  const hasHistory = historyItems.length > 0

  const contentBody = (
    <ScrollView
      ref={contentScrollRef}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.content}
      scrollEventThrottle={16}
      onScroll={(e) => { scrollYRef.current = e.nativeEvent.contentOffset.y }}
      onLayout={(e) => { viewportHRef.current = e.nativeEvent.layout.height }}
    >
      <View style={styles.header}>
        <TVText variant="pageTitle">{tvText.mySonglists}</TVText>
        <TVText variant="body" color={palette.subtext} style={styles.subtitle}>
          {`${userSonglists.length + 1} ${tvText.songlist}${hasHistory ? ` · ${historyItems.length} ${tvText.songlistSectionHistory}` : ''}`}
        </TVText>
        <TVText variant="caption" color={palette.dimText} style={styles.hint}>{tvText.myListHint}</TVText>
        <TVText variant="caption" color={palette.dimText} style={styles.hint}>歌单的新建 / 导入 / 删除 / 改名请在手机页操作：设置 → 手机扫码导入</TVText>
      </View>

      {/* ── 第一行：收藏与导入 ────────────────────────────────── */}
      <TVText variant="sectionTitle" style={styles.rowTitle}>{tvText.songlistSectionMine}</TVText>
      <TVText variant="caption" color={palette.dimText} style={styles.rowHint}>{tvText.songlistSectionMineHint}</TVText>
      {/* TVGlassPanel 只透传 style/accent、不接受 onLayout，量不到面板在【滚动内容坐标系】里的 y；
          这里外套一层透明 View 专门取这个 y，作为 revealCardRow 的坐标基准 */}
      <View onLayout={(e) => { panelTopsRef.current.mine = e.nativeEvent.layout.y }}>
        <TVGlassPanel style={styles.panel}>
          <View
            style={styles.grid}
            onLayout={(e) => { handleGridLayout(e.nativeEvent.layout.width) }}
          >
            {/* 「我的收藏」常驻卡（v1.9.25 起是本页第一张卡，接管首卡焦点同步）：
                歌单的新建/导入/删除/改名全部集中在手机页（老板拍板），本页不再放导入入口卡 */}
            <TVPosterCard
              key="mylist_love"
              ref={getCardRefCallback('mylist_love', true) as any}
              title="我的收藏"
              subtitle={`收藏 · ${songCounts[LIST_IDS.LOVE] ?? '…'} 首`}
              size="medium"
              cardWidth={gridCardWidth}
              tint={tvColors.warn}
              coverFallback="music"
              image={cardCovers[LIST_IDS.LOVE] || undefined}
              onPress={() => {
                pushTVDetailScreen(componentId, { type: 'userlist', id: LIST_IDS.LOVE, title: '我的收藏', subtitle: '收藏', userlist: { id: LIST_IDS.LOVE, name: '我的收藏', locationUpdateTime: null } as unknown as LX.List.UserListInfo })
              }}
              onFocus={() => { revealCardRow('mylist_love') }}
              onLayout={(e) => { recordCardBox('mylist_love', 'mine', e.nativeEvent.layout.y, e.nativeEvent.layout.height) }}
              {...rowFocusProps(mineKeys, 0, 'mine')}
            />
            {userSonglists.map((item, index) => {
              const key = `mylist_${item.id}`
              return (
                <TVPosterCard
                  key={key}
                  ref={getCardRefCallback(key) as any}
                  title={item.name}
                  subtitle={`${item.source ? getSourceName(item.source) : tvText.songlist} · ${songCounts[item.id] ?? '…'} 首`}
                  meta={tvText.longPressManage}
                  size="medium"
                  cardWidth={gridCardWidth}
                  tint={index % 2 ? tvColors.primary : tvColors.purple}
                  coverFallback="music"
                  image={(savedCovers[item.id] || cardCovers[item.id]) || undefined}
                  onPress={() => { openMySonglist(item) }}
                  onLongPress={() => { handleManageSonglistLogged(item) }}
                  onFocus={() => { revealCardRow(key) }}
                  onLayout={(e) => { recordCardBox(key, 'mine', e.nativeEvent.layout.y, e.nativeEvent.layout.height) }}
                  {...rowFocusProps(mineKeys, index + 1, 'mine')}
                />
              )
            })}
          </View>
          {importResult
            ? <TVText variant="caption" color={importResult.ok ? palette.accentText : palette.warnText} style={styles.resultLine}>{`${tvText.lastImportResult}${importResult.message}`}</TVText>
            : null}
        </TVGlassPanel>
      </View>

      {/* ── 第二行：历史歌单（P6）─────────────────────────────── */}
      <View style={styles.rowGap} />
      <TVText variant="sectionTitle" style={styles.rowTitle}>{tvText.songlistSectionHistory}</TVText>
      <TVText variant="caption" color={palette.dimText} style={styles.rowHint}>{tvText.songlistSectionHistoryHint}</TVText>
      <View onLayout={(e) => { panelTopsRef.current.history = e.nativeEvent.layout.y }}>
        <TVGlassPanel style={styles.panel}>
          {hasHistory ? (
            <View
              style={styles.grid}
              onLayout={(e) => { handleGridLayout(e.nativeEvent.layout.width) }}
            >
              {historyItems.map((item, index) => {
                const key = `hist_${songlistHistoryKey(item)}`
                return (
                  <TVPosterCard
                    key={key}
                    ref={getCardRefCallback(key) as any}
                    title={item.name}
                    subtitle={item.author ? `${item.author} · ${getSourceName(item.source)}` : getSourceName(item.source)}
                    meta={tvText.historyRemove}
                    size="medium"
                    cardWidth={gridCardWidth}
                    tint={index % 2 ? tvColors.purple : tvColors.green}
                    coverFallback="music"
                    image={item.cover || undefined}
                    onPress={() => { openHistorySonglist(item) }}
                    onLongPress={() => { handleHistoryLongPress(item) }}
                    onFocus={() => { revealCardRow(key) }}
                    onLayout={(e) => { recordCardBox(key, 'history', e.nativeEvent.layout.y, e.nativeEvent.layout.height) }}
                    {...rowFocusProps(historyKeys, index, 'history')}
                  />
                )
              })}
            </View>
          ) : (
            <View style={styles.emptyBox}>
              <TVText variant="body" color={palette.subtext}>{tvText.emptySonglistHistory}</TVText>
              <TVText variant="caption" color={palette.dimText} style={styles.emptyHint}>{tvText.emptySonglistHistoryHint}</TVText>
            </View>
          )}
        </TVGlassPanel>
      </View>
      <View style={styles.bottomSpace} />
    </ScrollView>
  )

  if (embedded) return contentBody

  return (
    <TVAppleScaffold image={musicInfo.pic}>
      <TVTopTabs items={createTVTabs(componentId, 'mylist')} activeId="mylist" backComponentId={componentId} hasTVPreferredFocus nextFocusDown={firstCardFocus.getNodeHandle() ?? undefined} activeTabRef={activeTabFocus} onActiveTabReady={listRefresh} />
      {contentBody}
    </TVAppleScaffold>
  )
}

const styles: Record<string, ViewStyle | TextStyle | any> = {
  content: { paddingBottom: tvSize(40) },
  header: { marginBottom: tvSize(20) },
  subtitle: { marginTop: tvSize(8) },
  hint: { marginTop: tvSize(10) },
  panel: { padding: PANEL_PADDING },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: CARD_GAP },
  rowTitle: { marginTop: tvSize(6) },
  rowHint: { marginTop: tvSize(6), marginBottom: tvSize(12) },
  rowGap: { height: tvSize(26) },
  emptyBox: { gap: tvSize(10), paddingVertical: tvSize(10) },
  emptyHint: { lineHeight: tvSize(22) },
  resultLine: { marginTop: tvSize(16), lineHeight: tvSize(22) },
  bottomSpace: { height: tvSize(60) },
}

export default memo(TVMyList)
