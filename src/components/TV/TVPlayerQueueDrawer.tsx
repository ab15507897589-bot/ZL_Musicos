import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, Pressable, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { onTVRemoteEvent, setImePassthrough } from '@/utils/nativeModules/utils'
import { isActiveTVFocusScope, setTVDialogActive } from './tvFocusManager'
import { registerTVBack } from './tvBackManager'
import { isTVDialogVisible } from './TVDialog'
import { isTVPactModalVisible } from './TVPactModal'
import TVText from './TVText'
import { tvFont, tvSize } from '@/theme/tv'
import { useTVTheme } from '@/theme/tvTheme'
import { getMusicSubtitle, getSourceName } from '@/screens/TV/utils'
import {
  createQueueFocusState,
  moveQueueFocus,
  needsScrollToRow,
  reconcileQueueFocus,
  resolveInitialQueueRow,
  type QueueFocusState,
} from './tvQueueFocusLogic'

interface Props {
  visible: boolean
  componentId: string
  queue: LX.Music.MusicInfo[]
  currentMusicId?: string | null
  playModeLabel: string
  queueSourceName?: string | null
  onPlayIndex: (index: number) => void
  onManageItem: (item: LX.Music.MusicInfo, index: number) => void
  onSaveAll: () => void
  onClearAll: () => void
  onClose: () => void
}

const ROW_HEIGHT = tvSize(64)
const ROW_GAP = tvSize(6)
const ROW_STRIDE = ROW_HEIGHT + ROW_GAP
const LONG_PRESS_FALLBACK_MS = 550
/** 焦点行落点（0~1）：初始定位与跨屏跳转用，逐帧跟随交给原生焦点 */
const VIEW_POSITION = 0.42

/**
 * 播放页右侧毛玻璃「播放列表」抽屉。
 *
 * P7-b（v1.9.35）重写：**选中行与滚动彻底解耦**。
 *
 * 上一版（P4-d）在 JS 里维护 rowIdx + predictedYRef，用 rAF 合帧算 42% 锚点 offset，
 * 再 scrollToOffset(animated:false) 去追——它和系统焦点滚动是两条独立路径，
 * 慢按还能凑上，快按/长按立刻互相打架：光标跳、列表追、到底卡住。
 *
 * 现在：
 * - 选中行只由 tvQueueFocusLogic 的纯函数决定（一次按键一行，不做加速）；
 * - 滚动只在「选中行快出可见区」时触发一次 scrollToIndex({viewPosition})，
 *   由 FlatList/原生测量决定落点，JS 不预测像素；
 * - 行组件 memo + 稳定回调，移动一行只重绘新旧两行；
 * - 长按 OK 的管理菜单、OK 秒切歌、返回键关闭等既有语义全部保留。
 */
