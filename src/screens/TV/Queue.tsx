import { memo, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import { FlatList, View, findNodeHandle, type TextStyle, type ViewStyle } from 'react-native'
import TVAppleScaffold from '@/components/TV/TVAppleScaffold'
import TVSubPageHeader from '@/components/TV/TVSubPageHeader'
import TVText from '@/components/TV/TVText'
import TVButton from '@/components/TV/TVButton'
import TVMusicRow from '@/components/TV/TVMusicRow'
import TVGlassPanel from '@/components/TV/TVGlassPanel'
import type Focusable from '@/components/TV/Focusable'
import TVDialog from '@/components/TV/TVDialog'
import { tvSize } from '@/theme/tv'
import { useTVTheme } from '@/theme/tvTheme'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { useMyList } from '@/store/list/hook'
import listState from '@/store/list/state'
import { useSettingValue } from '@/store/setting/hook'
import { playList } from '@/core/player/player'
import { addListMusics } from '@/core/list'
import { LIST_IDS, MUSIC_TOGGLE_MODE_LIST } from '@/config/constant'
import { pushTVPlayerScreen } from '@/navigation/navigation'
import { updateSetting } from '@/core/common'
import { useTVNavigationBack } from '@/utils/hooks/useTVNavigationBack'
import { useTVRemoteActions } from '@/utils/hooks/useTVRemoteActions'
import { useTVFocusRef } from '@/components/TV/useTVFocusRef'
import { useTVFocusHandleRefresh } from '@/components/TV/useTVFocusHandleRefresh'
import { dot, tvText } from './labels'
import { getMusicSubtitle, getSourceName } from './utils'
import { useTVFetchedMusicList } from './useTVFetchedMusicList'
import { useTVQueueDialogActions } from './useTVQueueDialogActions'

type FocusNode = ComponentRef<typeof Focusable> | null
type FocusRefMap = Record<string, FocusNode>
const ITEM_SIZE = tvSize(78)

const PLAY_MODE_LABELS: Record<string, string> = {
  listLoop: '列表循环',
  random: '随机播放',
  list: '顺序播放',
  singleLoop: '单曲循环',
  none: '播完停止',
}

function TVQueue({ componentId }: { componentId: string }) {
  const currentMusicInfo = usePlayerMusicInfo()
  const fetchedMusicList = useTVFetchedMusicList()
  const playMode = useSettingValue('player.togglePlayMethod')
  const showTouchBack = !!useSettingValue('tv.showTouchBackButton')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const playModeFocus = useTVFocusRef()
  const clearFocus = useTVFocusRef()
  const addAllFocus = useTVFocusRef()
  const loveAllFocus = useTVFocusRef()
  const firstQueueFocus = useTVFocusRef()
  const headerBackRef = useRef<FocusNode>(null)
  // 性能修复：原来用 useTVFocusRefresh，每次 ref 挂载都 setState 导致全页重渲染，
  // 与 removeClippedSubviews 形成正反馈循环（滚动→挂载新行→重渲染→再挂载）。
  // 改为 handleRefresh：tick 只喂给 FlatList 的 extraData。
  const { refresh: tabRefresh, tick: focusTick } = useTVFocusHandleRefresh()
  const getHeaderBackHandle = () => (showTouchBack && headerBackRef.current ? findNodeHandle(headerBackRef.current) : null)
  const listRef = useRef<FlatList<LX.Music.MusicInfo>>(null)
  const queueRefs = useRef<FocusRefMap>({})
  const notifiedQueueNodes = useRef<FocusRefMap>({})
  const {
    localDialog,
    handleDismissDialog,
    openSonglistPicker,
    openTrackActionMenu,
    openClearQueueConfirm,
  } = useTVQueueDialogActions(componentId)

  // 页面挂载后补一次延迟刷新，确保所有按钮/行的 nextFocus 句柄就位（
  // 首次渲染时 ref 为空 → getNodeHandle 返回 null → nextFocusUp 为 undefined → 引擎找不到目标）
  const mountRefreshRef = useRef(false)
  useEffect(() => {
    if (mountRefreshRef.current) return
    mountRefreshRef.current = true
    const timer = setTimeout(() => { tabRefresh() }, 350)
    return () => { clearTimeout(timer) }
  }, [tabRefresh])

  useTVNavigationBack(componentId)

  // 进入页面时自动滚动到当前播放歌曲（仅首次定位）：
  // deps 不能带整个 fetchedMusicList——本页删歌、外部改 TEMP 都会重跑，
  // 把视图从用户所在位置猛地拽回播放歌曲处并重置选中态
  const locatedRef = useRef(false)
  useEffect(() => {
    if (locatedRef.current) return
    if (!fetchedMusicList.length || !currentMusicInfo.id) return
    const playingIndex = fetchedMusicList.findIndex(m => m.id === currentMusicInfo.id)
    if (playingIndex >= 0) {
      locatedRef.current = true
      setSelectedIndex(playingIndex)
      requestAnimationFrame(() => {
        listRef.current?.scrollToOffset({ offset: Math.max(0, playingIndex * ITEM_SIZE - ITEM_SIZE * 2), animated: false })
      })
    }
  }, [currentMusicInfo.id, fetchedMusicList])

  useEffect(() => {
    if (!fetchedMusicList.length) {
      setSelectedIndex(0)
      return
    }
    if (selectedIndex >= fetchedMusicList.length) setSelectedIndex(fetchedMusicList.length - 1)
  }, [selectedIndex, fetchedMusicList.length])

  const selectedMusicInfo = fetchedMusicList[selectedIndex] ?? null
  const getQueueItemKey = (item: LX.Music.MusicInfo, index: number) => `${item.id}_${index}`
  const getQueueHandle = (key?: string | null) => key && queueRefs.current[key] ? findNodeHandle(queueRefs.current[key]) : null
  const bindQueueRef = (key: string, syncFirst = false) => (node: FocusNode) => {
    queueRefs.current[key] = node
    if (!node) return
    const needSyncFirst = syncFirst && firstQueueFocus.ref.current !== node
    if (needSyncFirst) firstQueueFocus.ref.current = node as any
    const freshNode = notifiedQueueNodes.current[key] !== node
    if (freshNode) notifiedQueueNodes.current[key] = node
    // 性能修复：这里原本调 tabRefresh() 会触发整页 setState。
    // 句柄已存入 useRef，下一次 getQueueHandle 直接读到，无需重渲染。
    // 仅在「首行句柄首次就位」这种会影响顶部按钮 nextFocusDown 的场景才刷新一次。
    if (needSyncFirst) tabRefresh()
  }

  // 焦点滚动节流：连续按方向键时 150ms 内只执行最后一次滚动。
  // 原实现每次 onFocus 都调用 scrollToOffset({animated:true})，长列表连续移动会
  // 动画互相打断并抢占 UI 线程，是队列页「卡」的主要来源之一。
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingIndexRef = useRef<number>(0)

  const handleQueueFocus = (index: number) => {
    setSelectedIndex(index)
    pendingIndexRef.current = index
    if (scrollTimerRef.current) return
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null
      const target = pendingIndexRef.current
      listRef.current?.scrollToOffset({
        offset: target === 0 ? 0 : Math.max(0, target * ITEM_SIZE - ITEM_SIZE),
        animated: false,
      })
    }, 150)
  }

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
    }
  }, [])

  const handlePlayNow = async(index: number) => {
    const item = fetchedMusicList[index]
    if (!item) return
    await playList(LIST_IDS.TEMP, index)
    pushTVPlayerScreen(componentId)
  }

  const handleRemoveMusic = (item: LX.Music.MusicInfo, _index: number) => {
    openTrackActionMenu(item, '播放列表')
  }

  const handleClear = () => {
    openClearQueueConfirm(fetchedMusicList.length)
  }

  // 一键把整个播放列表收进「我的收藏」（批量收藏）
  const handleLoveAll = useCallback(async() => {
    if (!fetchedMusicList.length) return
    await addListMusics(LIST_IDS.LOVE, fetchedMusicList, 'top')
  }, [fetchedMusicList])

  const handleCyclePlayMode = () => {
    const currentIndex = MUSIC_TOGGLE_MODE_LIST.indexOf(playMode)
    const nextIndex = (currentIndex + 1) % MUSIC_TOGGLE_MODE_LIST.length
    updateSetting({ 'player.togglePlayMethod': MUSIC_TOGGLE_MODE_LIST[nextIndex] })
  }

  const playModeLabel = PLAY_MODE_LABELS[playMode] ?? '列表循环'

  // 队列的出处：从「我的歌单」播进来的话，tempListMeta.id 就是那个歌单的 id。
  // 显示出来用户才能确认「我现在放的到底是不是我那张歌单」。
  const myLists = useMyList()
  const queueSourceName = myLists.find(l => l.id === listState.tempListMeta.id)?.name
  const queueHint = `${queueSourceName ? `${tvText.queueFromSonglist}「${queueSourceName}」 · ` : ''}OK 播放歌曲 · 长按 OK 下一首播放/加入歌单/删除`

  useTVRemoteActions({
    playPause: () => {
      if (currentMusicInfo.id) {
        pushTVPlayerScreen(componentId)
        return
      }
      if (selectedMusicInfo) void handlePlayNow(selectedIndex)
    },
  }, componentId)

  const palette = useTVTheme()
  const playModeHandle = playModeFocus.getNodeHandle() ?? undefined
  const addAllHandle = addAllFocus.getNodeHandle() ?? undefined
  const loveAllHandle = loveAllFocus.getNodeHandle() ?? undefined
  const clearHandle = clearFocus.getNodeHandle() ?? undefined
  const hasQueueItems = fetchedMusicList.length > 0
  const firstQueueHandle = hasQueueItems ? (firstQueueFocus.getNodeHandle() ?? undefined) : undefined

  const headerBackHandle = getHeaderBackHandle() ?? undefined

  // 性能修复（v1.9.33）：顶部按钮的 nextFocus 句柄用 ref 保存后供 renderItem 读取。
  // 之前把 playModeHandle / headerBackHandle 放进 useCallback 依赖数组，
  // 而 findNodeHandle 的返回值会随每次渲染变化 → useCallback 频繁重建 →
  // renderItem 变成新函数 → TVMusicRow 的 memo 全部失效，
  // 表现为「从首页进播放列表一直卡」。
  const topHandlesRef = useRef<{ playMode?: number, headerBack?: number }>({})
  topHandlesRef.current = { playMode: playModeHandle, headerBack: headerBackHandle }

  // renderItem 抽成 useCallback，避免每次父组件重渲染都生成新的
  // onFocus/onPress/onLongPress 闭包——那会让 TVMusicRow 的 memo 逐行失效。
  // 选中态不再进入行 props（active 只跟随「是否正在播放」），进一步减少失效面。
  const renderQueueItem = useCallback(({ item, index }: { item: LX.Music.MusicInfo, index: number }) => {
    const itemKey = getQueueItemKey(item, index)
    const prevKey = fetchedMusicList[index - 1] ? getQueueItemKey(fetchedMusicList[index - 1], index - 1) : null
    const nextKey = fetchedMusicList[index + 1] ? getQueueItemKey(fetchedMusicList[index + 1], index + 1) : null
    const selfHandle = getQueueHandle(itemKey) ?? undefined
    const isLast = index === fetchedMusicList.length - 1
    const isCurrentPlaying = currentMusicInfo.id === item.id
    const topHandles = topHandlesRef.current
    return (
      <TVMusicRow
        ref={bindQueueRef(itemKey, index === 0) as any}
        index={index}
        title={item.name ?? tvText.unknownSong}
        subtitle={getMusicSubtitle(item)}
        meta={item.interval ?? getSourceName(item.source)}
        badge={isCurrentPlaying ? '▶ 正在播放' : undefined}
        lazyMusicInfo={item as unknown as LX.Music.MusicInfoOnline}
        active={isCurrentPlaying}
        onFocus={() => { handleQueueFocus(index) }}
        onPress={() => { void handlePlayNow(index) }}
        onLongPress={() => { handleRemoveMusic(item, index) }}
        nextFocusUp={index === 0 ? (topHandles.playMode ?? topHandles.headerBack ?? selfHandle) : (getQueueHandle(prevKey) ?? undefined)}
        nextFocusLeft={selfHandle}
        nextFocusRight={selfHandle}
        nextFocusDown={isLast ? selfHandle : (getQueueHandle(nextKey) ?? undefined)}
      />
    )
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchedMusicList, currentMusicInfo.id])

  return (
    <TVAppleScaffold image={currentMusicInfo.pic}>
      <TVSubPageHeader
        componentId={componentId}
        breadcrumb={`${tvText.mySonglists}${dot}播放列表`}
        backButtonRef={headerBackRef}
        onReady={tabRefresh}
        nextFocusDown={playModeHandle ?? firstQueueHandle}
      />
      <View style={styles.root}>
        <TVGlassPanel style={styles.listPanel}>
          <View style={styles.header}>
            <View>
              <TVText variant="pageTitle" style={styles.title}>播放列表</TVText>
              <TVText variant="body" color={palette.subtext} style={styles.subtitle}>{fetchedMusicList.length} 首 · {playModeLabel}</TVText>
            </View>
            <View style={styles.actions}>
              <TVButton ref={playModeFocus.ref as any} label={`模式: ${playModeLabel}`} tone="dark" onPress={handleCyclePlayMode} hasTVPreferredFocus nextFocusUp={headerBackHandle ?? playModeHandle} nextFocusLeft={playModeHandle} nextFocusRight={addAllHandle ?? playModeHandle} nextFocusDown={hasQueueItems ? firstQueueHandle : playModeHandle} />
              <TVButton ref={addAllFocus.ref as any} label="全部加入歌单" tone={fetchedMusicList.length ? 'ghost' : 'dark'} onPress={() => { void openSonglistPicker(fetchedMusicList, `播放列表全部 ${fetchedMusicList.length} 首`) }} nextFocusUp={headerBackHandle ?? addAllHandle} nextFocusLeft={playModeHandle ?? addAllHandle} nextFocusRight={loveAllHandle ?? addAllHandle} nextFocusDown={hasQueueItems ? firstQueueHandle : addAllHandle} />
              <TVButton ref={loveAllFocus.ref as any} label={`全部收藏(${fetchedMusicList.length})`} tone={fetchedMusicList.length ? 'ghost' : 'dark'} onPress={handleLoveAll} nextFocusUp={headerBackHandle ?? loveAllHandle} nextFocusLeft={addAllHandle ?? loveAllHandle} nextFocusRight={clearHandle ?? loveAllHandle} nextFocusDown={hasQueueItems ? firstQueueHandle : loveAllHandle} />
              <TVButton ref={clearFocus.ref as any} label={tvText.clearList} tone={fetchedMusicList.length ? 'ghost' : 'dark'} onPress={handleClear} nextFocusUp={headerBackHandle ?? clearHandle} nextFocusLeft={loveAllHandle ?? clearHandle} nextFocusRight={clearHandle} nextFocusDown={hasQueueItems ? firstQueueHandle : clearHandle} />
            </View>
          </View>
          <FlatList
            ref={listRef}
            data={fetchedMusicList}
            showsVerticalScrollIndicator={false}
            keyExtractor={getQueueItemKey}
            getItemLayout={(_, index) => ({ length: ITEM_SIZE, offset: ITEM_SIZE * index, index })}
            removeClippedSubviews
            initialNumToRender={12}
            maxToRenderPerBatch={8}
            windowSize={7}
            updateCellsBatchingPeriod={50}
            extraData={focusTick}
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={<TVText variant="meta">{tvText.emptyQueueHint}</TVText>}
            ListHeaderComponent={fetchedMusicList.length ? (
              <TVText variant="caption" color={palette.dimText} style={styles.hint}>{queueHint}</TVText>
            ) : null}
            renderItem={renderQueueItem}
          />
        </TVGlassPanel>
      </View>
      <TVDialog
        visible={!!localDialog}
        resetKey={localDialog}
        title={localDialog?.title ?? ''}
        message={localDialog?.message}
        buttons={localDialog?.buttons ?? []}
        onDismiss={() => { handleDismissDialog(localDialog) }}
      />
    </TVAppleScaffold>
  )
}

const styles: Record<string, ViewStyle | TextStyle | any> = {
  root: { flex: 1 },
  listPanel: { flex: 1, paddingHorizontal: 34, paddingVertical: 30 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 24 },
  title: { fontSize: 48, lineHeight: 56 },
  subtitle: { marginTop: 8 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  hint: { marginBottom: 12, textAlign: 'center' },
  listContent: { paddingBottom: 28 },
}

export default memo(TVQueue)
