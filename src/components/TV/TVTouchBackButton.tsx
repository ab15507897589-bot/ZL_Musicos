import { memo, useRef } from 'react'
import { Pressable, type TextStyle, type ViewStyle } from 'react-native'
import TVText from './TVText'
import { useSettingValue } from '@/store/setting/hook'
import { pop } from '@/navigation'
import { tvFont, tvSize } from '@/theme/tv'
import { useTVTheme } from '@/theme/tvTheme'

interface Props {
  componentId: string
  /** 浅色主题样式（如播放页白底黑字模式） */
  light?: boolean
  /** 自定义点击行为（例如播放页全屏歌词时优先退全屏，再退页） */
  onPress?: () => void
  style?: ViewStyle | ViewStyle[]
}

/**
 * 触屏辅助返回按钮（Issue #18：平板 / 车机无遥控器返回键时使用）。
 *
 * 刻意直接使用原生 Pressable 而非 Focusable：不注册进自研 TV 焦点引擎，
 * 确保开启后不会抢占或打乱遥控器方向键焦点链路，纯触屏点击零干扰。
 */
const TVTouchBackButton = ({ componentId, light = false, onPress, style }: Props) => {
  const showBack = useSettingValue('tv.showTouchBackButton')
  const palette = useTVTheme()
  const poppingRef = useRef(false)
  if (!showBack) return null

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="返回上一页"
      focusable={false}
      onPress={() => {
        if (onPress) {
          onPress()
          return
        }
        if (poppingRef.current) return
        poppingRef.current = true
        void pop(componentId).catch(() => { }).finally(() => { poppingRef.current = false })
      }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: light ? palette.pillBg : palette.modalCardBg, borderColor: palette.border },
        pressed ? { backgroundColor: light ? palette.subtleBg : palette.glassAccent } : null,
        style,
      ]}
    >
      <TVText
        variant="body"
        numberOfLines={1}
        allowFontScaling={false}
        style={[styles.label, { color: palette.text }]}
      >
        ← 返回
      </TVText>
    </Pressable>
  )
}

const styles: Record<string, ViewStyle | TextStyle> = {
  button: {
    minHeight: tvSize(42),
    paddingHorizontal: tvSize(15),
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  label: {
    fontSize: tvFont(16),
    fontWeight: '800',
  },
}

export default memo(TVTouchBackButton)