const TVPlayerQueueDrawer = ({
  visible,
  componentId,
  queue,
  currentMusicId,
  playModeLabel,
  queueSourceName,
  onPlayIndex,
  onManageItem,
  onSaveAll,
  onClearAll,
  onClose,
}: Props) => {
  const palette = useTVTheme()
  const [focus, setFocus] = useState<QueueFocusState>(() => createQueueFocusState(queue.length, 0))
  const focusRef = useRef(focus)
  focusRef.current = focus

  const queueRef = useRef(queue)
  queueRef.current = queue
  const currentIdRef = useRef(currentMusicId)
  currentIdRef.current = currentMusicId

  const callbacksRef = useRef({ onPlayIndex, onManageItem, onSaveAll, onClearAll, onClose })
  callbacksRef.current = { onPlayIndex, onManageItem, onSaveAll, onClearAll, onClose }

  const listRef = useRef<FlatList<LX.Music.MusicInfo>>(null)
  const openedAtRef = useRef(0)
  /** 已请求滚动的行，避免同一行重复触达 */
  const lastScrolledRowRef = useRef(-1)
  const hasItems = queue.length > 0

  /**
   * 只负责「要不要滚」，不负责落点。
   *
   * 与 P4-d 的差别：上一版在这里手算 rowCenter / maxOffset / padding 夹紧；
   * 现在直接交给 FlatList 的 viewPosition，由原生按真实测量定位。
   */
  const ensureRowVisible = useCallback((row: number) => {
    const total = queueRef.current.length
    if (total <= 0) return
    if (row < 0 || row >= total) return
    if (lastScrolledRowRef.current === row) return
    lastScrolledRowRef.current = row
    try {
      listRef.current?.scrollToIndex({ index: row, viewPosition: VIEW_POSITION, animated: true })
    } catch {
      // getItemLayout 已提供，理论上不会失败；真失败就保持原位，不重试
    }
  }, [])

  /** 应用一次状态变更（同一对象说明没变，不 setState） */
  const applyFocus = useCallback((next: QueueFocusState, changed: boolean) => {
    if (!changed) return
    focusRef.current = next
    setFocus(next)
    if (next.zone === 'list') ensureRowVisible(next.row)
  }, [ensureRowVisible])

  // 队列长度变化：收口选中行（删除/清空/新增都会走到这里）
  useEffect(() => {
    if (!visible) return
    const move = reconcileQueueFocus(focusRef.current, queue.length, true)
    if (move.changed) {
      focusRef.current = move.next
      setFocus(move.next)
    }
    lastScrolledRowRef.current = -1
  }, [queue.length, visible])

  // 打开抽屉：定位并聚焦正在播放那首
  useEffect(() => {
    if (!visible) return
    setImePassthrough(false)
    setTVDialogActive(true)
    openedAtRef.current = Date.now()

    const list = queueRef.current
    const initialRow = resolveInitialQueueRow(list.map(item => item.id), currentIdRef.current)
    const initial = createQueueFocusState(list.length, initialRow)
    focusRef.current = initial
    setFocus(initial)
    lastScrolledRowRef.current = -1
    if (list.length > 0) {
      // 首帧布局完成后滚一次（viewPosition 同样交给原生）
      requestAnimationFrame(() => {
        ensureRowVisible(initialRow)
      })
    }

    let longTimer: ReturnType<typeof setTimeout> | null = null
    let longFired = false
    let selectDownInside = false
    const clearLongTimer = () => {
      if (longTimer) {
        clearTimeout(longTimer)
        longTimer = null
      }
    }

    const triggerManageCurrent = () => {
      const state = focusRef.current
      if (state.zone !== 'list') return
      const item = queueRef.current[state.row]
      if (item) callbacksRef.current.onManageItem(item, state.row)
    }

    const unsub = onTVRemoteEvent(({ eventType, eventKeyAction, repeatCount }) => {
      if (!isActiveTVFocusScope(componentId) || isTVDialogVisible() || isTVPactModalVisible()) {
        clearLongTimer()
        selectDownInside = false
        return
      }

      if (eventType === 'select') {
        if (Date.now() - openedAtRef.current < 350) return
        const state = focusRef.current
        const onSongRow = state.zone === 'list' && !!queueRef.current[state.row]

        if (eventKeyAction === 0 && repeatCount === 0) {
          selectDownInside = true
          longFired = false
          clearLongTimer()
          if (!onSongRow) {
            // 操作区按钮：按下即触发，不等松键（有明确视觉层，无需防误触）
            selectDownInside = false
            if (state.zone === 'actions' && queueRef.current.length > 0) {
              if (state.action === 0) callbacksRef.current.onSaveAll()
              else callbacksRef.current.onClearAll()
            }
            return
          }
          longTimer = setTimeout(() => {
            longTimer = null
            if (!selectDownInside || longFired) return
            if (!isActiveTVFocusScope(componentId) || isTVDialogVisible() || isTVPactModalVisible()) {
              selectDownInside = false
              return
            }
            longFired = true
            selectDownInside = false
            triggerManageCurrent()
          }, LONG_PRESS_FALLBACK_MS)
          return
        }
        if (eventKeyAction === 0 && repeatCount > 0 && onSongRow && selectDownInside && !longFired) {
          // 固件不连发 repeat 时的兜底：长按判定
          clearLongTimer()
          longFired = true
          selectDownInside = false
          triggerManageCurrent()
          return
        }
        if (eventKeyAction === 1) {
          clearLongTimer()
          const matched = selectDownInside
          selectDownInside = false
          if (longFired || !matched) return
          if (onSongRow) callbacksRef.current.onPlayIndex(state.row)
        }
        return
      }

      if (eventKeyAction !== 0) return

      if (eventType === 'up' || eventType === 'down' || eventType === 'left' || eventType === 'right') {
        clearLongTimer()
        selectDownInside = false
        const move = moveQueueFocus(focusRef.current, eventType, queueRef.current.length, true)
        applyFocus(move.next, move.changed)
      }
    })

    const unregisterBack = registerTVBack({
      z: 240,
      componentId,
      handler: () => {
        if (isTVDialogVisible() || isTVPactModalVisible()) return false
        callbacksRef.current.onClose()
        return true
      },
    })

    return () => {
      clearLongTimer()
      setTVDialogActive(false)
      unsub()
      unregisterBack()
    }
  }, [applyFocus, componentId, ensureRowVisible, visible])

  const selectedRow = focus.zone === 'list' ? focus.row : -1
  const currentKey = currentMusicId ?? ''

  // 行渲染：依赖只有「选中行 / 当前播放 / 色板」三个稳定值。
  // P4-d 里 extraData 是拼接字符串、依赖还包含 zone，导致每次都全量重绘。
  const renderQueueRow = useCallback(({ item, index }: { item: LX.Music.MusicInfo, index: number }) => {
    const focused = index === selectedRow
    const isPlaying = !!currentKey && item.id === currentKey
    const titleColor = focused
      ? palette.focusSurfaceText
      : (isPlaying ? palette.accentText : palette.text)
    const subColor = focused ? palette.focusSurfaceSubtext : palette.subtext
    const metaColor = focused
      ? palette.focusSurfaceSubtext
      : (isPlaying ? palette.accentText : palette.dimText)
    return (
      <Pressable
        onPress={() => { callbacksRef.current.onPlayIndex(index) }}
        onLongPress={() => { callbacksRef.current.onManageItem(item, index) }}
        style={[
          styles.row,
          { backgroundColor: palette.cardBg, borderColor: 'transparent' },
          isPlaying ? { backgroundColor: palette.accentBg, borderColor: palette.accentBorder } : null,
          focused ? { backgroundColor: palette.focusSurfaceBg, borderColor: palette.focusSurfaceBorder } : null,
        ]}
      >
        <View style={styles.indexCol}>
          <Text
            style={[
              styles.indexText,
              { color: focused ? palette.focusSurfaceAccent : (isPlaying ? palette.accentText : palette.dimText) },
              isPlaying || focused ? styles.indexTextBold : null,
            ]}
            numberOfLines={1}
          >
            {isPlaying ? '▶' : String(index + 1).padStart(2, '0')}
          </Text>
        </View>
        <View style={styles.infoCol}>
          <TVText
            variant="body"
            color={titleColor}
            style={[styles.songTitle, isPlaying || focused ? styles.songTitleBold : null]}
            numberOfLines={1}
          >
            {item.name || '未知歌曲'}
          </TVText>
          <TVText variant="caption" color={subColor} style={styles.songSub} numberOfLines={1}>
            {getMusicSubtitle(item)}
          </TVText>
        </View>
        <Text style={[styles.metaText, { color: metaColor }]} numberOfLines={1}>
          {isPlaying ? '播放中' : (item.interval ? item.interval : getSourceName(item.source))}
        </Text>
      </Pressable>
    )
  }, [selectedRow, currentKey, palette])

  const keyExtractor = useCallback((item: LX.Music.MusicInfo, index: number) => `${item.id}_${index}`, [])
  const getItemLayout = useCallback((_: unknown, index: number) => ({ length: ROW_STRIDE, offset: ROW_STRIDE * index, index }), [])

  /**
   * 只有「选中行 / 当前播放」进 extraData。
   * 行外观依赖色板，但 palette 引用已被 getTVPalette 缓存成常量，
   * 换主题时 renderQueueRow 身份变化本身就会触发重绘，不需要把 palette 塞进 extraData。
   */
  const extraData = useMemo(() => `${selectedRow}_${currentKey}`, [selectedRow, currentKey])

  if (!visible) return null

  const subtitle = `${queueSourceName ? `来自「${queueSourceName}」 · ` : ''}${playModeLabel}`
  const actionFocused = focus.zone === 'actions'

  return (
    <View style={styles.root}>
      <Pressable
        focusable={false}
        onPress={onClose}
        style={[styles.scrim, { backgroundColor: palette.isLight ? 'rgba(15,23,42,0.34)' : 'rgba(2,4,10,0.52)' }]}
      />
      <View
        style={[
          styles.sheet,
          {
            backgroundColor: palette.modalCardBg,
            borderLeftColor: palette.border,
          },
        ]}
      >
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <TVText variant="sectionTitle" style={styles.title}>播放列表</TVText>
            <View style={[styles.countPill, { backgroundColor: palette.accentBg, borderColor: palette.accentBorder }]}>
              <Text style={[styles.countText, { color: palette.accentText }]}>{queue.length} 首</Text>
            </View>
          </View>
          <TVText variant="caption" color={palette.subtext} numberOfLines={1}>{subtitle}</TVText>
          <TVText variant="caption" color={palette.dimText} style={styles.hint} numberOfLines={1}>
            OK 立即切歌 · 长按 OK 管理 · 返回键关闭
          </TVText>
        </View>

        {hasItems ? (
          <View style={styles.actionRow}>
            <Pressable
              onPress={onSaveAll}
              style={[
                styles.actionBtn,
                { backgroundColor: palette.pillBg, borderColor: palette.border },
                actionFocused && focus.action === 0
                  ? [styles.actionBtnFocused, { backgroundColor: palette.focusBg, borderColor: palette.focusBorder }]
                  : null,
              ]}
            >
              <Text
                style={[
                  styles.actionText,
                  { color: actionFocused && focus.action === 0 ? palette.focusText : palette.text },
                  actionFocused && focus.action === 0 ? styles.actionTextFocused : null,
                ]}
                numberOfLines={1}
              >
                全部加入歌单
              </Text>
            </Pressable>
            <Pressable
              onPress={onClearAll}
              style={[
                styles.actionBtn,
                { backgroundColor: palette.dangerBg, borderColor: palette.dangerBorder },
                actionFocused && focus.action === 1
                  ? [styles.actionBtnFocused, { backgroundColor: palette.focusDangerBg, borderColor: palette.focusBorder }]
                  : null,
              ]}
            >
              <Text
                style={[
                  styles.actionText,
                  { color: actionFocused && focus.action === 1 ? '#FFFFFF' : palette.dangerText },
                  actionFocused && focus.action === 1 ? styles.actionTextFocused : null,
                ]}
                numberOfLines={1}
              >
                清空列表
              </Text>
            </Pressable>
          </View>
        ) : null}

        <View style={[styles.divider, { backgroundColor: palette.line }]} />

        <View style={styles.listWrap}>
          <FlatList
            ref={listRef}
            data={queue}
            keyExtractor={keyExtractor}
            getItemLayout={getItemLayout}
            showsVerticalScrollIndicator={queue.length > 7}
            // 行高固定且有 getItemLayout，FlatList 自己就能算准位置；
            // 这里不再监听 onScroll 做位置预测（P4-d 的 predictedYRef 已删）。
            extraData={extraData}
            removeClippedSubviews
            initialNumToRender={12}
            maxToRenderPerBatch={8}
            windowSize={9}
            updateCellsBatchingPeriod={32}
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={(
              <View style={styles.emptyBox}>
                <TVText variant="body" color={palette.subtext}>当前播放列表为空</TVText>
                <TVText variant="caption" color={palette.dimText}>去推荐、音乐馆或搜索页挑首歌开始播放吧</TVText>
              </View>
            )}
            renderItem={renderQueueRow}
          />
        </View>
      </View>
    </View>
  )
}

