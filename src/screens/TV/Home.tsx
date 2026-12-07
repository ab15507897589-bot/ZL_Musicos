import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { ScrollView, View, findNodeHandle, type ViewStyle } from 'react-native'
import TVAppleScaffold from '@/components/TV/TVAppleScaffold'
import TVTopTabs from '@/components/TV/TVTopTabs'
import TVHomePlayerPanel from '@/components/TV/TVHomePlayerPanel'
import TVPosterCard from '@/components/TV/TVPosterCard'
import TVButton from '@/components/TV/TVButton'
import TVText from '@/components/TV/TVText'
import type Focusable from '@/components/TV/Focusable'
import { tvColors, tvSize } from '@/theme/tv'
import { useTVTheme } from '@/theme/tvTheme'
import { setComponentId, updateSetting } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { togglePlay } from '@/core/player/player'
import { useIsPlay, usePlayerMusicInfo } from '@/store/player/hook'
import { useSettingValue } from '@/store/setting/hook'
import settingState from '@/store/setting/state'
import { getList as getSonglist } from '@/core/songlist'
import songlistState, { type ListInfoItem } from '@/store/songlist/state'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import { useTVRemoteActions } from '@/utils/hooks/useTVRemoteActions'
import { exitApp } from '@/utils/tools'
import { getCachedIsTV } from '@/utils/tvMode'
import { onTVRemoteEvent } from '@/utils/nativeModules/utils'
import { useTVFocusRef } from '@/components/TV/useTVFocusRef'
import { useTVFocusRefresh } from '@/components/TV/useTVFocusRefresh'
import { useNavigationComponentDidAppear, useNavigationComponentDidDisappear } from '@/navigation/hooks'
import {
  pushTVDetailScreen,
  pushTVPlayerScreen,
  pushTVQueueScreen,
} from '@/navigation/navigation'
import { createTVTabs, getSourceName } from './utils'
import { buildGridFocusProps, resolveGridNeighbors } from './songlistGridFocus'
import { dot, tvText } from './labels'
import { getData } from '@/plugins/storage'
import { isTVDialogVisible, showTVDialog } from '@/components/TV/TVDialog'
import TVPactModal, { isTVPactModalVisible } from '@/components/TV/TVPactModal'
import {
  focusTVTargetByRef,
  getActiveTVTargetRef,
  isActiveTVFocusScope,
  isTVDialogActive,
  isTVTargetRefFocused,
} from '@/components/TV/tvFocusManager'
import { registerTVBack } from '@/components/TV/tvBackManager'
import TVHistory from './History'
import TVMyList from './MyList'
import TVSearch from './Search'
import TVPreferences from './Preferences'
import TVSettings, { isTVSettingsScreenActive } from './Settings'
import { checkTVUpdate, isTVUpdateDownloading, setPendingTVUpdateAction } from './update'
import { buildTVUpdateDialogMessage, resolveTVUpdateQrUrl, shouldShowAutoUpdatePrompt } from './updateUrlChain'
import {
  resolveStartupTabAction,
  resolveTVStartupTab,
  shouldRunStartupAutoUpdate,
  shouldShowTVPactModal,
  type TVStartupTab,
} from './tvPreferences'
import {
  TV_TAB_FOCUS_DEBOUNCE_MS,
  resolveTVShellBackAction,
  resolveTVTopBarDownAction,
  resolveTVTopBarPressAction,
} from './tvTabShellLogic'
import {
  registerTVMainTabHost,
  requestTVMainTab,
  type TVMainTabRequestOptions,
  type TVTabFocusNode,
} from './tvTabShell'
import pkg from '../../../package.json'

type FocusNode = ComponentRef<typeof Focusable> | null
type FocusRefMap = Record<string, FocusNode>

// 构建标记自动跟随 package.json（v1.9.25 教训：手工维护的版本号一定会忘——
// 226 之后连出 9 个构建标记纹丝不动，用户拿着旧包当新包测）
const BUILD_VERSION = (pkg as { version?: string }).version ?? ''
const BUILD_CODE = String((pkg as { versionCode?: number }).versionCode ?? '')
const STARTUP_UPDATE_DELAY_MS = 10_000
let startupUpdateCheckedThisSession = false
let startupTabConsumedThisSession = false

