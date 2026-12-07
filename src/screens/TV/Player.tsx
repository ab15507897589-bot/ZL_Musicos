import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, ImageBackground, Pressable, ScrollView, useWindowDimensions, View, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native'
import Image, { defaultHeaders } from '@/components/common/Image'
import TVAppleScaffold from '@/components/TV/TVAppleScaffold'
import TVText from '@/components/TV/TVText'
import TVRoundControl from '@/components/TV/TVRoundControl'
import Focusable from '@/components/TV/Focusable'
import TVNowPlayingDock from '@/components/TV/TVNowPlayingDock'
import TVFadeOverlay from '@/components/TV/TVFadeOverlay'
import TVTouchBackButton from '@/components/TV/TVTouchBackButton'
import TVAuroraBackdrop from '@/components/TV/TVAuroraBackdrop'
import TVKaraokeLyricLine from '@/components/TV/TVKaraokeLyricLine'
import TVPlayerQueueDrawer from '@/components/TV/TVPlayerQueueDrawer'
import TVTopInfoSheet from '@/components/TV/TVTopInfoSheet'
import TVDialog from '@/components/TV/TVDialog'
import { focusTVTargetByRef } from '@/components/TV/tvFocusManager'
import { useNavigationComponentDidDisappear } from '@/navigation/hooks'
import { getTVLayoutMetrics, tvColors, tvFont, tvSize } from '@/theme/tv'
import { useTVTheme } from '@/theme/tvTheme'
import { pop } from '@/navigation'
import { pushTVDetailScreen, pushTVSingerScreen } from '@/navigation/navigation'
import { useIsPlay, usePlayMusicInfo, usePlayerMusicInfo, useProgress } from '@/store/player/hook'
import { useMyList } from '@/store/list/hook'
import listState from '@/store/list/state'
import { useUserApiList } from '@/store/userApi/hook'
import { playList, playNext, playPrev, togglePlay } from '@/core/player/player'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useTVFocusRef } from '@/components/TV/useTVFocusRef'
import { useTVNavigationBack } from '@/utils/hooks/useTVNavigationBack'
import { getDominantColor } from '@/utils/nativeModules/utils'
import { useLrcPlay, useLrcSet } from '@/plugins/lyric'
import { LIST_IDS, MUSIC_TOGGLE_MODE, MUSIC_TOGGLE_MODE_LIST } from '@/config/constant'
import { addListMusics, getListMusics, removeListMusics } from '@/core/list'
import { showTVDialog } from '@/components/TV/TVDialog'
import { dot, tvText } from './labels'
import { getPlayModeName, normalizeMusicInfo } from './utils'
import { resolvePlayerSourceLabel } from './tvPreferences'
import { getFullscreenLyricMetrics, resolveTVFullscreenLyricSize, stepTVFullscreenLyricSize } from './fullscreenLyricScale'
import { QUALITY_OPTIONS, hasQualityInfo, qualityLabel, resolveNowPlayingQualityLabel } from './playerQuality'
import { isDisplayLyric } from './lyricFilter'
import { buildLyricWindow } from './playerLyrics'
import { buildAuroraPalette } from './playerAurora'
import { parseLxLyric, resolveLineWordTokens } from './playerWordLyrics'
import { buildPlayerLayout } from './playerLayout'
import {
  buildControlNeighbors,
  resolveControlFocusProps,
  resolveVisibleControls,
  type PlayerControlId,
} from './playerControlRing'
import { usePlayerControlDeck } from './usePlayerControlDeck'
import { useTVFetchedMusicList } from './useTVFetchedMusicList'
import { useTVQueueDialogActions } from './useTVQueueDialogActions'

const getPlayModeIconName = (mode?: LX.AppSetting['player.togglePlayMethod']) => {
  switch (mode) {
    case MUSIC_TOGGLE_MODE.random:
      return 'list-random'
    case MUSIC_TOGGLE_MODE.list:
      return 'list-order'
    case MUSIC_TOGGLE_MODE.singleLoop:
      return 'single-loop'
    case MUSIC_TOGGLE_MODE.none:
      return 'single'
    case MUSIC_TOGGLE_MODE.listLoop:
    default:
      return 'list-loop'
  }
}


