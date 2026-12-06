import { memo, useEffect, useMemo, useRef } from 'react'
import { Animated, Easing, StyleSheet, useWindowDimensions } from 'react-native'
import { buildAuroraPalette } from '@/screens/TV/playerAurora'
import { useTVTheme } from '@/theme/tvTheme'
import { useSettingValue } from '@/store/setting/hook'

interface Props {
  dominantColor?: string | null
  isLight?: boolean
  isPlaying?: boolean
  /** 鍏ㄥ睆姝岃瘝妯″紡涓嬮€傚綋澧炲己娴佸厜灞傛锛屽憟鐜?Coda 寮忕函鍑€鍏夊奖鑸炲彴 */
  intensity?: 'normal' | 'fullscreen'
}

/**
 * 鍊熼壌 Coda / Apple Music 鐨?GPU 鍘熺敓椹卞姩娴佸厜鑳屾櫙锛?
 * - 浣跨敤 256脳256 鎶栧姩寰勫悜鏌斿厜 PNG + Android 纭欢 tintColor锛岄浂鑹插甫鏂眰锛?
 * - 鍏ㄩ儴浣嶇Щ/缂╂斁/鍛煎惛鍔ㄧ敾 100% 璧?useNativeDriver: true锛岀粷涓嶅崰鐢?JS 绾跨▼鎴栧鑷寸數瑙嗛仴鎺ф寜閿帀甯с€?
 *
 * P7-c锛坴1.9.35锛夛細棰滆壊鏉ユ簮鏀逛负**涓婚 + 灏侀潰寰皟**銆?
 * 鏃х増鐩存帴鐢ㄥ皝闈富鑹叉淳鐢熷厜鐞冦€佸簳鑹插浐瀹氭繁钃濋粦锛屾墍浠ユ崲銆岄殢韬惉/妯便€嶆椂鎾斁椤佃儗鏅嚑涔庝笉鍙樸€?
 * 鐜板湪鏈粍浠惰嚜宸辫涓婚锛坲seTVTheme锛夛紝璋冪敤鏂逛笉闇€瑕佸啀浼犱富棰樿壊锛岄伩鍏嶆瘡涓皟鐢ㄧ偣鍚勮嚜鎷间竴濂椼€?
 */
