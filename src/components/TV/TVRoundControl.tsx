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

  const focusStyle: ViewStyle = primary
    ? {
        backgroundColor: isLight ? palette.focusSurfaceBg : palette.focusBg,
        borderColor: palette.focusSurfaceBorder,
        borderWidth: 3,
        transform: [{ scale: 1.08 }]
      }
    : {
        backgroundColor: palette.focusBg,
        borderColor: palette.focusBorder,
        transform: [{ scale: 1.08 }]
      }

  // 图标色：主按钮未聚焦时用 accent 上的可读色，常规钮用主题正文色
  const iconColor = (focused: boolean): string => {
    if (primary) {
      if (focused) return palette.focusText
      return isLight ? palette.focusText : palette.focusText
    }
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