function TVPlayer({ componentId }: { componentId: string }) {
  const musicInfo = usePlayerMusicInfo()
  const playMusicInfo = usePlayMusicInfo()
  const isPlay = useIsPlay()
  const progress = useProgress()
  const lyricPlay = useLrcPlay()
  const lyricLines = useLrcSet()
  const apiSource = useSettingValue('common.apiSource')
  const playMode = useSettingValue('player.togglePlayMethod')
  const playbackRate = useSettingValue('player.playbackRate') || 1
  const palette = useTVTheme()
  const isLightTheme = palette.isLight
  const showPlayerSource = useSettingValue('tv.showPlayerSource')
  const showTouchBackButton = !!useSettingValue('tv.showTouchBackButton')
  const fullscreenLyricSize = resolveTVFullscreenLyricSize(useSettingValue('tv.fullscreenLyricSize'))
  const fsLyricMetrics = useMemo(
    () => getFullscreenLyricMetrics(fullscreenLyricSize, tvSize),
    [fullscreenLyricSize],
  )
  const handleStepFullscreenLyricSize = useCallback((delta: -1 | 1) => {
    const next = stepTVFullscreenLyricSize(fullscreenLyricSize, delta)
    if (next.changed) {
      updateSetting({ 'tv.fullscreenLyricSize': next.size })
    }
  }, [fullscreenLyricSize])
  const userApiList = useUserApiList()
  const queueList = useTVFetchedMusicList()
  const myLists = useMyList()
  // P6：收藏态与「这首歌此刻的音质」。收藏判据用歌曲 id（收藏列表按「最前」插入会整体位移）
  // null = 还没同步到（首帧）：此时按钮显示「…」且不响应 OK —— 否则会把「已收藏」判成未收藏，
  // 按 OK 实际执行的是「重复添加」而不是用户想要的「取消」。
  const [loved, setLoved] = useState<boolean | null>(null)
  const lovedRef = useRef<boolean | null>(null)
  lovedRef.current = loved
  const musicInfoRef = useRef(musicInfo)
  musicInfoRef.current = musicInfo
  const preferredQuality = useSettingValue('player.playQuality')
  const currentQualityLabel = useMemo(() => {
    const rawMeta = playMusicInfo.musicInfo as LX.Music.MusicInfoOnline | null | undefined
    return resolveNowPlayingQualityLabel({
      preferred: preferredQuality ?? '128k',
      qualitys: rawMeta?.meta?.qualitys,
      // 源申报支持的档位：getPlayQuality 要求源也支持该档，否则会降档。
      // 不传这里会让按钮报出实际拿不到的档位。
      supported: rawMeta?.source ? (global.lx.qualityList?.[rawMeta.source] ?? null) : null,
    })
  }, [playMusicInfo.musicInfo, preferredQuality])
  const queueSourceName = myLists.find(l => l.id === listState.tempListMeta.id)?.name ?? null
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false)
  const {
    localDialog,
    dismissLocalDialog,
    handleDismissDialog,
    openSonglistPicker,
    openTrackActionMenu,
    openClearQueueConfirm,
  } = useTVQueueDialogActions(componentId)
  const prevFocus = useTVFocusRef()
  const playFocus = useTVFocusRef()
  const nextFocus = useTVFocusRef()
  const modeFocus = useTVFocusRef()
  const queueFocus = useTVFocusRef()
  const favoriteFocus = useTVFocusRef()
  const qualityFocus = useTVFocusRef()
  const lyricFocus = useTVFocusRef()
  const progressPercent = Math.max(0, Math.min(progress.progress * 100, 100))
  // 控制舱（v1.9.25 收口重构）：控制栏显隐/焦点计数/按键路由/直控门控/返回键拦截/
  // 切歌锁存/全屏歌词/内容再平衡全部收拢在 usePlayerControlDeck，本组件只做视图组合。
  // 按键语义总表见 usePlayerControlDeck.ts 头部注释
  // P5：顶部信息浮层（控制栏已显示时按 ↑ 弹出）
  const [topSheetOpen, setTopSheetOpen] = useState(false)
  const {
    controlsVisible: showControls,
    hideKey,
    revealControls,
    handleControlFocusChange,
    fullscreenLyrics,
    setFullscreenLyrics,
    fsToolbarVisible,
    fsToolbarFocusIndex,
    openFsToolbar,
    hideFsToolbar,
    resetFsToolbarTimer,
    contentShiftAnim,
    showAsPlaying,
  } = usePlayerControlDeck({
    componentId,
    canPlay: !!musicInfo.id,
    isPlay,
    musicId: musicInfo.id,
    playFocus,
    isFullscreenLyricAtMax: fsLyricMetrics.tierIndex >= fsLyricMetrics.tierCount - 1,
    onTogglePlay: () => { if (musicInfo.id) togglePlay() },
    onPrev: () => { void playPrev() },
    onNext: () => { void playNext() },
    onStepFullscreenLyricSize: handleStepFullscreenLyricSize,
    onOpenTopSheet: () => { if (musicInfo.id) setTopSheetOpen(true) },
  })
  // 专辑主色动态流光背景（借鉴 Coda / Apple Music）：换歌时从封面取主色并派生 4 组流光光球
  const [dominant, setDominant] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setDominant(null)
    if (!musicInfo.pic) return
    void getDominantColor(musicInfo.pic).then(color => {
      if (alive && color) setDominant(color)
    }).catch(() => { })
    return () => { alive = false }
  }, [musicInfo.pic])
  // P7-c：流光背景底色/色相跟主题走，封面主色只作为同色系温度的微调
  const auroraPalette = useMemo(
    () => buildAuroraPalette({
      themeCanvas: palette.playerCanvas,
      themeAccent: palette.accent,
      dominantColor: dominant,
      isLight: isLightTheme,
    }),
    [dominant, isLightTheme, palette],
  )
  // 预解析当前曲目的逐字歌词（WY YRC / KG KRC / KW LRCX）；无逐字数据时按自然节奏平滑合成
  const parsedWordLines = useMemo(
    () => parseLxLyric(musicInfo.lxlrc),
    [musicInfo.lxlrc],
  )
  // 歌词区方向键路由：
  // 控制栏隐藏（听歌模式）——四向自指，引擎让路：左右=直控切歌、上下/菜单=呼出栏+聚焦播放键；
  // 否则歌词区与底部按钮行垂直重叠会被判「同排」，按左右键焦点会被抢进按钮行。
  // 控制栏呼出（操作模式）——左右键改为跳焦到上一首/下一首按钮（切歌需 OK 确认）
  const [selfHandleTick, setSelfHandleTick] = useState(0)
  useEffect(() => { setSelfHandleTick(t => t + 1) }, [showControls, hideKey])
  void selfHandleTick // showControls 翻转/首挂载后各强制重渲染一次，让 nextFocus 拿到真实句柄（首帧 ref 未挂载为 null）
  const lyricSelfHandle = lyricFocus.getNodeHandle() ?? undefined
  // playerState.musicInfo 不带 .source，必须从 playMusicInfo.musicInfo 取真实歌曲来源（KW/KG/TX/WY/MG/local）
  const musicSource = normalizeMusicInfo(playMusicInfo.musicInfo).source ?? null
  const sourceName = useMemo(
    () => resolvePlayerSourceLabel({ apiSource, musicSource, userApis: userApiList }),
    [apiSource, musicSource, userApiList],
  )
  const { width: screenWidth, height: screenHeight } = useWindowDimensions()

  const appleLayout = useMemo(
    () => buildPlayerLayout(screenWidth, screenHeight, getTVLayoutMetrics(screenWidth, screenHeight)),
    [screenHeight, screenWidth],
  )

  useTVNavigationBack(componentId)

  const activeLyricIndex = lyricPlay.line >= 0 && lyricPlay.line < lyricLines.length ? lyricPlay.line : -1
  const fallbackLyric = isDisplayLyric(lyricPlay.text) ? lyricPlay.text.trim() : (musicInfo.id ? tvText.loading : tvText.chooseSongFirst)
  const displayLyrics = useMemo(
    () => buildLyricWindow(lyricLines, activeLyricIndex, fallbackLyric),
    [activeLyricIndex, fallbackLyric, lyricLines],
  )
  const fsDisplayLyrics = useMemo(
    () => (fsLyricMetrics.windowNeighbors === 2
      ? displayLyrics
      : buildLyricWindow(lyricLines, activeLyricIndex, fallbackLyric, fsLyricMetrics.windowNeighbors)),
    [activeLyricIndex, displayLyrics, fallbackLyric, fsLyricMetrics.windowNeighbors, lyricLines],
  )
  const activeDisplayRow = useMemo(
    () => displayLyrics.find(row => row.active) ?? null,
    [displayLyrics],
  )
  const activeWordTokens = useMemo(() => {
    if (!activeDisplayRow || activeDisplayRow.key === 'fallback' || typeof activeDisplayRow.timeMs !== 'number') {
      return []
    }
    return resolveLineWordTokens({
      parsedWordLines,
      lineTimeMs: activeDisplayRow.timeMs,
      nextLineTimeMs: activeDisplayRow.nextTimeMs,
      text: activeDisplayRow.text,
    }).tokens
  }, [activeDisplayRow, parsedWordLines])

  const handleTogglePlay = useCallback(() => {
    if (!musicInfo.id) return
    revealControls()
    togglePlay()
  }, [musicInfo.id, revealControls])

  const togglePlayMode = useCallback(() => {
    revealControls()
    let index = MUSIC_TOGGLE_MODE_LIST.indexOf(playMode)
    if (++index >= MUSIC_TOGGLE_MODE_LIST.length) index = 0
    updateSetting({ 'player.togglePlayMethod': MUSIC_TOGGLE_MODE_LIST[index] })
  }, [playMode, revealControls])

  const handleOpenQueueDrawer = useCallback(() => {
    revealControls()
    setQueueDrawerOpen(true)
  }, [revealControls])

  const handleCloseQueueDrawer = useCallback(() => {
    setQueueDrawerOpen(false)
    requestAnimationFrame(() => {
      if (queueFocus.ref.current) void focusTVTargetByRef(queueFocus.ref.current)
    })
  }, [queueFocus.ref])

  const handlePlayQueueIndex = useCallback((index: number) => {
    if (!queueList[index]) return
    void playList(LIST_IDS.TEMP, index)
  }, [queueList])

  const handleManageQueueItem = useCallback((item: LX.Music.MusicInfo) => {
    openTrackActionMenu(item, '播放页列表', () => { setQueueDrawerOpen(false) })
  }, [openTrackActionMenu])

  /**
   * P5 顶部浮层的两个跳转。
   *
   * - 查看歌手 → pushTVSingerScreen（现有页，按名字实时检索）
   * - 查看专辑 → pushTVDetailScreen 的 album 分支（Detail.tsx 已完整支持专辑布局与 getTVAlbumDetail）
   * 两者都先收起浮层与抽屉，避免 setTVDialogActive 计数残留把目标页按键冻住。
   */
  const handleOpenSinger = useCallback(() => {
    const singerName = musicInfo.singer || (playMusicInfo.musicInfo as any)?.singer
    if (!singerName) return
    setTopSheetOpen(false)
    setQueueDrawerOpen(false)
    pushTVSingerScreen(componentId, {
      name: singerName,
      source: musicSource as any,
      avatar: musicInfo.pic ?? undefined,
      from: '播放页',
    })
  }, [componentId, musicInfo.pic, musicInfo.singer, musicSource, playMusicInfo.musicInfo])

  const handleOpenAlbum = useCallback(() => {
    const raw = playMusicInfo.musicInfo as LX.Music.MusicInfoOnline | null | undefined
    const albumId = raw?.meta?.albumId
    const albumName = raw?.meta?.albumName
    if (!albumId || !albumName || !musicSource) return
    setTopSheetOpen(false)
    setQueueDrawerOpen(false)
    pushTVDetailScreen(componentId, {
      type: 'album',
      id: String(albumId),
      source: musicSource as any,
      title: String(albumName),
      subtitle: musicInfo.singer || undefined,
      cover: musicInfo.pic ?? undefined,
      album: {
        id: String(albumId),
        source: musicSource as any,
        name: String(albumName),
        singer: musicInfo.singer ?? '',
        cover: musicInfo.pic ?? null,
      } as any,
    })
  }, [componentId, musicInfo.pic, musicInfo.singer, musicSource, playMusicInfo.musicInfo])

  /**
   * 收藏态同步（P6）。与 Detail.tsx 同款：读 LIST_IDS.LOVE 的歌曲 id 集合，并订阅
   * myListMusicUpdate（在歌单页收藏/取消收藏后，播放页角标也要跟着变）。
   */
  useEffect(() => {
    let alive = true
    // 换歌先回到「未知」，避免上一首的收藏结论在下一首的首帧被当成真值
    setLoved(null)
    const sync = async() => {
      const id = musicInfo.id
      if (!id) {
        if (alive) setLoved(false)
        return
      }
      try {
        const musics = await getListMusics(LIST_IDS.LOVE)
        if (alive) setLoved(musics.some(m => m.id === id))
      } catch {
        if (alive) setLoved(false)
      }
    }
    void sync()
    const onUpdate = (ids: string[]) => {
      if (Array.isArray(ids) && ids.includes(LIST_IDS.LOVE)) void sync()
    }
    global.app_event.on('myListMusicUpdate', onUpdate)
    return () => {
      alive = false
      global.app_event.off('myListMusicUpdate', onUpdate)
    }
  }, [musicInfo.id])

  const handleToggleFavorite = useCallback(() => {
    revealControls()
    const raw = playMusicInfo.musicInfo as LX.Music.MusicInfo | null | undefined
    const requestId = musicInfo.id
    if (!requestId || !raw) return
    // 收藏态还没同步到：不猜，直接忽略这一次按键（否则语义会反，变成「重复添加」）
    const current = lovedRef.current
    if (current === null) return
    const willLove = !current
    // 先动 UI：遥控器按下必须有立即反馈；落库失败再回滚并弹窗
    setLoved(willLove)
    const task = willLove
      ? addListMusics(LIST_IDS.LOVE, [raw], 'top')
      : removeListMusics(LIST_IDS.LOVE, [requestId])
    void task.catch(() => {
      // 在途期间可能已经切歌：失败回滚绝不能把上一首的结论盖到新歌头上
      // （那样新歌会显示上一首的相反状态，而且没有任何事件会再纠正它）
      if (musicInfoRef.current.id !== requestId) return
      setLoved(current)
      showTVDialog({
        title: tvText.favoriteFailed,
        message: willLove ? '没能写入「我的收藏」，请稍后重试。' : '没能从「我的收藏」移除，请稍后重试。',
        buttons: [{ label: tvText.knowIt, tone: 'primary' }],
      })
    })
  }, [musicInfo.id, playMusicInfo.musicInfo, revealControls])

  const handleOpenQualityPicker = useCallback(() => {
    revealControls()
    const current = preferredQuality ?? '128k'
    showTVDialog({
      title: tvText.qualityPanelTitle,
      message: `${tvText.qualityNow}${dot}${qualityLabel(current)}${dot}${tvText.qualityPanelHint}`,
      buttons: [
        ...QUALITY_OPTIONS.map(o => ({
          label: (current == o.q ? '● ' : '') + o.label,
          tone: (current == o.q ? 'primary' : 'dark') as 'primary' | 'dark',
          onPress: () => { updateSetting({ 'player.playQuality': o.q }) },
        })),
        { label: tvText.cancelAction, tone: 'dark' },
      ],
    })
  }, [preferredQuality, revealControls])

  const closeTopSheet = useCallback(() => {
    setTopSheetOpen(false)
    // 收起后把焦点还回播放键，避免浮层关闭后焦点悬空
    requestAnimationFrame(() => {
      if (playFocus.ref.current) void focusTVTargetByRef(playFocus.ref.current)
    })
  }, [playFocus.ref])

  const topSheetActions = useMemo(() => {
    const raw = playMusicInfo.musicInfo as LX.Music.MusicInfoOnline | null | undefined
    const hasAlbum = !!(raw?.meta?.albumId && raw?.meta?.albumName)
    return [
      {
        id: 'singer',
        label: '查看歌手',
        onPress: handleOpenSinger,
        disabled: !musicInfo.singer && !(raw as any)?.singer,
      },
      {
        id: 'album',
        label: '查看专辑',
        onPress: handleOpenAlbum,
        disabled: !hasAlbum,
      },
    ]
  }, [handleOpenAlbum, handleOpenSinger, musicInfo.singer, playMusicInfo.musicInfo])

  // 控制栏焦点链（P7-b）：按可见按钮数组生成相邻关系，替代逐条硬编码 nextFocus*
  // 音质信息在 playMusicInfo.musicInfo.meta.qualitys（playerState.musicInfo 不带 meta）
  const hasQualityInfoValue = useMemo(() => {
    const meta = (playMusicInfo.musicInfo as LX.Music.MusicInfoOnline | null | undefined)?.meta
    return hasQualityInfo(meta?.qualitys)
  }, [playMusicInfo.musicInfo])
  const controlIds = useMemo<PlayerControlId[]>(() => resolveVisibleControls({
    hasMusic: !!musicInfo.id,
    hasQuality: hasQualityInfoValue,
  }), [musicInfo.id, hasQualityInfo])
  const controlNeighbors = useMemo(() => buildControlNeighbors(controlIds), [controlIds])
  const controlFocusProps = useCallback((id: PlayerControlId) => {
    const handles: Partial<Record<PlayerControlId, number | null | undefined>> = {
      mode: modeFocus.getNodeHandle(),
      prev: prevFocus.getNodeHandle(),
      play: playFocus.getNodeHandle(),
      next: nextFocus.getNodeHandle(),
      queue: queueFocus.getNodeHandle(),
      favorite: favoriteFocus.getNodeHandle(),
      quality: qualityFocus.getNodeHandle(),
    }
    return resolveControlFocusProps(id, controlNeighbors, handles)
  }, [controlNeighbors, favoriteFocus, modeFocus, nextFocus, playFocus, prevFocus, qualityFocus, queueFocus])

  // 播放页被压栈（例如从抽屉长按跳转歌手页）时自动收起抽屉与二级弹窗，释放 setTVDialogActive 锁
  useNavigationComponentDidDisappear(componentId, useCallback(() => {
    setQueueDrawerOpen(false)
    dismissLocalDialog()
  }, [dismissLocalDialog]))

  const handleTouchBack = useCallback(() => {
    if (queueDrawerOpen) {
      handleCloseQueueDrawer()
      return
    }
    if (fullscreenLyrics) {
      if (fsToolbarVisible) {
        hideFsToolbar()
        return
      }
      setFullscreenLyrics(false)
      return
    }
    void pop(componentId)
  }, [componentId, fsToolbarVisible, fullscreenLyrics, handleCloseQueueDrawer, hideFsToolbar, queueDrawerOpen, setFullscreenLyrics])

  const handleFsBackdropPress = useCallback(() => {
    if (fsToolbarVisible) {
      hideFsToolbar()
      return
    }
    setFullscreenLyrics(false)
  }, [fsToolbarVisible, hideFsToolbar, setFullscreenLyrics])

  const handleFsToolbarStepPress = useCallback((delta: -1 | 1) => {
    openFsToolbar(delta < 0 ? 0 : 1)
    handleStepFullscreenLyricSize(delta)
  }, [handleStepFullscreenLyricSize, openFsToolbar])

  return (
    <TVAppleScaffold image={null} immersive themeMode={isLightTheme ? 'light' : 'dark'} contentStyle={styles.scaffoldContent}>
      <View style={[styles.playbackBackdrop, { backgroundColor: palette.playerCanvas }]}>
        {musicInfo.pic ? (
          <ImageBackground source={{ uri: musicInfo.pic, headers: defaultHeaders }} blurRadius={appleLayout.backdropBlur} resizeMode="cover" style={[styles.backdropImage, isLightTheme ? styles.backdropImageLight : null, { left: -appleLayout.backdropInsetX, right: -appleLayout.backdropInsetX, top: -appleLayout.backdropInsetY, bottom: -appleLayout.backdropInsetY }]}>
            <View style={[styles.backdropImageScrim, { backgroundColor: palette.playerScrim }]} />
          </ImageBackground>
        ) : null}
        <TVAuroraBackdrop dominantColor={dominant} isLight={isLightTheme} isPlaying={isPlay && !fullscreenLyrics} intensity="normal" />
        {isLightTheme ? (
          <View style={[styles.backdropLightWash, { backgroundColor: palette.playerWash }]} />
        ) : (
          <>
            <View style={[styles.backdropDeepWash, { backgroundColor: palette.playerWash }]} />
            <TVFadeOverlay height={tvSize(170)} peak={0.30} direction="down" />
            <TVFadeOverlay height={tvSize(300)} peak={0.34} direction="up" />
          </>
        )}
      </View>
      <View style={styles.root}>
        <Animated.View style={[styles.nowPlayingArea, { transform: [{ translateY: contentShiftAnim }] }]}>
          <View style={[styles.albumColumn, appleLayout.albumColumn]}>
            <View style={[styles.coverStage, appleLayout.coverStage]}>
              <View style={[styles.coverGlow, { backgroundColor: palette.coverGlow }, appleLayout.coverGlow]} />
              <View style={[styles.coverWrap, { backgroundColor: palette.coverFrame }, appleLayout.coverWrap]}>
                <View style={[styles.cover, { backgroundColor: palette.coverSurface }, appleLayout.cover]}>
                  {musicInfo.pic ? <Image url={musicInfo.pic} resizeMode="cover" style={styles.coverImage as ImageStyle} /> : <TVText variant="pageTitle" color={palette.text}>zl</TVText>}
                </View>
              </View>
            </View>
            <View style={[styles.songIdentity, appleLayout.songIdentity]}>
              <TVText variant="pageTitle" style={[styles.songTitle, isLightTheme ? styles.songTitleLight : null, appleLayout.songTitle]} numberOfLines={2}>{musicInfo.name || tvText.welcome}</TVText>
              <View style={[styles.metaRow, appleLayout.metaRow]}>
                <TVText variant="body" color={palette.subtext} style={[styles.songMeta, appleLayout.songMeta]} numberOfLines={1}>{musicInfo.id ? (musicInfo.singer || tvText.unknownSinger) : tvText.chooseMusicHint}</TVText>
                {musicInfo.id && showPlayerSource && sourceName ? <View style={[styles.metaDot, { backgroundColor: palette.dimText }]} /> : null}
                {musicInfo.id && showPlayerSource && sourceName ? <TVText variant="body" color={palette.accentText} style={[styles.sourceMeta, appleLayout.sourceMeta]} numberOfLines={1}>{sourceName}</TVText> : null}
              </View>
            </View>
          </View>

          <View style={[styles.lyricColumn, appleLayout.lyricColumn]}>
            <Focusable
              key={`lyric_${hideKey}`} ref={lyricFocus.ref as any}
              style={styles.lyricStage}
              focusStyle={styles.lyricStageFocused}
              hasTVPreferredFocus={!showControls}
              onPress={() => { revealControls() }}
              onLongPress={() => { setFullscreenLyrics(true) }}
              nextFocusUp={lyricSelfHandle}
              nextFocusDown={lyricSelfHandle}
              nextFocusLeft={showControls ? prevFocus.getNodeHandle() ?? lyricSelfHandle : lyricSelfHandle}
              nextFocusRight={showControls ? nextFocus.getNodeHandle() ?? lyricSelfHandle : lyricSelfHandle}
            >
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.lyricContent, appleLayout.lyricContent]} scrollEnabled={false}>
                {displayLyrics.map(item => (
                  <View key={item.key} style={[styles.lyricRow, isLightTheme ? styles.lyricRowLight : null, item.active ? styles.lyricRowActive : null]}>
                    {!fullscreenLyrics && item.active && activeWordTokens.length > 0 && typeof item.timeMs === 'number' ? (
                      <TVKaraokeLyricLine
                        lineKey={item.key}
                        text={item.text}
                        tokens={activeWordTokens}
                        lineStartMs={item.timeMs}
                        nowPlayTimeSec={progress.nowPlayTime}
                        isPlay={isPlay}
                        playbackRate={playbackRate}
                        isLight={isLightTheme}
                        fontSize={appleLayout.lyricTextActive.fontSize}
                        lineHeight={appleLayout.lyricTextActive.lineHeight}
                        glowColor={auroraPalette.lyricGlow}
                      />
                    ) : (
                      <TVText
                        variant={item.active ? 'pageTitle' : 'sectionTitle'}
                        style={[
                          styles.lyricText,
                          item.active
                            ? [styles.lyricTextActive, isLightTheme ? styles.lyricTextActiveLight : null, { color: palette.lyricActiveColor }, appleLayout.lyricTextActive]
                            : item.distance > 1
                              ? [styles.lyricTextFar, isLightTheme ? styles.lyricTextFarLight : null, { color: palette.dimText }, appleLayout.lyricTextFar]
                              : [styles.lyricTextNear, isLightTheme ? styles.lyricTextNearLight : null, { color: palette.subtext }, appleLayout.lyricTextNear],
                        ]}
                        numberOfLines={2}
                      >
                        {item.text}
                      </TVText>
                    )}
                    {item.active && item.translation ? <TVText variant="body" style={[styles.translation, { color: palette.lyricTranslationColor }, appleLayout.translation]} numberOfLines={1}>{item.translation}</TVText> : null}
                  </View>
                ))}
              </ScrollView>
            </Focusable>
          </View>
        </Animated.View>

        {fullscreenLyrics ? (
          <Pressable
            focusable={false}
            onPress={handleFsBackdropPress}
            style={[
              styles.fsLyricsRoot,
              {
                backgroundColor: palette.playerCanvas,
                paddingHorizontal: fsLyricMetrics.horizontalPadding,
              },
            ]}
          >
            <TVAuroraBackdrop dominantColor={dominant} isLight={isLightTheme} isPlaying={isPlay} intensity="fullscreen" />
            <ScrollView
              scrollEnabled={false}
              pointerEvents="none"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[styles.fsLyricsContent, { gap: fsLyricMetrics.rowGap }]}
            >
              {fsDisplayLyrics.map(item => (
                item.active && activeWordTokens.length > 0 && typeof item.timeMs === 'number' ? (
                  <View key={item.key} style={styles.fsKaraokeRow}>
                    <TVKaraokeLyricLine
                      lineKey={`fs_${item.key}`}
                      text={item.text}
                      tokens={activeWordTokens}
                      lineStartMs={item.timeMs}
                      nowPlayTimeSec={progress.nowPlayTime}
                      isPlay={isPlay}
                      playbackRate={playbackRate}
                      isLight={isLightTheme}
                      fontSize={fsLyricMetrics.activeFontSize}
                      lineHeight={fsLyricMetrics.activeLineHeight}
                      centered
                      glowColor={auroraPalette.lyricGlow}
                    />
                    {item.translation ? (
                      <TVText
                        variant="body"
                        style={[
                          styles.fsTranslation,
                          
                          { fontSize: fsLyricMetrics.translationFontSize, lineHeight: fsLyricMetrics.translationLineHeight },
                        ]}
                        numberOfLines={1}
                      >
                        {item.translation}
                      </TVText>
                    ) : null}
                  </View>
                ) : (
                  <View key={item.key} style={item.active ? styles.fsKaraokeRow : undefined}>
                    <TVText
                      variant={item.active ? 'pageTitle' : 'body'}
                      style={[
                        item.active
                          ? [styles.fsLyricActive, { color: palette.lyricActiveColor, textShadowColor: isLightTheme ? 'transparent' : auroraPalette.lyricGlow }]
                          : [styles.fsLyricDim, { color: palette.lyricIdleColor }],
                        item.active
                          ? { fontSize: fsLyricMetrics.activeFontSize, lineHeight: fsLyricMetrics.activeLineHeight }
                          : { fontSize: fsLyricMetrics.dimFontSize, lineHeight: fsLyricMetrics.dimLineHeight },
                      ]}
                      numberOfLines={2}
                    >
                      {item.text}
                    </TVText>
                    {item.active && item.translation ? (
                      <TVText
                        variant="body"
                        style={[
                          styles.fsTranslation,
                          
                          { fontSize: fsLyricMetrics.translationFontSize, lineHeight: fsLyricMetrics.translationLineHeight },
                        ]}
                        numberOfLines={1}
                      >
                        {item.translation}
                      </TVText>
                    ) : null}
                  </View>
                )
              ))}
            </ScrollView>
            {fsToolbarVisible ? (
              <View style={styles.fsToolbarHost}>
                <Pressable
                  focusable={false}
                  onPress={resetFsToolbarTimer}
                  style={[
                    styles.fsToolbar,
                    isLightTheme ? styles.fsToolbarLight : styles.fsToolbarDark,
                  ]}
                >
                  <Pressable
                    focusable={false}
                    onPress={() => { handleFsToolbarStepPress(-1) }}
                    style={[
                      styles.fsToolbarBtn,
                      isLightTheme ? styles.fsToolbarBtnLight : styles.fsToolbarBtnDark,
                      fsLyricMetrics.tierIndex <= 0 ? styles.fsToolbarBtnDisabled : null,
                      fsToolbarFocusIndex === 0
                        ? (isLightTheme ? styles.fsToolbarBtnFocusedLight : styles.fsToolbarBtnFocusedDark)
                        : null,
                    ]}
                  >
                    <TVText
                      variant="body"
                      color={fsToolbarFocusIndex === 0 ? palette.focusText : palette.text}
                      style={styles.fsToolbarBtnText}
                      numberOfLines={1}
                    >
                      A- 缩小
                    </TVText>
                  </Pressable>

                  <View style={styles.fsToolbarStatus}>
                    <TVText
                      variant="body"
                      color={palette.text}
                      style={styles.fsToolbarTierLabel}
                      numberOfLines={1}
                    >
                      {`字号：${fsLyricMetrics.label} (${fsLyricMetrics.tierIndex + 1}/${fsLyricMetrics.tierCount})`}
                    </TVText>
                    <View style={styles.fsToolbarDots}>
                      {Array.from({ length: fsLyricMetrics.tierCount }, (_, dotIdx) => (
                        <View
                          key={`fs_dot_${dotIdx}`}
                          style={[
                            styles.fsToolbarDot,
                            dotIdx <= fsLyricMetrics.tierIndex
                              ? { backgroundColor: palette.accent }
                              : { backgroundColor: palette.glassAccent },
                            dotIdx === fsLyricMetrics.tierIndex ? styles.fsToolbarDotActive : null,
                          ]}
                        />
                      ))}
                    </View>
                  </View>

                  <Pressable
                    focusable={false}
                    onPress={() => { handleFsToolbarStepPress(1) }}
                    style={[
                      styles.fsToolbarBtn,
                      isLightTheme ? styles.fsToolbarBtnLight : styles.fsToolbarBtnDark,
                      fsLyricMetrics.tierIndex >= fsLyricMetrics.tierCount - 1 ? styles.fsToolbarBtnDisabled : null,
                      fsToolbarFocusIndex === 1
                        ? (isLightTheme ? styles.fsToolbarBtnFocusedLight : styles.fsToolbarBtnFocusedDark)
                        : null,
                    ]}
                  >
                    <TVText
                      variant="body"
                      color={fsToolbarFocusIndex === 1 ? palette.focusText : palette.text}
                      style={styles.fsToolbarBtnText}
                      numberOfLines={1}
                    >
                      A+ 放大
                    </TVText>
                  </Pressable>

                  <View style={[styles.fsToolbarDivider, { backgroundColor: palette.line }]} />

                  <Pressable
                    focusable={false}
                    onPress={() => { hideFsToolbar(); setFullscreenLyrics(false) }}
                    style={[
                      styles.fsToolbarBtn,
                      isLightTheme ? styles.fsToolbarBtnLight : styles.fsToolbarBtnDark,
                      fsToolbarFocusIndex === 2
                        ? (isLightTheme ? styles.fsToolbarBtnFocusedLight : styles.fsToolbarBtnFocusedDark)
                        : null,
                    ]}
                  >
                    <TVText
                      variant="body"
                      color={fsToolbarFocusIndex === 2 ? palette.focusText : palette.text}
                      style={styles.fsToolbarBtnText}
                      numberOfLines={1}
                    >
                      退出全屏
                    </TVText>
                  </Pressable>
                </Pressable>
                <TVText variant="caption" color={palette.dimText} style={styles.fsToolbarHint}>
                  ← / → 切换 · OK 调节字号 · ↑ / 返回键收起工具条（4 秒无操作自动隐藏）
                </TVText>
              </View>
            ) : (
              <>
                <TVText variant="caption" color={palette.dimText} style={styles.fsLyricHint}>
                  {`按 ↓ / 菜单键调节字号（当前：${fsLyricMetrics.label}）· 按 OK / 返回键或轻点屏幕退出`}
                </TVText>
                {showTouchBackButton ? (
                  <Pressable
                    focusable={false}
                    onPress={() => { openFsToolbar() }}
                    style={[
                      styles.fsTouchSizeBtn,
                      isLightTheme ? styles.fsToolbarLight : styles.fsToolbarDark,
                    ]}
                  >
                    <TVText
                      variant="caption"
                      color={palette.text}
                      style={styles.fsTouchSizeText}
                    >
                      {`A± 字号 · ${fsLyricMetrics.label}`}
                    </TVText>
                  </Pressable>
                ) : null}
              </>
            )}
          </Pressable>
        ) : null}
        {showControls ? (
          <View style={[styles.dockOverlay, appleLayout.dockOverlay]}>
            <TVNowPlayingDock progressPercent={progressPercent} now={progress.nowPlayTimeStr || '00:00'} total={progress.maxPlayTimeStr || '00:00'} light={isLightTheme} style={styles.dock} controlsStyle={appleLayout.dockControls}>
            <View style={styles.primaryControls}>
              {/*
                控制栏焦点链（P7-b）：由 playerControlRing 按可见按钮数组生成，
                不再逐条手写 nextFocus*。原来 5 个按钮 15 处硬编码，
                P6 要加到 7 个就是 21 处，漏改一处就焦点窜位。
              */}
              {controlIds.map(id => {
                const neighbors = controlFocusProps(id)
                switch (id) {
                  case 'mode':
                    return <TVRoundControl key={id} ref={modeFocus.ref as any} label={getPlayModeName(playMode)} iconName={getPlayModeIconName(playMode)} light={isLightTheme} size={appleLayout.controlSmall} onPress={togglePlayMode} onTVFocusChange={handleControlFocusChange} accessibilityLabel={getPlayModeName(playMode)} {...neighbors} />
                  case 'prev':
                    return <TVRoundControl key={id} ref={prevFocus.ref as any} label={tvText.controlPrev} iconName="prevMusic" light={isLightTheme} size={appleLayout.controlSmall} onPress={() => { revealControls(); void playPrev() }} onTVFocusChange={handleControlFocusChange} accessibilityLabel={tvText.controlPrev} {...neighbors} />
                  case 'play':
                    return <TVRoundControl key={id} ref={playFocus.ref as any} label={showAsPlaying ? tvText.pause : tvText.playNow} iconName={showAsPlaying ? 'pause' : 'play'} primary light={isLightTheme} size={appleLayout.controlPrimary} onPress={handleTogglePlay} onTVFocusChange={handleControlFocusChange} hasTVPreferredFocus {...neighbors} />
                  case 'next':
                    return <TVRoundControl key={id} ref={nextFocus.ref as any} label={tvText.controlNext} iconName="nextMusic" light={isLightTheme} size={appleLayout.controlSmall} onPress={() => { revealControls(); void playNext() }} onTVFocusChange={handleControlFocusChange} accessibilityLabel={tvText.controlNext} {...neighbors} />
                  case 'favorite':
                    // P6：收藏钮用文字符号（icoMoon 的 love 只有实心一种，区分不出未收藏态）
                    // loved === null 表示还没同步到，显示「…」而不是给一个可能反的结论
                    return <TVRoundControl key={id} ref={favoriteFocus.ref as any} label={loved === null ? '…' : (loved ? '♥' : '♡')} light={isLightTheme} size={appleLayout.controlSmall} onPress={handleToggleFavorite} onTVFocusChange={handleControlFocusChange} accessibilityLabel={loved ? tvText.controlFavorited : tvText.controlFavorite} textStyle={{ color: loved ? '#FF5B5B' : undefined }} {...neighbors} />
                  case 'quality':
                    return <TVRoundControl key={id} ref={qualityFocus.ref as any} label={currentQualityLabel} light={isLightTheme} size={appleLayout.controlSmall} onPress={handleOpenQualityPicker} onTVFocusChange={handleControlFocusChange} accessibilityLabel={tvText.controlQuality} textStyle={{ fontSize: Math.max(11, Math.round(appleLayout.controlSmall * 0.30)) }} {...neighbors} />
                  case 'queue':
                    return <TVRoundControl key={id} ref={queueFocus.ref as any} label="播放列表" iconName="menu" light={isLightTheme} size={appleLayout.controlSmall} onPress={handleOpenQueueDrawer} onTVFocusChange={handleControlFocusChange} accessibilityLabel="播放列表" {...neighbors} />
                  default:
                    return null
                }
              })}
            </View>
            </TVNowPlayingDock>
          </View>
        ) : null}
        <TVTopInfoSheet
          visible={topSheetOpen}
          componentId={componentId}
          cover={musicInfo.pic}
          title={musicInfo.name || tvText.welcome}
          subtitle={musicInfo.id ? (musicInfo.singer || tvText.unknownSinger) : undefined}
          actions={topSheetActions}
          onClose={closeTopSheet}
        />
        <TVPlayerQueueDrawer
          visible={queueDrawerOpen}
          componentId={componentId}
          queue={queueList}
          currentMusicId={musicInfo.id}
          playModeLabel={getPlayModeName(playMode)}
          queueSourceName={queueSourceName}
          onPlayIndex={handlePlayQueueIndex}
          onManageItem={handleManageQueueItem}
          onSaveAll={() => { void openSonglistPicker(queueList, `播放列表全部 ${queueList.length} 首`) }}
          onClearAll={() => { openClearQueueConfirm(queueList.length) }}
          onClose={handleCloseQueueDrawer}
        />
        <TVDialog
          visible={!!localDialog}
          resetKey={localDialog}
          title={localDialog?.title ?? ''}
          message={localDialog?.message}
          buttons={localDialog?.buttons ?? []}
          onDismiss={() => { handleDismissDialog(localDialog) }}
        />
        <TVTouchBackButton componentId={componentId} light={isLightTheme} onPress={handleTouchBack} style={styles.touchBack} />
      </View>
    </TVAppleScaffold>
  )
}

