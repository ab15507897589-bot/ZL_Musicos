import { forwardRef, memo, type ComponentProps } from 'react'
import { Text, type TextStyle, type ViewStyle } from 'react-native'
import Focusable from './Focusable'
import { Icon } from '@/components/common/Icon'
import { useTVTheme } from '@/theme/tvTheme'

interface Props extends Omit<ComponentProps<typeof Focusable>, 'children'> {
  label: string
  iconName?: ComponentProps<typeof Icon>['name']
  primary?: boolean
  light?: boolean
  size?: number
  style?: ViewStyle | ViewStyle[]
  textStyle?: TextStyle | TextStyle[]
  iconStyle?: TextStyle | TextStyle[]
}

/**
 * 播放页控制栏圆钮。
 *
 * P7-c（v1.9.35）：颜色全部改由主题色板驱动。
 * 旧实现把常规/主按钮/焦点态 20 处色值硬编码成蓝色系（#007AFF / #4DA3FF / #0B101B），
 * 换「随身听（绿）」时只有文字变绿，圆钮还是蓝的——这是「主题改了但看不出」的第二个主因。
 */
const TVRoundControl = forwardRef<any, Props>(({ label, iconName, primary, light = false, size = 64, style, textStyle, iconStyle, ...props }, ref) => {
  const palette = useTVTheme()
  const isLight = light || palette.isLight

  const baseStyle: ViewStyle = primary
    ? {
        backgroundColor: palette.controlPrimaryBg,
        borderColor: palette.controlPrimaryBorder
      }
    : {
        backgroundColor: palette.controlBg,
        borderColor: palette.controlBorder
      }

  /**
   * 焦点态配色。
   *
   * P7-d 修复：上一版 primary 焦点态用 focusSurfaceBg + focusSurfaceBorder，
   * 两者都是「提亮后的近白」，于是随身听主题下光标停在播放键时**整圈变白**
   * （用户反馈「绿色光标停在播放按键时，整个按键呈全白色圈圈」）。
   *
   * 现在 primary 焦点态走 accent 系：accentBg 底 + accent 边框 + accent 图标，
   * 既明显是主题色，又能看出「当前焦点在这里」。
   */
  const focusStyle: ViewStyle = primary
    ? {
        backgroundColor: palette.accentBg,
        borderColor: palette.accent,
        borderWidth: 3,
        transform: [{ scale: 1.08 }]
      }
    : {
        backgroundColor: palette.focusBg,
        borderColor: palette.focusBorder,
        transform: [{ scale: 1.08 }]
      }

  // 图标色：主按钮聚焦时用 accent 文字色（在 accentBg 上可读），常规钮用主题正文色
  const iconColor = (focused: boolean): string => {
    if (primary) return focused ? palette.accentText : palette.focusText
    return focused ? palette.focusText : palette.controlIcon
  }

  return (
    <Focusable
      ref={ref}
      style={[
        styles.root,
        { width: size, height: size, borderRadius: size / 2 },
        baseStyle,
        style,
      ]}
      focusStyle={focusStyle}
      {...props}
    >
      {focused => {
        const color = iconColor(focused)
        return iconName
          ? (
              <Icon
                name={iconName}
                rawSize={Math.round(size * (primary ? 0.42 : 0.46))}
                color={color}
                style={[styles.icon, { width: size, height: size, lineHeight: size }, iconStyle]}
              />
            )
          : (
              <Text
                style={[
                  styles.text,
                  {
                    width: size,
                    height: size,
                    lineHeight: size,
                    fontSize: Math.round(size * (primary ? 0.44 : 0.48)),
                    color,
                  },
                  textStyle,
                ]}
                numberOfLines={1}
                allowFontScaling={false}
              >
                {label}
              </Text>
            )
      }}
    </Focusable>
  )
})

const styles: Record<string, ViewStyle | TextStyle> = {
  root: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  text: {
    fontWeight: '900',
    includeFontPadding: false,
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  icon: {
    includeFontPadding: false,
    textAlign: 'center',
    textAlignVertical: 'center',
  },
}

export default memo(TVRoundControl)