const styles: Record<string, ViewStyle | TextStyle> = {
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    zIndex: 820,
    // 必须高于 Player.tsx 封面 coverWrap(elevation=28)，且严格低于 TVDialog(48) 与 TVPactModal(60)
    elevation: 36,
  },
  scrim: {
    flex: 1,
  },
  sheet: {
    width: tvSize(520),
    maxWidth: '48%',
    height: '100%',
    borderLeftWidth: 1,
    paddingTop: tvSize(28),
    paddingBottom: tvSize(22),
    paddingHorizontal: tvSize(24),
  },
  header: {
    gap: tvSize(5),
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tvSize(12),
  },
  title: {
    fontSize: tvFont(28),
    lineHeight: tvFont(34),
  },
  countPill: {
    paddingHorizontal: tvSize(12),
    paddingVertical: tvSize(4),
    borderRadius: 999,
    borderWidth: 1,
  },
  countText: {
    fontSize: tvFont(13),
    fontWeight: '800',
  },
  hint: {
    fontSize: tvFont(13),
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tvSize(10),
    marginTop: tvSize(14),
  },
  actionBtn: {
    flex: 1,
    minHeight: tvSize(42),
    paddingHorizontal: tvSize(14),
    paddingVertical: tvSize(8),
    borderRadius: tvSize(14),
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnFocused: {
    transform: [{ scale: 1.03 }],
  },
  actionText: {
    fontSize: tvFont(15),
    fontWeight: '700',
  },
  actionTextFocused: {
    fontWeight: '900',
  },
  divider: {
    height: 1,
    marginTop: tvSize(14),
    marginBottom: tvSize(10),
  },
  listWrap: {
    flex: 1,
    minHeight: 0,
  },
  listContent: {
    paddingVertical: tvSize(2),
    // P4-d 曾在这里动态加「底部留白让末行也能停锚点位」；
    // 现在滚动交给 viewPosition，末行由 FlatList 自己夹紧，不需要人造留白。
    paddingBottom: tvSize(18),
  },
  emptyBox: {
    paddingVertical: tvSize(64),
    alignItems: 'center',
    justifyContent: 'center',
    gap: tvSize(8),
  },
  row: {
    height: ROW_HEIGHT,
    marginBottom: ROW_GAP,
    flexDirection: 'row',
    alignItems: 'center',
    gap: tvSize(12),
    paddingHorizontal: tvSize(14),
    borderRadius: tvSize(14),
    borderWidth: 2,
  },
  indexCol: {
    width: tvSize(28),
    alignItems: 'center',
    justifyContent: 'center',
  },
  indexText: {
    fontSize: tvFont(14),
    fontWeight: '700',
  },
  indexTextBold: {
    fontWeight: '900',
  },
  infoCol: {
    flex: 1,
    minWidth: 0,
    gap: tvSize(2),
  },
  songTitle: {
    fontSize: tvFont(17),
    lineHeight: tvFont(22),
  },
  songTitleBold: {
    fontWeight: '800',
  },
  songSub: {
    fontSize: tvFont(13),
    lineHeight: tvFont(18),
  },
  metaText: {
    fontSize: tvFont(13),
    fontWeight: '700',
    flexShrink: 0,
  },
}

export default memo(TVPlayerQueueDrawer)