const styles: Record<string, ViewStyle | TextStyle | ImageStyle | any> = {
  scaffoldContent: { overflow: 'hidden', paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 },
  root: { flex: 1 },
  playbackBackdrop: {
    position: 'absolute',
    left: -tvSize(66),
    right: -tvSize(66),
    top: -tvSize(20),
    bottom: -tvSize(18),
    overflow: 'visible',
  },
  backdropImage: {
    position: 'absolute',
    opacity: 0.42,
  },
  backdropImageLight: {
    opacity: 0.28,
  },
  backdropImageScrim: {
    flex: 1,
  },
  backdropLightWash: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  backdropDeepWash: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  nowPlayingArea: { flex: 1, minHeight: 0 },
  dockOverlay: {
    position: 'absolute',
    zIndex: 30,
    paddingTop: 4,
    paddingBottom: 0,
    paddingHorizontal: 0,
    borderRadius: 0,
    overflow: 'hidden',
    backgroundColor: 'transparent',
    borderWidth: 0,
    borderColor: 'transparent',
  },
  albumColumn: { position: 'absolute', justifyContent: 'center' },
  coverStage: { justifyContent: 'center' },
  coverGlow: {
    position: 'absolute',
    width: 280,
    height: 280,
  },
  coverWrap: {
    padding: 1,
    shadowColor: '#000000',
    shadowOpacity: 0.62,
    shadowRadius: 34,
    shadowOffset: { width: 0, height: 18 },
    elevation: 28,
  },
  cover: { flex: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  coverImage: { width: '100%', height: '100%' },
  songIdentity: { alignItems: 'center' },
  songTitle: { marginTop: 0, fontWeight: '800', textAlign: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  songMeta: { flexShrink: 1, textAlign: 'center' },
  metaDot: { width: 5, height: 5, borderRadius: 3 },
  sourceMeta: { maxWidth: tvSize(180), flexShrink: 1 },
  lyricColumn: { position: 'absolute', minWidth: 0, justifyContent: 'center' },
  lyricStage: { flex: 1, justifyContent: 'center', minHeight: 0, paddingTop: 0, paddingLeft: 0 },
  lyricStageFocused: { backgroundColor: 'transparent', borderWidth: 0, shadowOpacity: 0, elevation: 0, transform: [{ scale: 1 }] },
  lyricContent: { flexGrow: 1, justifyContent: 'center', paddingTop: 0, paddingBottom: 0 },
  lyricRow: { marginVertical: 3, opacity: 0.42 },
  // 浅色主题非当前行不再叠加容器 opacity，直接由文字 rgba 控对比度，避免双重衰减导致远行歌词几乎不可见
  lyricRowLight: { opacity: 1 },
  lyricRowActive: { opacity: 1, marginVertical: 11 },
  lyricText: { textAlign: 'left' },
  fsLyricsRoot: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 40, elevation: 32, overflow: 'hidden', justifyContent: 'center', paddingHorizontal: tvSize(56) },
  fsLyricsContent: { flexGrow: 1, justifyContent: 'center', gap: tvSize(18), paddingVertical: tvSize(36) },
  fsKaraokeRow: { alignItems: 'center', paddingVertical: tvSize(4) },
  fsTranslation: { marginTop: tvSize(10), color: tvColors.primaryHigh, textAlign: 'center' },
  fsLyricActive: { fontSize: tvSize(52), lineHeight: tvSize(66), fontWeight: '900', textAlign: 'center', textShadowRadius: 24, textShadowOffset: { width: 0, height: 0 } },
  fsLyricActiveLight: { fontSize: tvSize(52), lineHeight: tvSize(66), fontWeight: '900', textAlign: 'center' },
  fsLyricDim: { fontSize: tvSize(30), lineHeight: tvSize(42), textAlign: 'center' },
  fsLyricDimLight: { fontSize: tvSize(30), lineHeight: tvSize(42), textAlign: 'center' },
  fsLyricHint: { position: 'absolute', left: tvSize(40), right: tvSize(40), bottom: tvSize(24), textAlign: 'center' },
  fsToolbarHost: { position: 'absolute', left: 0, right: 0, bottom: tvSize(22), alignItems: 'center', gap: tvSize(8), zIndex: 45 },
  fsToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tvSize(14),
    paddingHorizontal: tvSize(18),
    paddingVertical: tvSize(12),
    borderRadius: 999,
    borderWidth: 1,
  },
  fsToolbarDark: {

  },
  fsToolbarLight: {

  },
  fsToolbarBtn: {
    minHeight: tvSize(42),
    paddingHorizontal: tvSize(18),
    borderRadius: 999,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fsToolbarBtnDark: {

  },
  fsToolbarBtnLight: {

  },
  fsToolbarBtnDisabled: {
    opacity: 0.45,
  },
  fsToolbarBtnFocusedDark: {

    transform: [{ scale: 1.05 }],
  },
  fsToolbarBtnFocusedLight: {

    transform: [{ scale: 1.05 }],
  },
  fsToolbarBtnText: {
    fontSize: tvFont(16),
    fontWeight: '800',
  },
  fsToolbarStatus: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: tvSize(6),
    gap: tvSize(6),
  },
  fsToolbarTierLabel: {
    fontSize: tvFont(15),
    fontWeight: '800',
  },
  fsToolbarDots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tvSize(6),
  },
  fsToolbarDot: {
    width: tvSize(7),
    height: tvSize(7),
    borderRadius: 999,
  },
  fsToolbarDotActive: {
    width: tvSize(16),
  },
  fsToolbarDivider: {
    width: 1,
    height: tvSize(26),
  },
  fsToolbarHint: {
    textAlign: 'center',
  },
  fsTouchSizeBtn: {
    position: 'absolute',
    right: tvSize(32),
    bottom: tvSize(20),
    minHeight: tvSize(40),
    paddingHorizontal: tvSize(16),
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fsTouchSizeText: {
    fontSize: tvFont(15),
    fontWeight: '800',
  },
  lyricTextActive: { letterSpacing: 0, textShadowColor: 'rgba(0,0,0,0.50)', textShadowRadius: 24 },
  lyricTextActiveLight: { textShadowColor: 'transparent', textShadowRadius: 0 },
  lyricTextNear: {} ,
  lyricTextNearLight: {},
  lyricTextFar: {},
  lyricTextFarLight: {},
  translation: { marginTop: 6 },
  touchBack: { position: 'absolute', left: tvSize(28), top: tvSize(24), zIndex: 55, elevation: 34 },
  // 进度条内缩（v1.9.25 实测反馈「进度条溢出」）：dock 横向留白，
  // 进度条/时间行不再贴边更不出屏
  dock: { paddingHorizontal: tvSize(30), paddingBottom: 0, marginTop: 0 },
  primaryControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24, marginTop: 18 },
}

export default memo(TVPlayer)
