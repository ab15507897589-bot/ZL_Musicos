import { memo, type PropsWithChildren } from 'react'
import { View, type ViewStyle } from 'react-native'
import TVText from './TVText'
import { tvSize } from '@/theme/tv'
import { useTVTheme } from '@/theme/tvTheme'

interface Props {
  progressPercent: number
  now: string
  total: string
  light?: boolean
  style?: ViewStyle | ViewStyle[]
  controlsStyle?: ViewStyle | ViewStyle[]
}

const TVNowPlayingDock = ({ progressPercent, now, total, light = false, style, controlsStyle, children }: PropsWithChildren<Props>) => {
  const palette = useTVTheme()
  const clamped = `${Math.max(0, Math.min(progressPercent, 100))}%` as const
  return (
    <View style={[styles.root, style]}>
      <View style={[styles.progressTrack, { backgroundColor: palette.trackOff }]}>
        <View style={[styles.progressBar, { backgroundColor: palette.accent, width: clamped }]} />
      </View>
      <View style={styles.timeRow}>
        <TVText variant="caption" color={light ? palette.dimText : undefined}>{now}</TVText>
        <TVText variant="caption" color={light ? palette.dimText : undefined}>{total}</TVText>
      </View>
      <View style={[styles.controls, controlsStyle]}>{children}</View>
    </View>
  )
}

const styles: Record<string, ViewStyle> = {
  root: {
    position: 'relative',
    paddingTop: 0,
  },
  progressTrack: {
    height: tvSize(4),
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    borderRadius: 999,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: tvSize(6),
    opacity: 0.70,
  },
  controls: {
    position: 'absolute',
    marginTop: tvSize(8),
    flexDirection: 'column',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 0,
  },
}

export default memo(TVNowPlayingDock)
