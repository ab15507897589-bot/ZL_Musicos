import { memo, useCallback, useMemo, type ComponentRef } from 'react'
import { ImageBackground, View, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native'
import Image, { defaultHeaders } from '@/components/common/Image'
import TVText from './TVText'
import TVButton from './TVButton'
import TVGlassPanel from './TVGlassPanel'
import type Focusable from './Focusable'
import { useTVFocusRef } from './useTVFocusRef'
import { tvSize } from '@/theme/tv'
import { useTVTheme } from '@/theme/tvTheme'
import { tvText } from '@/screens/TV/labels'
import { useProgress } from '@/store/player/hook'

type FocusNode = ComponentRef<typeof Focusable> | null

export interface TVHomePlayerPanelProps {
  /** 有歌可操作（musicInfo.id 非空） */
  hasMusic: boolean
  isPlay: boolean
  name?: string
  singer?: string
  pic?: string | null
  /** 主入口焦点（冷启动首落点、右列按左的回程点） */
  primaryRef: ReturnType<typeof useTVFocusRef>
  onPrimaryReady?: (node: FocusNode) => void
  onTogglePlay: () => void
  onOpenPlayer: () => void
  onOpenQueue: () => void
  onSearch: () => void
  /** 按上：顶栏当前 Tab 句柄 */
  nextFocusUp?: number
  /** 右列第一张卡的句柄：四个按钮里最后那个按右要过去 */
  crossRightHandle?: number
}

/**
 * 推荐页左栏「正在播放」面板（P6）。
 *
 * 参考随身听：左栏 38% 常驻播放器（封面 + 名称 + 进度 + 4 个操作钮），
 * 右栏 62% 推荐歌单。旧版是 Hero 大横幅 + 横向滚动歌单，
 * 首页一进来 2/3 面积是空的（横幅只有歌名和 3 个按钮），歌单还要横向滚动才看得全。
 *
 * 焦点纪律：
 * - 四个按钮自成一行，两端**自指**（引擎判硬边界），不做绕回；
 * - 最后一个按钮按右交回宿主（`crossRightHandle` → 右列第一张卡），
 *   这样「左栏→右栏」是显式接线，不靠几何猜测；
 * - 按钮行按下自指：它下面就是面板底边，没有去处。
 */
const TVHomePlayerPanel = ({
  hasMusic,
  isPlay,
  name,
  singer,
  pic,
  primaryRef,
  onPrimaryReady,
  onTogglePlay,
  onOpenPlayer,
  onOpenQueue,
  onSearch,
  nextFocusUp,
  crossRightHandle,
}: TVHomePlayerPanelProps) => {
  const palette = useTVTheme()
  // 进度在这里订阅：放 Home 会让整个首页每秒重渲染，右列十几张卡跟着重排
  const progress = useProgress()
  const progressPercent = Math.max(0, Math.min((progress.progress ?? 0) * 100, 100))
  const nowText = progress.nowPlayTimeStr || '00:00'
  const totalText = progress.maxPlayTimeStr || '00:00'
  const detailRef = useTVFocusRef()
  const queueRef = useTVFocusRef()
  const searchRef = useTVFocusRef()

  const refs = useMemo(
    () => [primaryRef, detailRef, queueRef, searchRef],
    [detailRef, primaryRef, queueRef, searchRef],
  )

  /**
   * 按钮行相邻关系：行内 i-1 / i+1，两端与首尾走外部接线。
   *
   * **关键区分（P6 审查修）**：必须分清「本来就没有邻居」和「邻居在但句柄还没挂载」。
   * - 行首按左 / 行尾按右 / 每个按钮按上：本来该去别处 → 找不到外部句柄时**自指**
   *   （引擎把 `nextFocus* === 自身句柄` 判为硬边界，语义正确：真的没有去处）。
   * - 中间按钮的左右：邻居一定存在，句柄拿不到只是**还没挂载** → **不传（undefined）**，
   *   交给引擎几何兜底。绝不能退化成自指 —— 那会变成硬边界，按左/右直接没反应。
   *
   * 旧实现一律 `?? self`，冷启动或刚切回首页的头 1~2 帧 ref 全空，
   * 面板四个按钮左右上下全被锁成硬边界，用户按键「偶发失灵」。
   */
  const navProps = useCallback((index: number) => {
    const pick = (handle: number | null | undefined): number | undefined => (
      typeof handle === 'number' && handle > 0 ? handle : undefined
    )
    const self = pick(refs[index].getNodeHandle())
    const prevHandle = index > 0 ? pick(refs[index - 1].getNodeHandle()) : undefined
    const nextHandle = index < refs.length - 1 ? pick(refs[index + 1].getNodeHandle()) : undefined
    const isFirst = index === 0
    const isLast = index === refs.length - 1
    return {
      // 按上要回顶栏：拿不到顶栏句柄就自指（面板顶上确实没有东西可去）
      nextFocusUp: pick(nextFocusUp) ?? self,
      // 面板按钮行下面就是面板底边，自指正确
      nextFocusDown: self,
      nextFocusLeft: isFirst ? self : prevHandle,
      nextFocusRight: isLast ? (pick(crossRightHandle) ?? self) : nextHandle,
    }
  }, [crossRightHandle, nextFocusUp, refs])

  const clamped = `${Math.max(0, Math.min(progressPercent, 100))}%` as const

  const handlePrimaryRef = useCallback((node: FocusNode) => {
    primaryRef.ref.current = node as any
    if (node) onPrimaryReady?.(node)
  }, [onPrimaryReady, primaryRef.ref])

  return (
    <TVGlassPanel style={styles.root}>
      {/* 封面做卡片底纹（模糊 + 蒙层），无封面时退回纯玻璃 */}
      {pic ? (
        <ImageBackground
          source={{ uri: pic, headers: defaultHeaders }}
          blurRadius={40}
          resizeMode="cover"
          style={styles.ambient}
        >
          <View style={[styles.ambientVeil, { backgroundColor: palette.playerWash }]} />
        </ImageBackground>
      ) : null}

      <View style={styles.body}>
        <TVText variant="caption" color={palette.accentText} style={styles.kicker}>{tvText.nowPlaying}</TVText>

        <View style={styles.coverRow}>
          <View style={[styles.coverWrap, { borderColor: palette.coverFrame, backgroundColor: palette.coverSurface }]}>
            {pic
              ? <Image url={pic} resizeMode="cover" style={styles.cover as ImageStyle} />
              : <TVText variant="pageTitle" color={palette.accentText} style={styles.coverPlaceholder}>♪</TVText>}
          </View>
          <View style={styles.identity}>
            <TVText variant="sectionTitle" numberOfLines={2} style={styles.title}>
              {hasMusic ? (name || tvText.unknownSong) : tvText.welcome}
            </TVText>
            <TVText variant="body" color={palette.subtext} numberOfLines={1} style={styles.singer}>
              {hasMusic
                ? `${singer || tvText.unknownSinger}${' · '}${isPlay ? tvText.playing : tvText.paused}`
                : tvText.chooseSongFirst}
            </TVText>
          </View>
        </View>

        <View style={styles.progressBlock}>
          <View style={[styles.track, { backgroundColor: palette.trackOff }]}>
            <View style={[styles.bar, { backgroundColor: palette.accent, width: clamped }]} />
          </View>
          <View style={styles.timeRow}>
            <TVText variant="caption" color={palette.dimText}>{nowText}</TVText>
            <TVText variant="caption" color={palette.dimText}>{totalText}</TVText>
          </View>
        </View>

        <View style={styles.actions}>
          <TVButton
            ref={handlePrimaryRef as any}
            label={isPlay ? tvText.pause : tvText.playNow}
            tone="primary"
            onPress={onTogglePlay}
            {...navProps(0)}
          />
          <TVButton
            ref={detailRef.ref as any}
            label={tvText.openPlayer}
            tone="dark"
            onPress={onOpenPlayer}
            {...navProps(1)}
          />
          <TVButton
            ref={queueRef.ref as any}
            label={tvText.playlist}
            tone="dark"
            onPress={onOpenQueue}
            {...navProps(2)}
          />
          <TVButton
            ref={searchRef.ref as any}
            label={tvText.searchSong}
            tone="dark"
            onPress={onSearch}
            {...navProps(3)}
          />
        </View>

        <TVText variant="caption" color={palette.dimText} style={styles.hint}>
          {tvText.homePlayerHint}
        </TVText>
      </View>
    </TVGlassPanel>
  )
}

const styles: Record<string, ViewStyle | TextStyle | ImageStyle | any> = {
  root: { flex: 1, overflow: 'hidden' },
  ambient: { position: 'absolute', left: -tvSize(40), right: -tvSize(40), top: -tvSize(30), bottom: -tvSize(30) },
  ambientVeil: { flex: 1, opacity: 0.55 },
  body: { flex: 1, padding: tvSize(26), justifyContent: 'flex-start', gap: tvSize(16) },
  kicker: { letterSpacing: 1 },
  coverRow: { flexDirection: 'row', gap: tvSize(18), alignItems: 'center' },
  coverWrap: {
    width: tvSize(150),
    height: tvSize(150),
    borderRadius: tvSize(14),
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cover: { width: '100%', height: '100%' },
  coverPlaceholder: { opacity: 0.6 },
  identity: { flex: 1, gap: tvSize(8), minWidth: 0 },
  title: { lineHeight: tvSize(34) },
  singer: { opacity: 0.9 },
  progressBlock: { gap: tvSize(6) },
  track: { height: tvSize(5), borderRadius: 999, overflow: 'hidden' },
  bar: { height: '100%', borderRadius: 999 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tvSize(10) },
  hint: { marginTop: 'auto', lineHeight: tvSize(20) },
}

export default memo(TVHomePlayerPanel)