const TVAuroraBackdrop = ({ dominantColor, isLight = false, isPlaying = true, intensity = 'normal' }: Props) => {
  const { width, height } = useWindowDimensions()
  const palette = useTVTheme()
  // P7-f：性能模式。低端盒子开启后只画 2 个光球且关闭呼吸动画
  const lowPower = !!useSettingValue('tv.lowPowerMode')
  const aurora = useMemo(
    () => buildAuroraPalette({
      themeCanvas: palette.playerCanvas,
      themeAccent: palette.accent,
      dominantColor,
      isLight,
    }),
    [dominantColor, isLight, palette],
  )

  const driftA = useRef(new Animated.Value(0)).current
  const driftB = useRef(new Animated.Value(0)).current
  const driftC = useRef(new Animated.Value(0)).current
  const driftD = useRef(new Animated.Value(0)).current
  const paletteFade = useRef(new Animated.Value(1)).current
  const mountedPaletteRef = useRef(false)

  // 鎹㈡瓕鏇存柊涓昏壊鏃跺钩婊戞贰鍏ユ柊鑹叉澘锛堥娆℃寕杞界洿鎺ユ弧浜害灞曠ず锛屼笉鍋氶棯鏆楋級
  useEffect(() => {
    if (!mountedPaletteRef.current) {
      mountedPaletteRef.current = true
      return
    }
    paletteFade.setValue(0.35)
    const anim = Animated.timing(paletteFade, {
      toValue: 1,
      duration: 950,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    anim.start()
    return () => { anim.stop() }
  }, [dominantColor, isLight, paletteFade])

  // 鍥涢鍏夌悆鎸変簰璐ㄥ懆鏈熺紦鎱㈡祦鍔紝鎾斁鏃舵祦鍔ㄣ€佹殏鍋滄椂闈欒哀鍋滈┗鐪?GPU
  useEffect(() => {
    if (!isPlaying || lowPower) return
    const makeLoop = (val: Animated.Value, duration: number) => Animated.loop(
      Animated.sequence([
        Animated.timing(val, { toValue: 1, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(val, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    )
    const loops = [
      makeLoop(driftA, 13000),
      makeLoop(driftB, 17500),
      // P7-f 性能模式只画 2 光球，另外两个不再需要动画
      ...(lowPower ? [] : [makeLoop(driftC, 21000), makeLoop(driftD, 25500)]),
    ]
    loops.forEach(loop => { loop.start() })
    return () => {
      loops.forEach(loop => { loop.stop() })
    }
  }, [driftA, driftB, driftC, driftD, isPlaying, lowPower])

  const longEdge = Math.max(width, height, 960)
  const orbLarge = Math.round(longEdge * 0.86)
  const orbMedium = Math.round(longEdge * 0.72)
  const boost = intensity === 'fullscreen' ? 1.18 : 1
  const scaleOpacity = (base: number) => Math.min(0.88, base * aurora.orbOpacityScale * boost)

  const tx1 = driftA.interpolate({ inputRange: [0, 1], outputRange: [-width * 0.14, width * 0.16] })
  const ty1 = driftA.interpolate({ inputRange: [0, 1], outputRange: [-height * 0.12, height * 0.10] })
  const sc1 = driftA.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.96, 1.12, 0.98] })

  const tx2 = driftB.interpolate({ inputRange: [0, 1], outputRange: [width * 0.24, -width * 0.08] })
  const ty2 = driftB.interpolate({ inputRange: [0, 1], outputRange: [height * 0.14, -height * 0.14] })
  const sc2 = driftB.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1.06, 0.92, 1.08] })

  const tx3 = driftC.interpolate({ inputRange: [0, 1], outputRange: [-width * 0.04, width * 0.26] })
  const ty3 = driftC.interpolate({ inputRange: [0, 1], outputRange: [height * 0.26, -height * 0.04] })
  const sc3 = driftC.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.92, 1.14, 0.95] })

  const tx4 = driftD.interpolate({ inputRange: [0, 1], outputRange: [width * 0.06, -width * 0.18] })
  const ty4 = driftD.interpolate({ inputRange: [0, 1], outputRange: [-height * 0.16, height * 0.22] })
  const sc4 = driftD.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1.0, 1.15, 0.94] })

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.container, { opacity: paletteFade }]}
    >
      <Animated.Image
        source={require('@/resources/images/aurora_orb.png')}
        resizeMode="contain"
        style={[
          styles.orb,
          {
            width: orbLarge,
            height: orbLarge,
            left: -orbLarge * 0.28,
            top: -orbLarge * 0.30,
            tintColor: aurora.orb1,
            opacity: scaleOpacity(0.56),
            transform: [{ translateX: tx1 }, { translateY: ty1 }, { scale: sc1 }],
          },
        ]}
      />
      <Animated.Image
        source={require('@/resources/images/aurora_orb.png')}
        resizeMode="contain"
        style={[
          styles.orb,
          {
            width: orbLarge,
            height: orbLarge,
            right: -orbLarge * 0.26,
            top: -orbLarge * 0.16,
            tintColor: aurora.orb2,
            opacity: scaleOpacity(0.50),
            transform: [{ translateX: tx2 }, { translateY: ty2 }, { scale: sc2 }],
          },
        ]}
      />
      {lowPower ? null : (
        <>
          <Animated.Image
            source={require('@/resources/images/aurora_orb.png')}
            resizeMode="contain"
            style={[
              styles.orb,
              {
                width: orbMedium,
                height: orbMedium,
                left: width * 0.14,
                bottom: -orbMedium * 0.36,
                tintColor: aurora.orb3,
                opacity: scaleOpacity(0.46),
                transform: [{ translateX: tx3 }, { translateY: ty3 }, { scale: sc3 }],
              },
            ]}
          />
          <Animated.Image
            source={require('@/resources/images/aurora_orb.png')}
            resizeMode="contain"
            style={[
              styles.orb,
              {
                width: orbMedium,
                height: orbMedium,
                right: width * 0.08,
                bottom: -orbMedium * 0.32,
                tintColor: aurora.orb4,
                opacity: scaleOpacity(0.40),
                transform: [{ translateX: tx4 }, { translateY: ty4 }, { scale: sc4 }],
              },
            ]}
          />
        </>
      )}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
  },
  orb: {
    position: 'absolute',
  },
})

export default memo(TVAuroraBackdrop)

