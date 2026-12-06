import { memo, type PropsWithChildren } from 'react'
import { ImageBackground, View, type ViewStyle } from 'react-native'
import { defaultHeaders } from '@/components/common/Image'
import { tvTokens } from '@/theme/tv'
import { useTVTheme } from '@/theme/tvTheme'
import { useTVScale } from './useTVScale'
import { TVDialogHost } from './TVDialog'
import TVFadeOverlay from './TVFadeOverlay'

/** #RRGGBB 或 rgba(...) → 带目标透明度的 rgba；解析失败回退纯色 */
const withAlpha = (color: string, alpha: number): string => {
  const hex = color.trim()
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex)
  if (m) {
    const n = parseInt(m[1], 16)
    const r = (n >> 16) & 255
    const g = (n >> 8) & 255
    const b = n & 255
    return `rgba(${r},${g},${b},${alpha})`
  }
  // 已经是 rgba() 时替换 alpha
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(hex)
  if (rgba) return `rgba(${rgba[1]},${rgba[2]},${rgba[3]},${alpha})`
  return hex
}

interface Props {
  image?: string | null
  immersive?: boolean
  themeMode?: 'dark' | 'light'
  style?: ViewStyle | ViewStyle[]
  contentStyle?: ViewStyle | ViewStyle[]
}

const TVAppleScaffold = ({ image, immersive, themeMode, style, contentStyle, children }: PropsWithChildren<Props>) => {
  const { isUhd, s } = useTVScale()
  const palette = useTVTheme()
  const isLight = themeMode ? themeMode === 'light' : palette.isLight
  const ambientInset = isUhd ? s(78) : s(150)
  const blurRadius = isUhd ? (immersive ? 32 : 26) : (immersive ? 58 : 48)

  // P7-c：所有 wash / scrim / vignette 由主题色派生，不再固定深蓝黑。
  // 旧实现无论选哪套主题，root/baseWash/vignette 都是 rgba(7,9,17,...)，
  // 叠加起来把主题色几乎完全盖住，这就是「换主题只看到 accent 变了一点」的主因之一。
  const baseWashColor = palette.isLight
    ? 'rgba(242,244,248,0.92)'
    : withAlpha(palette.playerCanvas, 0.92)
  const immersiveBaseWashColor = withAlpha(palette.playerCanvas, 0.32)
  const imageBaseWashColor = withAlpha(palette.playerCanvas, 0.44)
  const vignetteColor = withAlpha(palette.playerCanvas, 0.42)
  const imageVignetteColor = withAlpha(palette.playerCanvas, 0.24)
  const immersiveVignetteColor = withAlpha(palette.playerCanvas, 0.22)

  return (
    <View style={[styles.root, { backgroundColor: palette.playerCanvas }, style]}>
      {image ? (
        <ImageBackground
          source={{ uri: image, headers: defaultHeaders }}
          blurRadius={blurRadius}
          resizeMode="cover"
          style={[
            styles.ambientImage,
            { left: -ambientInset, right: -ambientInset, top: -ambientInset, bottom: -ambientInset },
            immersive ? styles.immersiveAmbientImage : null,
            isLight ? styles.lightAmbientImage : null,
          ]}
        >
          <View
            style={[
              styles.ambientScrim,
              immersive ? styles.immersiveAmbientScrim : null,
              isLight ? styles.lightAmbientScrim : null,
            ]}
          />
        </ImageBackground>
      ) : null}
      {isLight ? (
        <View style={[styles.lightBaseWash, image ? styles.lightImageBaseWash : null]} />
      ) : (
        <>
          <View style={[styles.baseWash, { backgroundColor: baseWashColor }, image ? { backgroundColor: imageBaseWashColor } : null, immersive && image ? { backgroundColor: immersiveBaseWashColor } : null]} />
          <View style={[styles.softWash, image ? styles.imageSoftWash : null]} />
          <View style={[styles.vignette, { backgroundColor: vignetteColor }, image ? { backgroundColor: imageVignetteColor } : null, immersive && image ? { backgroundColor: immersiveVignetteColor } : null]} />
          <TVFadeOverlay height={s(180)} peak={0.36} direction="down" />
          <TVFadeOverlay height={immersive ? s(310) : s(260)} peak={immersive ? 0.46 : 0.44} direction="up" />
        </>
      )}
      <View collapsable={false} style={[styles.content, contentStyle]}>{children}</View>
      <TVDialogHost />
    </View>
  )
}

const styles: Record<string, ViewStyle> = {
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  rootDark: {
    backgroundColor: '#070911',
  },
  rootLight: {
    backgroundColor: '#F2F4F8',
  },
  // 浅色模式氛围色层次：保留封面柔和色调透出（约 24% 有效通透度），既具备首页沉浸感又保证黑字锐利可读
  lightAmbientImage: {
    opacity: 0.58,
  },
  lightAmbientScrim: {
    backgroundColor: 'rgba(244,246,251,0.40)',
  },
  lightBaseWash: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(242,244,248,0.92)',
  },
  lightImageBaseWash: {
    backgroundColor: 'rgba(244,246,251,0.32)',
  },
  ambientImage: {
    position: 'absolute',
    opacity: 0.68,
  },
  immersiveAmbientImage: {
    opacity: 0.66,
  },
  ambientScrim: {
    flex: 1,
    backgroundColor: 'rgba(4,6,12,0.52)',
  },
  immersiveAmbientScrim: {
    backgroundColor: 'rgba(4,6,12,0.56)',
  },
  baseWash: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(7,9,17,0.92)',
  },
  imageBaseWash: {
    backgroundColor: 'rgba(7,9,17,0.44)',
  },
  immersiveBaseWash: {
    backgroundColor: 'rgba(7,9,17,0.32)',
  },
  softWash: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(255,255,255,0.018)',
  },
  imageSoftWash: {
    backgroundColor: 'rgba(255,255,255,0.032)',
  },
  vignette: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(1,2,6,0.42)',
  },
  imageVignette: {
    backgroundColor: 'rgba(1,2,6,0.24)',
  },
  immersiveVignette: {
    backgroundColor: 'rgba(1,2,6,0.22)',
  },
  content: {
    flex: 1,
    paddingHorizontal: tvTokens.pagePadX,
    paddingVertical: tvTokens.pagePadY,
  },
}

export default memo(TVAppleScaffold)
