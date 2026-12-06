import { memo, type PropsWithChildren } from 'react'
import { View, type TextStyle, type ViewStyle } from 'react-native'
import TVText from './TVText'
import { tvSize, tvTokens } from '@/theme/tv'
import { useTVTheme } from '@/theme/tvTheme'

interface Props {
  title: string
  subtitle?: string
  style?: ViewStyle | ViewStyle[]
}

const TVSettingsPane = ({ title, subtitle, style, children }: PropsWithChildren<Props>) => {
  const palette = useTVTheme()
  return (
    <View style={[styles.root, { backgroundColor: palette.subtleBg, borderColor: palette.border }, style]}>
      <TVText variant="sectionTitle">{title}</TVText>
      {subtitle ? <TVText variant="caption" color={palette.dimText} style={styles.subtitle}>{subtitle}</TVText> : null}
      <View style={styles.body}>{children}</View>
    </View>
  )
}

const styles: Record<string, ViewStyle | TextStyle> = {
  root: {
    borderRadius: tvTokens.radiusLg,
    borderWidth: 1,
    padding: tvSize(24),
    overflow: 'hidden',
  },
  subtitle: {
    marginTop: tvSize(7),
  },
  body: {
    marginTop: tvSize(20),
    flex: 1,
  },
}

export default memo(TVSettingsPane)