function TVHome({ componentId }: { componentId: string }) {
  const palette = useTVTheme()
  const musicInfo = usePlayerMusicInfo()
  const isPlay = useIsPlay()
  const isPlayRef = useRef(isPlay)
  isPlayRef.current = isPlay
  const pactAccepted = useSettingValue('tv.pactAccepted')
  const pactAcceptedRef = useRef(pactAccepted)
  pactAcceptedRef.current = pactAccepted
  const autoCheckUpdate = useSettingValue('tv.autoCheckUpdate')
  const startupTab = resolveTVStartupTab(useSettingValue('tv.startupTab'))

  // ── 方案 C 单容器 6-Tab 主壳状态 ───────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<TVStartupTab>(() => {
    const decision = resolveStartupTabAction({
      pactAccepted: settingState.setting['tv.pactAccepted'],
      startupTab: resolveTVStartupTab(settingState.setting['tv.startupTab']),
      alreadyConsumedThisSession: startupTabConsumedThisSession,
    })
    if (decision.consumeSession) {
      startupTabConsumedThisSession = true
      return decision.targetTab ?? 'home'
    }
    return 'home'
  })
  const activeTabRef = useRef<TVStartupTab>(activeTab)
  activeTabRef.current = activeTab

  const [pendingSearchKeyword, setPendingSearchKeyword] = useState<string | null>(null)
  const [contentPrimaryHandle, setContentPrimaryHandle] = useState<number | undefined>(undefined)
  // 音乐馆「首次进入后保活」标记（性能修复：切走不卸载，来回切换秒开）
  const [historyMounted, setHistoryMounted] = useState(false)
  // 搜索页同样保活（TVSearch 2216 行，重建成本高）
  const [searchMounted, setSearchMounted] = useState(false)

  const tabRefsMap = useRef<Record<string, FocusNode>>({})
  const activeTabFocus = useRef<FocusNode>(null)
  const focusedTabIdRef = useRef<TVStartupTab | null>(null)
  const tabSwitchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const focusRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const contentPrimaryNodeRef = useRef<FocusNode>(null)
  const lastFocusedNodeBeforeLeaveRef = useRef<FocusNode>(null)
  const scrollTopCallbackRef = useRef<(() => void) | null>(null)
  // 冷启动直接落内容首焦点；平时顶栏 ← / → 切换时置 false（焦点稳留顶栏）
  const pendingFocusContentRef = useRef<boolean>(true)

  // ── 「推荐」Tab 自身状态（保留在宿主，切走再回来零闪烁秒出） ──────────────
  const [songlists, setSonglists] = useState<ListInfoItem[]>([])
  const playFocus = useTVFocusRef()
  const contentScrollRef = useRef<ComponentRef<typeof ScrollView>>(null)
  const cardRefs = useRef<FocusRefMap>({})
  // P6 推荐页两栏：右栏是唯一可滚动区（网格），这里记它的滚动位移/可视高度/网格顶/卡片盒子，
  // 供「聚焦即滚动」把焦点卡片所在整排露出来（与 MyList 同款做法，不再有 hero 锚点计算）
  const rightGridTopRef = useRef(0)
  const rightCardBoxes = useRef<Record<string, { y: number, height: number }>>({})
  // 列数与卡片宽度必须同源：列数按 minCardW 估算、卡片却用固定宽度的话，
  // 两者步进不同，某个容器宽度区间会算多一列 → 上下键按错的列映射斜跳。
  // 所以这里把算出的真实宽度回灌给卡片（与 MyList 的 gridCardWidth 同款）。
  const [songlistCols, setSonglistCols] = useState(3)
  const [songlistCardWidth, setSonglistCardWidth] = useState(tvSize(226))
  const playerEntryFocus = useTVFocusRef()
  // 顶栏插槽句柄必须走 state：ref 在首帧为空，而插槽挂载本身不会让 Home 重渲染，
  // 渲染期现取可能一直拿到 undefined，最右 Tab 的右键就退化成自指（硬边界）。
  const [playerEntryHandle, setPlayerEntryHandle] = useState<number | undefined>(undefined)
  const scrollYRef = useRef(0)
  const viewportHRef = useRef(0)
  const mountedRef = useRef(true)
  const queueFocusRefresh = useTVFocusRefresh()

  const clearTabSwitchTimer = useCallback(() => {
    if (tabSwitchTimerRef.current) {
      clearTimeout(tabSwitchTimerRef.current)
      tabSwitchTimerRef.current = null
    }
  }, [])

  const clearFocusRetryTimer = useCallback(() => {
    if (focusRetryTimerRef.current) {
      clearTimeout(focusRetryTimerRef.current)
      focusRetryTimerRef.current = null
    }
  }, [])

  const focusContentPrimary = useCallback(() => {
    clearFocusRetryTimer()
    let attempts = 0
    const tryFocus = () => {
      if (!mountedRef.current || isTVDialogActive() || isTVPactModalVisible()) return
      // 冷启动时 TVRemoteFocusController 可能尚未跑完 320ms scope 激活，排队等待而不提前放弃
      if (!isActiveTVFocusScope(componentId)) {
        if (++attempts < 16 && pendingFocusContentRef.current) {
          focusRetryTimerRef.current = setTimeout(tryFocus, 65)
        }
        return
      }
      const node = contentPrimaryNodeRef.current
      if (!node) {
        if (++attempts < 16 && pendingFocusContentRef.current) {
          focusRetryTimerRef.current = setTimeout(tryFocus, 65)
        }
        return
      }
      void focusTVTargetByRef(node).then(ok => {
        if (ok) {
          pendingFocusContentRef.current = false
        } else if (++attempts < 16 && mountedRef.current && pendingFocusContentRef.current) {
          focusRetryTimerRef.current = setTimeout(tryFocus, 70)
        }
      })
    }
    requestAnimationFrame(tryFocus)
  }, [clearFocusRetryTimer, componentId])

  const handlePrimaryFocusNodeChange = useCallback((node: TVTabFocusNode) => {
    contentPrimaryNodeRef.current = node
    const handle = node ? (findNodeHandle(node) ?? undefined) : undefined
    setContentPrimaryHandle(prev => (prev === handle ? prev : handle))
    if (node && pendingFocusContentRef.current && pactAcceptedRef.current && !isTVPactModalVisible()) {
      focusContentPrimary()
    }
  }, [focusContentPrimary])

  const handleRegisterScrollTop = useCallback((fn: (() => void) | null) => {
    scrollTopCallbackRef.current = fn
  }, [])

  const switchActiveTab = useCallback((nextTab: TVStartupTab, options?: TVMainTabRequestOptions) => {
    clearTabSwitchTimer()
    const focusContent = Boolean(options?.focusContent)
    if (options?.searchKeyword) {
      setPendingSearchKeyword(options.searchKeyword)
    }
    if (nextTab === activeTabRef.current) {
      if (focusContent) {
        pendingFocusContentRef.current = true
        focusContentPrimary()
      }
      return
    }
    pendingFocusContentRef.current = focusContent
    if (!focusContent) {
      clearFocusRetryTimer()
    }
    contentPrimaryNodeRef.current = null
    setContentPrimaryHandle(undefined)
    activeTabRef.current = nextTab
    setActiveTab(nextTab)
  }, [clearFocusRetryTimer, clearTabSwitchTimer, focusContentPrimary])

  // 注册主壳 Tab 切换桥（供手机扫码远程搜歌、冷启动自动更新弹窗等跨模块无缝直达）
  useEffect(() => {
    return registerTVMainTabHost({
      componentId,
      getActiveTab: () => activeTabRef.current,
      switchTab: switchActiveTab,
    })
  }, [componentId, switchActiveTab])

  useEffect(() => { setComponentId(COMPONENT_IDS.home, componentId) }, [componentId])
  // 首次切到音乐馆 / 搜索时置位，之后保持挂载（配合 display 控制显隐）
  useEffect(() => { if (activeTab === 'new') setHistoryMounted(true) }, [activeTab])
  useEffect(() => { if (activeTab === 'search') setSearchMounted(true) }, [activeTab])
  useEffect(() => {
    mountedRef.current = true
    const refreshTimer = setTimeout(() => { queueFocusRefresh() }, 220)
    // 冷启动兜底：刚好晚于 TVRemoteFocusController 的 320ms 初始化窗口，确保首焦点稳落内容区
    const coldFocusTimer = setTimeout(() => {
      if (mountedRef.current && pendingFocusContentRef.current && pactAcceptedRef.current && !isTVPactModalVisible()) {
        focusContentPrimary()
      }
    }, 380)
    return () => {
      mountedRef.current = false
      clearTimeout(refreshTimer)
      clearTimeout(coldFocusTimer)
      clearTabSwitchTimer()
      clearFocusRetryTimer()
    }
  }, [clearFocusRetryTimer, clearTabSwitchTimer, focusContentPrimary, queueFocusRefresh])

  // 「推荐」Tab 激活时同步上报左栏播放器主按钮作为内容区入口焦点，并注册回顶滚动回调
  // （P6：首页只剩右栏可滚，回顶＝右栏滚到 0）
  const scrollToTop = useCallback((animated = true) => {
    scrollYRef.current = 0
    contentScrollRef.current?.scrollTo({ y: 0, animated })
  }, [])

  useEffect(() => {
    if (activeTab !== 'home') return
    scrollTopCallbackRef.current = () => { scrollToTop(true) }
    const reportHomePrimary = () => {
      const node = playFocus.ref.current as FocusNode
      if (node) handlePrimaryFocusNodeChange(node)
    }
    requestAnimationFrame(reportHomePrimary)
    const timer = setTimeout(() => {
      reportHomePrimary()
      queueFocusRefresh()
    }, 180)
    return () => {
      clearTimeout(timer)
      if (activeTabRef.current !== 'home') scrollTopCallbackRef.current = null
    }
  }, [activeTab, handlePrimaryFocusNodeChange, playFocus.ref, queueFocusRefresh, scrollToTop])

  const handleAcceptPact = useCallback(() => {
    pactAcceptedRef.current = true
    updateSetting({ 'tv.pactAccepted': true, 'common.isAgreePact': true })
    const decision = resolveStartupTabAction({
      pactAccepted: true,
      startupTab: resolveTVStartupTab(settingState.setting['tv.startupTab']),
      alreadyConsumedThisSession: startupTabConsumedThisSession,
    })
    if (decision.consumeSession) {
      startupTabConsumedThisSession = true
      if (decision.targetTab && decision.targetTab !== activeTabRef.current) {
        switchActiveTab(decision.targetTab, { focusContent: true })
        return
      }
    }
    pendingFocusContentRef.current = true
    requestAnimationFrame(() => {
      if (!mountedRef.current) return
      queueFocusRefresh()
      focusContentPrimary()
    })
  }, [focusContentPrimary, queueFocusRefresh, switchActiveTab])

  // 首次同意版权协议后（TVPactModal 卸载完成后的 commit），把焦点送进首屏内容首焦点
  useEffect(() => {
    if (!pactAccepted || !pendingFocusContentRef.current) return
    const timer = setTimeout(() => {
      if (mountedRef.current && pendingFocusContentRef.current && !isTVPactModalVisible()) {
        focusContentPrimary()
      }
    }, 120)
    return () => { clearTimeout(timer) }
  }, [focusContentPrimary, pactAccepted])
  useEffect(() => {
    const decision = resolveStartupTabAction({
      pactAccepted,
      startupTab,
      alreadyConsumedThisSession: startupTabConsumedThisSession,
    })
    if (!decision.consumeSession) return
    startupTabConsumedThisSession = true
    if (decision.targetTab && decision.targetTab !== activeTabRef.current) {
      switchActiveTab(decision.targetTab, { focusContent: true })
    } else if (pendingFocusContentRef.current) {
      focusContentPrimary()
    }
  }, [focusContentPrimary, pactAccepted, startupTab, switchActiveTab])

  // 顶栏横向聚焦 140ms 自动切页（焦点稳留顶栏不掉焦）
  const handleTopTabFocus = useCallback((tabId: string) => {
    const target = tabId as TVStartupTab
    focusedTabIdRef.current = target
    clearTabSwitchTimer()
    if (target === activeTabRef.current) return
    tabSwitchTimerRef.current = setTimeout(() => {
      tabSwitchTimerRef.current = null
      if (!mountedRef.current || focusedTabIdRef.current !== target) return
      if (!isActiveTVFocusScope(componentId) || isTVDialogActive() || isTVPactModalVisible()) return
      switchActiveTab(target, { focusContent: false })
    }, TV_TAB_FOCUS_DEBOUNCE_MS)
  }, [clearTabSwitchTimer, componentId, switchActiveTab])

  const handleTopTabBlur = useCallback((tabId: string) => {
    if (focusedTabIdRef.current === tabId) {
      focusedTabIdRef.current = null
      clearTabSwitchTimer()
    }
  }, [clearTabSwitchTimer])

  const handleTopTabPress = useCallback((pressedTabId: TVStartupTab) => {
    const action = resolveTVTopBarPressAction({
      activeTab: activeTabRef.current,
      pressedTabId,
    })
    if (action.type === 'focusContent') {
      pendingFocusContentRef.current = true
      focusContentPrimary()
      return
    }
    switchActiveTab(action.targetTab, { focusContent: true })
  }, [focusContentPrimary, switchActiveTab])

  // 防抖窗口早按 ↓ 守卫：焦点已移到目标 Tab 但未满 140ms 时按下 ↓，立刻切入并落焦新 Tab 首焦点
  useEffect(() => {
    if (!getCachedIsTV()) return
    return onTVRemoteEvent(({ eventType, eventKeyAction }) => {
      if (eventType !== 'down' || eventKeyAction !== 0) return
      if (!isActiveTVFocusScope(componentId) || isTVDialogActive() || isTVPactModalVisible()) return
      const action = resolveTVTopBarDownAction({
        activeTab: activeTabRef.current,
        focusedTabId: focusedTabIdRef.current,
      })
      if (action.type === 'flushAndFocusContent') {
        switchActiveTab(action.targetTab, { focusContent: true })
      }
    })
  }, [componentId, switchActiveTab])

  // 大厂三段式返回键：内容区 → 滚顶并回顶栏；非主 Tab 顶栏 → 回主 Tab 顶栏；主 Tab 顶栏 → 退出确认框
  const handleShellBack = useCallback((): boolean => {
    if (isTVPactModalVisible()) return true
    const isTopBarFocused = Boolean(focusedTabIdRef.current) ||
      Object.values(tabRefsMap.current).some(node => isTVTargetRefFocused(node))
    const homeTab = resolveTVStartupTab(settingState.setting['tv.startupTab'])
    const action = resolveTVShellBackAction({
      activeTab: activeTabRef.current,
      homeTab,
      isTopBarFocused,
    })

    if (action.type === 'focusTopBar') {
      clearFocusRetryTimer()
      pendingFocusContentRef.current = false
      scrollTopCallbackRef.current?.()
      const currentTabNode = tabRefsMap.current[activeTabRef.current] ?? activeTabFocus.current
      if (currentTabNode) void focusTVTargetByRef(currentTabNode)
      return true
    }

    if (action.type === 'switchHomeTab') {
      switchActiveTab(action.targetTab, { focusContent: false })
      requestAnimationFrame(() => {
        const targetTabNode = tabRefsMap.current[action.targetTab]
        if (targetTabNode) void focusTVTargetByRef(targetTabNode)
      })
      return true
    }

    showTVDialog({
      title: '退出 ZL-Music',
      message: isPlayRef.current
        ? '当前正在播放音乐，确定要退出应用吗？'
        : '确定要退出 ZL-Music 吗？',
      buttons: [
        { label: '继续使用', tone: 'dark' },
        {
          label: '退出应用',
          tone: 'primary',
          autoFocus: true,
          onPress: () => { exitApp() },
        },
      ],
    })
    return true
  }, [clearFocusRetryTimer, switchActiveTab])

  const isTV = getCachedIsTV()
  useBackHandler(useCallback(() => (isTV ? false : handleShellBack()), [handleShellBack, isTV]))
  useEffect(() => {
    if (!isTV) return
    return registerTVBack({ z: 10, componentId, handler: handleShellBack })
  }, [componentId, handleShellBack, isTV])

  // 冷启动 10 秒自动静默检查更新（v1.9.28 / v1.9.31 升级）
  useEffect(() => {
    if (!shouldRunStartupAutoUpdate({
      pactAccepted,
      autoCheckUpdate,
      alreadyCheckedThisSession: startupUpdateCheckedThisSession,
    })) return

    let cancelled = false
    let deferTimer: ReturnType<typeof setTimeout> | null = null

    const timer = setTimeout(() => {
      if (cancelled || !mountedRef.current || startupUpdateCheckedThisSession) return
      if (!settingState.setting['tv.pactAccepted'] || !settingState.setting['tv.autoCheckUpdate']) return
      if (isTVPactModalVisible() || isTVUpdateDownloading()) return

      startupUpdateCheckedThisSession = true
      void checkTVUpdate().then(result => {
        if (cancelled || !mountedRef.current || !result.hasUpdate || !result.info || isTVUpdateDownloading()) return
        const latestInfo = result.info
        if (!shouldShowAutoUpdatePrompt(latestInfo.version, settingState.setting['tv.ignoredUpdateVersion'])) return

        let tries = 0
        const presentWhenIdle = () => {
          if (cancelled || !mountedRef.current || isTVUpdateDownloading()) return
          // 不仅检查 TVDialog，也检查 isTVDialogActive()（避免在全屏歌词或二维码弹层期间叠弹）
          if (isTVDialogVisible() || isTVDialogActive() || isTVPactModalVisible()) {
            if (++tries > 10) return
            deferTimer = setTimeout(presentWhenIdle, 2000)
            return
          }
          showTVDialog({
            title: `发现新版本 v${latestInfo.version}`,
            message: buildTVUpdateDialogMessage({
              currentVersion: latestInfo.currentVersion,
              version: latestInfo.version,
              sizeBytes: latestInfo.asset.size,
              body: latestInfo.body,
              fromSettings: false,
            }),
            qrCode: {
              url: resolveTVUpdateQrUrl(latestInfo.releaseUrl),
              title: '扫码查看详细更新',
              caption: 'GitHub Releases · 项目主页',
            },
            buttons: [
              {
                label: '忽略',
                tone: 'dark',
                onPress: () => {
                  updateSetting({ 'tv.ignoredUpdateVersion': latestInfo.version })
                },
              },
              {
                label: '去更新',
                tone: 'primary',
                autoFocus: true,
                onPress: () => {
                  if (settingState.setting['tv.ignoredUpdateVersion']) {
                    updateSetting({ 'tv.ignoredUpdateVersion': '' })
                  }
                  setPendingTVUpdateAction({ info: latestInfo, autoDownload: true })
                  if (isTVSettingsScreenActive()) {
                    global.app_event.tvPendingUpdateReady()
                    return
                  }
                  requestTVMainTab('settings', { focusContent: true })
                },
              },
            ],
          })
        }
        presentWhenIdle()
      }).catch(() => { })
    }, STARTUP_UPDATE_DELAY_MS)

    return () => {
      cancelled = true
      clearTimeout(timer)
      if (deferTimer) clearTimeout(deferTimer)
    }
  }, [autoCheckUpdate, componentId, pactAccepted])

  useTVRemoteActions({
    playPause: () => {
      if (isTVPactModalVisible()) return
      if (musicInfo.id) {
        if (activeTabRef.current === 'home') togglePlay()
        pushTVPlayerScreen(componentId)
        return
      }
      switchActiveTab('search', { focusContent: true })
    },
  }, componentId)

  // 排行榜推荐源跟随排行榜页选择（09-22 老板需求）：
  // 持久化键 tv_board_source（History 页写入），未选过时回退 sources[0]（酷我）
  const [boardSource, setBoardSource] = useState<LX.OnlineSource | null>(null)
  const readBoardSource = useCallback(() => {
    void getData<LX.OnlineSource>('tv_board_source').then(saved => {
      if (saved && songlistState.sources.includes(saved)) setBoardSource(saved)
    }).catch(() => { })
  }, [])
  useEffect(() => { readBoardSource() }, [readBoardSource])
  useEffect(() => {
    if (activeTab === 'home') readBoardSource()
  }, [activeTab, readBoardSource])
  const songlistSource = boardSource ?? songlistState.sources[0]
  const sortId = songlistSource ? songlistState.sortList[songlistSource]?.[0]?.id : ''

  useEffect(() => {
    let mounted = true
    const load = async() => {
      try {
        const emptySonglistResult: Awaited<ReturnType<typeof getSonglist>> = {
          list: [],
          total: 0,
          page: 1,
          limit: 30,
          maxPage: 1,
          key: null,
          source: songlistSource ?? 'kw',
          tagId: '',
          sortId: sortId ?? '',
        }
        const songlistResult = songlistSource && sortId ? await getSonglist(songlistSource, '', sortId, 1) : emptySonglistResult
        if (!mounted) return
        setSonglists(songlistResult.list.slice(0, 12))
      } catch {
        if (!mounted) return
        setSonglists([])
      }
    }
    void load()
    return () => { mounted = false }
  }, [songlistSource, sortId])

  // 性能关键：ref 回调必须保持稳定引用，并且只在「节点真的换了」时才触发刷新。
  // P6：内容区首焦点固定是左栏播放器主按钮（由 TVHomePlayerPanel 的 onPrimaryReady 上报），
  // 不再让「右列第一张卡」去抢 syncFirst —— 两处同时上报会让冷启动首落点随机跳。
  const cardRefCallbacks = useRef<Record<string, (node: FocusNode) => void>>({})
  const notifiedCardNodes = useRef<Record<string, FocusNode>>({})

  const getCardRefCallback = (key: string) => {
    let callback = cardRefCallbacks.current[key]
    if (!callback) {
      callback = (node: FocusNode) => {
        cardRefs.current[key] = node
        if (!node) return
        const freshNode = notifiedCardNodes.current[key] !== node
        if (freshNode) notifiedCardNodes.current[key] = node
        if (freshNode) queueFocusRefresh()
      }
      cardRefCallbacks.current[key] = callback
    }
    return callback
  }
  const getActiveTabHandle = () => (activeTabFocus.current ? findNodeHandle(activeTabFocus.current) : null)
  // 顶栏最右「播放页」入口按 ← 应落到视觉紧邻的最后一个 Tab，而不是当前激活 Tab
  // （指向激活 Tab 时会横穿整条 Tab 栏，还会触发 140ms 焦点切页防抖，整页被切走）
  const getLastTabHandle = () => {
    const lastId = tabs[tabs.length - 1]?.id
    const node = lastId ? tabRefsMap.current[lastId] : null
    return node ? findNodeHandle(node) : null
  }
  const getCardHandle = (key?: string | null) => (key && cardRefs.current[key] ? findNodeHandle(cardRefs.current[key]) : null)
  // ref 回调必须保持稳定引用（每次渲染新建箭头函数会 detach/attach，进而 setState 循环）
  const bindPlayerEntryRef = useCallback((node: FocusNode) => {
    playerEntryFocus.ref.current = node as any
    const handle = node ? (findNodeHandle(node) ?? undefined) : undefined
    setPlayerEntryHandle(prev => (prev === handle ? prev : handle))
  }, [playerEntryFocus.ref])
  /**
   * 右栏「聚焦即滚动」：把焦点卡片所在的【整排】露出来。
   *
   * 卡片是 grid 的直接子节点，onLayout.y 相对 grid；grid 又在右栏 ScrollView 内容顶，
   * 所以真实位置 = 网格顶（rightGridTopRef） + 卡片 y。
   */
  const revealSonglistRow = useCallback((key: string) => {
    const scroller = contentScrollRef.current
    const box = rightCardBoxes.current[key]
    const viewport = viewportHRef.current
    if (!scroller || !box || viewport <= 0) return
    const margin = tvSize(12)
    const rowTop = rightGridTopRef.current + box.y
    const rowBottom = rowTop + box.height
    const y = scrollYRef.current
    if (rowBottom > y + viewport - margin) {
      scroller.scrollTo({ y: rowBottom - viewport + margin, animated: true })
    } else if (rowTop < y + margin) {
      scroller.scrollTo({ y: Math.max(0, rowTop - margin), animated: true })
    }
  }, [])

  // 进入二级页（播放页 / 详情页 / 歌手页 / 播放列表 / 改名页）前记住原焦点，退回主壳时原位无损恢复
  useNavigationComponentDidDisappear(componentId, useCallback(() => {
    clearTabSwitchTimer()
    const current = getActiveTVTargetRef() as FocusNode
    if (current) lastFocusedNodeBeforeLeaveRef.current = current
  }, [clearTabSwitchTimer]))

  // 从二级页返回主壳时保留当前 Tab，并按优先级恢复焦点：待落内容首焦点 > 离屏前原位焦点 > 内容首焦点
  useNavigationComponentDidAppear(componentId, useCallback(() => {
    if (activeTabRef.current === 'home') {
      readBoardSource()
    }
    queueFocusRefresh()
    if (!pactAcceptedRef.current || isTVPactModalVisible()) return
    if (pendingFocusContentRef.current) {
      focusContentPrimary()
      return
    }
    const savedNode = lastFocusedNodeBeforeLeaveRef.current
    if (!savedNode) return
    requestAnimationFrame(() => {
      if (!mountedRef.current || !isActiveTVFocusScope(componentId) || isTVDialogActive()) return
      void focusTVTargetByRef(savedNode).then(ok => {
        if (!ok && mountedRef.current && isActiveTVFocusScope(componentId) && !isTVDialogActive()) {
          const fallback = contentPrimaryNodeRef.current ?? tabRefsMap.current[activeTabRef.current]
          if (fallback) void focusTVTargetByRef(fallback)
        }
      })
    })
  }, [componentId, focusContentPrimary, queueFocusRefresh, readBoardSource]))

  const openSonglist = (songlist: ListInfoItem) => {
    pushTVDetailScreen(componentId, { type: 'songlist', id: songlist.id, source: songlist.source, title: songlist.name, subtitle: songlist.desc ?? songlist.author, songlist, from: 'home' })
  }

  const tabs = useMemo(
    () => createTVTabs(componentId, activeTab, handleTopTabPress),
    [activeTab, componentId, handleTopTabPress],
  )

  // P6 推荐页派生值
  const songlistKeyOf = (item: ListInfoItem) => `songlist_${item.source}_${item.id}`
  // 面板主按钮句柄统一来自 onPrimaryReady 上报的 contentPrimaryHandle（单一来源）
  const panelPrimaryHandle = contentPrimaryHandle
  const firstSonglistHandle = songlists.length ? (getCardHandle(songlistKeyOf(songlists[0])) ?? undefined) : undefined

  /**
   * 右栏歌单卡的卡内导航。
   *
   * - 行内左右按网格走（纯逻辑在 songlistGridFocus.ts）
   * - 行间上下按同列跨行；第一行按上 → 顶栏当前 Tab
   * - 行首按左 → 左栏播放器主按钮（显式接线，不靠几何猜）
   */
  const songlistFocusProps = (index: number) => {
    const key = songlistKeyOf(songlists[index])
    return buildGridFocusProps({
      neighbors: resolveGridNeighbors({ index, total: songlists.length, cols: songlistCols }),
      getLocalHandle: (i) => getCardHandle(songlistKeyOf(songlists[i])),
      selfHandle: getCardHandle(key),
      crossRowUp: getActiveTabHandle(),
      crossRowDown: null,
      edgeLeft: panelPrimaryHandle,
      edgeRight: null,
    })
  }

  const handlePanelTogglePlay = () => {
    if (musicInfo.id) togglePlay()
    else switchActiveTab('search', { focusContent: true })
  }
  const handleOpenPlayer = () => {
    pushTVPlayerScreen(componentId)
  }
  const handleOpenQueue = () => {
    pushTVQueueScreen(componentId)
  }
  const handleSearchSong = () => {
    switchActiveTab('search', { focusContent: true })
  }

  const handlePendingSearchConsumed = useCallback(() => {
    setPendingSearchKeyword(null)
  }, [])

  return (
    <View style={styles.screenRoot}>
      <TVAppleScaffold image={musicInfo.pic}>
        <TVTopTabs
          items={tabs}
          activeId={activeTab}
          nextFocusDown={contentPrimaryHandle ?? panelPrimaryHandle}
          activeTabRef={activeTabFocus as any}
          tabRefsMap={tabRefsMap as any}
          onActiveTabReady={queueFocusRefresh}
          onTabFocus={handleTopTabFocus}
          onTabBlur={handleTopTabBlur}
          disablePressBlur
          blockDownOnInactiveTabs
          jsPreferredActiveTab
          rightEdgeHandle={playerEntryHandle}
          trailing={(
            <TVButton
              ref={bindPlayerEntryRef as any}
              label={tvText.openPlayer}
              tone="dark"
              onPress={() => { pushTVPlayerScreen(componentId) }}
              nextFocusUp={playerEntryHandle}
              nextFocusLeft={getLastTabHandle() ?? getActiveTabHandle() ?? playerEntryHandle}
              nextFocusRight={playerEntryHandle}
              nextFocusDown={firstSonglistHandle ?? panelPrimaryHandle ?? playerEntryHandle}
            />
          )}
        />

        {activeTab === 'home' ? (
          <View style={styles.homeRow}>
            <View style={styles.homeLeft}>
              <TVHomePlayerPanel
                hasMusic={!!musicInfo.id}
                isPlay={isPlay}
                name={musicInfo.name}
                singer={musicInfo.singer}
                pic={musicInfo.pic}
                primaryRef={playFocus}
                onPrimaryReady={handlePrimaryFocusNodeChange}
                onTogglePlay={handlePanelTogglePlay}
                onOpenPlayer={handleOpenPlayer}
                onOpenQueue={handleOpenQueue}
                onSearch={handleSearchSong}
                nextFocusUp={getActiveTabHandle() ?? undefined}
                crossRightHandle={firstSonglistHandle}
              />
            </View>

            <View style={styles.homeRight}>
              <View style={styles.homeRightHeader}>
                <TVText variant="sectionTitle">{tvText.recommendSonglist}</TVText>
                <TVText variant="caption" color={palette.dimText}>
                  {songlistSource ? `${getSourceName(songlistSource)}${dot}${songlists.length} 个` : tvText.loading}
                </TVText>
              </View>
              <TVText variant="caption" color={palette.dimText} style={styles.homeRightHint}>{tvText.homeSonglistHint}</TVText>
              <ScrollView
                ref={contentScrollRef}
                showsVerticalScrollIndicator={false}
                scrollEventThrottle={16}
                style={styles.homeRightScroll}
                onScroll={event => { scrollYRef.current = event.nativeEvent.contentOffset.y }}
                onLayout={event => { viewportHRef.current = event.nativeEvent.layout.height }}
              >
                <View
                  style={styles.homeGrid}
                  onLayout={event => {
                    rightGridTopRef.current = event.nativeEvent.layout.y
                    const usableW = Math.max(0, event.nativeEvent.layout.width - 2)
                    const minCardW = tvSize(188)
                    const gap = tvSize(18)
                    const nextCols = Math.max(1, Math.floor((usableW + gap) / (minCardW + gap)))
                    const nextWidth = Math.max(120, Math.floor((usableW - gap * (nextCols - 1)) / nextCols))
                    setSonglistCols(prev => (prev === nextCols ? prev : nextCols))
                    setSonglistCardWidth(prev => (Math.abs(prev - nextWidth) <= 1 ? prev : nextWidth))
                  }}
                >
                  {songlists.map((item, index) => {
                    const key = songlistKeyOf(item)
                    return (
                      <TVPosterCard
                        key={key}
                        ref={getCardRefCallback(key) as any}
                        title={item.name}
                        subtitle={item.author || tvText.songlist}
                        meta={item.play_count ? item.play_count : tvText.openSonglist}
                        image={item.img}
                        size="medium"
                        cardWidth={songlistCardWidth}
                        tint={index % 2 ? tvColors.purple : tvColors.primary}
                        onPress={() => { openSonglist(item) }}
                        onFocus={() => { revealSonglistRow(key) }}
                        onLayout={event => {
                          const { y, height } = event.nativeEvent.layout
                          const prev = rightCardBoxes.current[key]
                          if (!prev || prev.y !== y || prev.height !== height) {
                            rightCardBoxes.current[key] = { y, height }
                          }
                        }}
                        {...songlistFocusProps(index)}
                      />
                    )
                  })}
                </View>
                <View style={styles.bottomSpace} />
              </ScrollView>
            </View>
          </View>
        ) : null}

        {/*
          性能修复（v1.9.33）：音乐馆改为「首次进入后保活」。
          原来这里是条件渲染，切走即卸载、切回整体重建——TVHistory 有 1491 行、8 个 useEffect，
          每次切过去都要重新拉榜单/歌手/分类歌单，表现为「卡住等加载」。
          现在首次进入后才挂载，之后用 display 控制显隐，来回切换秒开。
        */}
        <View style={[styles.tabKeepAlive, { display: activeTab === 'new' ? 'flex' : 'none' }]}>
          {historyMounted ? (
            <TVHistory
              componentId={componentId}
              embedded
              topTabRef={activeTabFocus}
              onPrimaryFocusNodeChange={handlePrimaryFocusNodeChange}
              onRegisterScrollTop={handleRegisterScrollTop}
            />
          ) : null}
        </View>

        {activeTab === 'mylist' ? (
          <TVMyList
            componentId={componentId}
            embedded
            topTabRef={activeTabFocus}
            onPrimaryFocusNodeChange={handlePrimaryFocusNodeChange}
            onRegisterScrollTop={handleRegisterScrollTop}
          />
        ) : null}

        {/*
          性能修复（v1.9.33）：搜索页同样改为「首次进入后保活」。
          TVSearch 有 2216 行、大量 useState/useEffect，原来切走即卸载、切回整体重建，
          每次切到搜索都有一段明显卡顿。现在首次进入后挂载，之后 display 控制显隐。
        */}
        <View style={[styles.tabKeepAlive, { display: activeTab === 'search' ? 'flex' : 'none' }]}>
          {searchMounted ? (
            <TVSearch
              componentId={componentId}
              embedded
              topTabRef={activeTabFocus}
              onPrimaryFocusNodeChange={handlePrimaryFocusNodeChange}
              onRegisterScrollTop={handleRegisterScrollTop}
              pendingSearchKeyword={pendingSearchKeyword}
              onPendingSearchKeywordConsumed={handlePendingSearchConsumed}
            />
          ) : null}
        </View>

        {activeTab === 'preferences' ? (
          <TVPreferences
            componentId={componentId}
            embedded
            topTabRef={activeTabFocus}
            onPrimaryFocusNodeChange={handlePrimaryFocusNodeChange}
            onRegisterScrollTop={handleRegisterScrollTop}
          />
        ) : null}

        {activeTab === 'settings' ? (
          <TVSettings
            componentId={componentId}
            embedded
            topTabRef={activeTabFocus}
            onPrimaryFocusNodeChange={handlePrimaryFocusNodeChange}
            onRegisterScrollTop={handleRegisterScrollTop}
          />
        ) : null}

        {/* 版本构建标记（仅在推荐主页展示，避免遮挡其他页右下角控件） */}
        {activeTab === 'home' ? (
          <View style={styles.buildMark} pointerEvents="none">
            <TVText variant="caption" color={palette.dimText}>{`v${BUILD_VERSION} · ${BUILD_CODE}`}</TVText>
          </View>
        ) : null}
      </TVAppleScaffold>
      <TVPactModal visible={shouldShowTVPactModal(pactAccepted)} onAccept={handleAcceptPact} />
    </View>
  )
}

const styles: Record<string, ViewStyle | any> = {
  screenRoot: { flex: 1 },
  // P6 推荐页：左播放器 38% / 右歌单 62%
  homeRow: { flex: 1, flexDirection: 'row', gap: tvSize(22) },
  homeLeft: { width: '38%', minWidth: tvSize(260) },
  homeRight: { flex: 1, minWidth: 0 },
  homeRightHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: tvSize(12) },
  homeRightHint: { marginTop: tvSize(6), marginBottom: tvSize(12) },
  homeRightScroll: { flex: 1 },
  homeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: tvSize(18) },
  // 保活容器：占满内容区，靠 display 而不是条件渲染控制显隐
  tabKeepAlive: { flex: 1 },
  bottomSpace: { height: 60 },
  buildMark: { position: 'absolute', right: tvSize(10), bottom: tvSize(6) },
}

export default memo(TVHome)
