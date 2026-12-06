import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Animated, Easing, Image, Pressable, Text, View, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native'
import { onTVRemoteEvent, setImePassthrough } from '@/utils/nativeModules/utils'
import { registerTVBack } from './tvBackManager'
import { isActiveTVFocusScope, setTVDialogActive } from './tvFocusManager'
import { isTVDialogVisible } from './TVDialog'
import { isTVPactModalVisible } from './TVPactModal'
import TVText from './TVText'
import { tvFont, tvSize } from '@/theme/tv'
import { useTVTheme } from '@/theme/tvTheme'

export interface TVTopSheetAction {
  id: string
  label: string
  onPress: () => void
  disabled?: boolean
}

interface Props {
  visible: boolean
  componentId: string
  /** 封面 */
  cover?: string | null
  title: string
  subtitle?: string
  /** 底部操作按钮（查看歌手 / 查看专辑 …） */
  actions: TVTopSheetAction[]
  onClose: () => void
}

const AUTO_HIDE_MS = 5000

/**
 * 播放页顶部信息浮层（P5）。
 *
 * 交互：控制栏已显示时按 ↑ 弹出，顶部滑入。
 * - ← / → 切换操作按钮，OK 触发，↑ 收回浮层，返回键关闭
 * - 5 秒无操作自动收起（避免挡住歌词）
 * - 打开时通过 setTVDialogActive 隔离底层按键，防止串键误触暂停
 */
const TVTopInfoSheet = ({ visible, componentId, cover, title, subtitle, actions, onClose }: Props) => {
  const palette = useTVTheme()
  const [focusIdx, setFocusIdx] = useState(0)
  const focusIdxRef = useRef(0)
  const actionsRef = useRef(actions)
  actionsRef.current = actions
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const slide = useRef(new Animated.Value(0)).current
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }, [])

  const resetHideTimer = useCallback(() => {
    clearHideTimer()
    hideTimerRef.current = setTimeout(() => {
      hideTimerRef.current = null
      onCloseRef.current()
    }, AUTO_HIDE_MS)
  }, [clearHideTimer])

  // 滑入/滑出
  useEffect(() => {
    Animated.timing(slide, {
      toValue: visible ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }, [slide, visible])

  useEffect(() => {
    if (!visible) {
      clearHideTimer()
      return
    }
    setImePassthrough(false)
    setTVDialogActive(true)
    const initialIdx = Math.max(0, actionsRef.current.findIndex(a => !a.disabled))
    focusIdxRef.current = initialIdx
    setFocusIdx(initialIdx)
    resetHideTimer()

    const unsub = onTVRemoteEvent(({ eventType, eventKeyAction, repeatCount }) => {
      if (!isActiveTVFocusScope(componentId) || isTVDialogVisible() || isTVPactModalVisible()) return
      if (repeatCount > 0) return
      if (eventKeyAction !== 0) return
      resetHideTimer()

      const list = actionsRef.current
      if (eventType === 'left' || eventType === 'right') {
        if (!list.length) return
        const delta = eventType === 'right' ? 1 : -1
        const next = Math.min(list.length - 1, Math.max(0, focusIdxRef.current + delta))
        if (next !== focusIdxRef.current) {
          focusIdxRef.current = next
          setFocusIdx(next)
        }
        return
      }
      if (eventType === 'up') {
        onCloseRef.current()
        return
      }
      if (eventType === 'select') {
        const action = list[focusIdxRef.current]
        if (action && !action.disabled) action.onPress()
      }
    })

    const unregisterBack = registerTVBack({
      z: 250,
      componentId,
      handler: () => {
        if (isTVDialogVisible() || isTVPactModalVisible()) return false
        onCloseRef.current()
        return true
      },
    })

    return () => {
      clearHideTimer()
      setTVDialogActive(false)
      unsub()
      unregisterBack()
    }
  }, [clearHideTimer, componentId, resetHideTimer, visible])

  if (!visible) return null

  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [-tvSize(160), 0] })
  const opacity = slide

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.root,
        { transform: [{ translateY }], opacity },
      ]}
    >
      <View style={[styles.card, { backgroundColor: palette.modalCardBg, borderColor: palette.border }]}>
        <View style={styles.hero}>
          <View style={[styles.coverFrame, { backgroundColor: palette.coverSurface, borderColor: palette.coverFrame }]}>
            {cover
              ? <Image source={{ uri: cover }} resizeMode="cover" style={styles.cover as ImageStyle} />
              : <TVText variant="cardTitle" color={palette.dimText}>♪</TVText>}
          </View>
          <View style={styles.copy}>
            <TVText variant="cardTitle" color={palette.text} numberOfLines={1}>{title}</TVText>
            {subtitle
              ? <TVText variant="caption" color={palette.subtext} numberOfLines={1}>{subtitle}</TVText>
              : null}
          </View>
        </View>

        {actions.length ? (
          <View style={styles.actionRow}>
            {actions.map((action, idx) => {
              const focused = idx === focusIdx
              return (
                <Pressable
                  key={action.id}
                  focusable={false}
                  onPress={action.onPress}
                  style={[
                    styles.actionBtn,
                    {
                      backgroundColor: focused ? palette.accentBg : palette.pillBg,
                      borderColor: focused ? palette.accent : palette.border,
                      opacity: action.disabled ? 0.45 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.actionText,
                      { color: focused ? palette.accentText : palette.text },
                      focused ? styles.actionTextFocused : null,
                    ]}
                    numberOfLines={1}
                  >
                    {action.label}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        ) : null}

        <TVText variant="caption" color={palette.dimText} style={styles.hint} numberOfLines={1}>
          ← / → 切换 · OK 进入 · ↑ / 返回键收起
        </TVText>
      </View>
    </Animated.View>
  )
}

const styles: Record<string, ViewStyle | TextStyle> = {
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 900,
    elevation: 40,
    alignItems: 'center',
  },
  card: {
    marginTop: tvSize(18),
    width: '76%',
    maxWidth: tvSize(880),
    borderRadius: tvSize(20),
    borderWidth: 1,
    paddingHorizontal: tvSize(22),
    paddingVertical: tvSize(16),
    gap: tvSize(12),
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tvSize(14),
  },
  coverFrame: {
    width: tvSize(56),
    height: tvSize(56),
    borderRadius: tvSize(10),
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  cover: {
    width: '100%',
    height: '100%',
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: tvSize(3),
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tvSize(10),
  },
  actionBtn: {
    minHeight: tvSize(40),
    paddingHorizontal: tvSize(18),
    borderRadius: tvSize(12),
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    fontSize: tvFont(15),
    fontWeight: '700',
  },
  actionTextFocused: {
    fontWeight: '900',
  },
  hint: {
    fontSize: tvFont(12),
  },
}

export default memo(TVTopInfoSheet)
