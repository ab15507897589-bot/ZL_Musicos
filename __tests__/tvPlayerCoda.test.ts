import { test, eq, ok } from './harness'
import { buildAuroraPalette, hslToHex, parseHexColor, resolveCoverHueOffset, resolveThemeHue, rgbToHsl } from '../src/screens/TV/playerAurora'
import {
  computeWordProgress,
  parseLxLyric,
  resolveLineWordTokens,
  synthesizeWordTokens,
  tokenizeLyricText,
} from '../src/screens/TV/playerWordLyrics'
import { getTVPalette } from '../src/theme/tvPalette'
import {
  buildTVDarkPalette,
  buildTVLightPalette,
  relativeLuminance,
  resolveTVThemeColor,
  TV_THEME_COLOR_OPTIONS,
  TV_THEME_SEEDS,
} from '../src/theme/tvPalette'
import { resolvePlaylistCover } from '../src/core/tvListCoversLogic'

test('流光背景调色（P7-c）：底色跟主题，光球以主题色相为基准', () => {
  const rgb = parseHexColor('#3B82F6')
  ok(!!rgb && rgb.r === 59 && rgb.g === 130 && rgb.b === 246)
  eq(parseHexColor('bad'), null)

  const hsl = rgbToHsl(59, 130, 246)
  ok(hsl.h > 205 && hsl.h < 225)
  ok(/^#[0-9a-f]{6}$/.test(hslToHex(hsl.h, hsl.s, hsl.l)))

  // 底色必须来自主题画布，而不是固定的 #070911
  const dark = buildAuroraPalette({
    themeCanvas: '#0A0D14',
    themeAccent: '#4ADE80',
    dominantColor: '#E11D48',
    isLight: false,
  })
  eq(dark.baseBg, '#0A0D14', '深色画布必须跟主题，不能固定深蓝黑')
  ok(dark.orb1 !== dark.orb2 && dark.orb2 !== dark.orb3)

  const light = buildAuroraPalette({
    themeCanvas: '#F2F4F8',
    themeAccent: '#22D3EE',
    isLight: true,
  })
  eq(light.baseBg, '#F2F4F8')
  ok(light.orbOpacityScale < dark.orbOpacityScale, '浅色通透度必须低于深色')

  // 无封面主色也能出合法色值
  const fallback = buildAuroraPalette({ themeCanvas: '#070911', themeAccent: '#4DA3FF' })
  ok(/^#[0-9a-f]{6}$/.test(fallback.orb1))
})

test('流光背景调色（P7-c）：不同主题给出不同光球色（这是「换主题看得出」的关键）', () => {
  const walkman = buildAuroraPalette({ themeCanvas: '#0A0D14', themeAccent: '#4ADE80' })
  const sakura = buildAuroraPalette({ themeCanvas: '#12101A', themeAccent: '#FF7EB6' })
  const ocean = buildAuroraPalette({ themeCanvas: '#061318', themeAccent: '#22D3EE' })
  ok(walkman.orb1 !== sakura.orb1, '随身听与樱的光球色必须不同')
  ok(walkman.orb1 !== ocean.orb1, '随身听与深海的光球色必须不同')
  ok(walkman.baseBg !== sakura.baseBg, '画布底色也必须不同')
})

test('流光背景调色（P7-c）：撞色封面不夺走主题色相', () => {
  const themeHue = resolveThemeHue('#4ADE80')
  // 绿色主题 + 红色封面：差异远超 90°，应该零偏移
  eq(resolveCoverHueOffset('#E11D48', themeHue), 0)
  // 同色系封面：给一点温度变化，但限幅 ±22°
  const near = resolveCoverHueOffset('#22D3AE', themeHue)
  ok(Math.abs(near) <= 22)
  // 中性灰封面不参与
  eq(resolveCoverHueOffset('#808080', themeHue), 0)
  eq(resolveCoverHueOffset(null, themeHue), 0)
})

test('流光背景调色（P7-c）：主题色相解析失败回退 222', () => {
  eq(resolveThemeHue('#4ADE80') > 90 && resolveThemeHue('#4ADE80') < 150, true)
  eq(resolveThemeHue('bad'), 222)
  eq(resolveThemeHue(null), 222)
})

test('逐字歌词分词：汉字逐字拆分、英文整词保留尾随空格不断词', () => {
  eq(tokenizeLyricText('Hello world 你好'), ['Hello ', 'world ', '你', '好'])
  eq(tokenizeLyricText('G.E.M.邓紫棋'), ['G', '.', 'E', '.', 'M', '.', '邓', '紫', '棋'])
  eq(tokenizeLyricText('   '), [])
})

test('逐字歌词解析：精准解析 WY/KG 未补零毫秒、酷我小数时间戳与多时间戳复用行', () => {
  const sample = [
    '[offset:100]',
    '[00:10.50][01:02.500]<0,300>孤<300,250>勇<550,450>者',
    '[00:15.20]<0.5,200.4,0>光<200.9,300.6,0>年之外',
  ].join('\n')

  const parsed = parseLxLyric(sample)
  eq(parsed.length, 3)
  // 与 lrc-file-parser 一致：保留未偏移时间，直读小数位为毫秒（.50 -> 50ms，altTimeMs -> 500ms）
  eq(parsed[0].timeMs, 10050)
  eq(parsed[0].altTimeMs, 10500)
  eq(parsed[0].text, '孤勇者')
  eq(parsed[0].tokens.length, 3)
  eq(parsed[0].tokens[1], { text: '勇', startMs: 300, durationMs: 250 })
  // 酷我小数标签 <0.5,200.4,0> 正确解析无原始标签泄漏，且「年之外」自动细分逐字 token
  eq(parsed[1].timeMs, 15020)
  eq(parsed[1].tokens.map(t => t.text), ['光', '年', '之', '外'])
  eq(parsed[1].tokens[0], { text: '光', startMs: 1, durationMs: 200 })
  eq(parsed[2].timeMs, 62500)
})

test('逐字歌词回退与进度：兼容字面毫秒与百分秒匹配，前奏负偏差进度为 0，无 lxlrc 自然语速合成', () => {
  const parsed = parseLxLyric('[00:10.50]<0,300>你<300,300>好')
  const exactLiteral = resolveLineWordTokens({
    parsedWordLines: parsed,
    lineTimeMs: 10050,
    nextLineTimeMs: 13000,
    text: '你好',
  })
  eq(exactLiteral.isExact, true)
  const exactCenti = resolveLineWordTokens({
    parsedWordLines: parsed,
    lineTimeMs: 10500,
    nextLineTimeMs: 13000,
    text: '你好',
  })
  eq(exactCenti.isExact, true)

  // 即使两句间隔 30 秒间奏，合成总时长也应受自然语速封顶保护
  const synth = synthesizeWordTokens('短句', 30000)
  eq(synth.length, 2)
  const totalDur = synth[synth.length - 1].startMs + synth[synth.length - 1].durationMs
  ok(totalDur <= 2600)

  // 前奏未到行起始时间时（elapsed < 0），全部字符保持未唱（0），不误扫光
  eq(computeWordProgress(exactLiteral.tokens, -5000), [0, 0])
  const progress = computeWordProgress(exactLiteral.tokens, 450)
  eq(progress[0], 1)
  eq(progress[1], 0.5)
})

test('多配色主题（v1.9.33）：5 套种子派生完整色板，浅色自动加深保证可读', () => {
  // 五套候选齐全
  eq(TV_THEME_COLOR_OPTIONS.map(o => o.id), ['aurora', 'walkman', 'sakura', 'ocean', 'amber'])

  // 非法值回退默认极光，保证老用户升级后视觉不变
  eq(resolveTVThemeColor(undefined), 'aurora')
  eq(resolveTVThemeColor('bogus'), 'aurora')
  eq(resolveTVThemeColor('walkman'), 'walkman')

  // 每套主题都能派生出完整色板，且关键槽位非空
  for (const opt of TV_THEME_COLOR_OPTIONS) {
    const seed = TV_THEME_SEEDS[opt.id]
    ok(!!seed)
    const dark = getTVPalette(false, opt.id)
    const light = getTVPalette(true, opt.id)
    // 深色：底色用种子；焦点面在 P7-c 起跟随主题 accent 提亮（不再统一珍珠白）
    eq(dark.bgDeep, seed.bgDeep)
    ok(/^#[0-9A-F]{6}$/i.test(dark.focusBg), `焦点面应是合法十六进制: ${dark.focusBg}`)
    // 但必须足够亮，保证深墨文字可读（对比度闸，见 tvThemeConsistency.test.ts）
    ok(relativeLuminance(dark.focusBg) >= 0.72, `${opt.id} 焦点面亮度过低: ${dark.focusBg}`)
    ok(dark.accent.length > 0)
    ok(dark.text.length > 0)
    // 浅色：焦点面是纯白，文字深墨
    eq(light.focusSurfaceBg, '#FFFFFF')
    eq(light.focusSurfaceText, '#0F172A')
    // 色板所有值都是合法色串
    for (const value of Object.values(dark)) {
      if (typeof value === 'string') ok(/^(#[0-9A-Fa-f]{3,8}|rgba?\([\d.,\s]+\))$/.test(value), `非法色值: ${value}`)
    }
  }

  // 浅色模式下强调色必须比深色模式更深（否则白底看不清）
  const walkmanDark = getTVPalette(false, 'walkman')
  const walkmanLight = getTVPalette(true, 'walkman')
  ok(relativeLuminance(walkmanLight.accent) < relativeLuminance(walkmanDark.accent), '浅色强调色应更深')

  // 默认色板（不传 themeColor）与 aurora 完全一致
  eq(getTVPalette(false), getTVPalette(false, 'aurora'))
  eq(getTVPalette(true), getTVPalette(true, 'aurora'))

  // buildTVDarkPalette / buildTVLightPalette 直调结果与 getTVPalette 一致
  eq(buildTVDarkPalette(TV_THEME_SEEDS.sakura).accent, getTVPalette(false, 'sakura').accent)
  eq(buildTVLightPalette(TV_THEME_SEEDS.sakura).accent, getTVPalette(true, 'sakura').accent)
})

test('全局深/浅色板与歌单封面解析：分层大厂焦点配色、保留 http 封面并优先展示收藏封面', () => {  const dark = getTVPalette(false)
  const light = getTVPalette(true)
  // P7-c：深色焦点面跟随 aurora accent 提亮，仍是可读的明亮表面
  ok(/^#[0-9A-F]{6}$/i.test(dark.focusBg))
  ok(relativeLuminance(dark.focusBg) >= 0.72, '深色焦点面必须足够亮以承载深墨文字')
  eq(dark.focusText, '#0B101B')
  // 浅色模式下 focusBg 取该主题的强调色（默认 aurora = 天蓝派生）
  eq(light.focusSurfaceBg, '#FFFFFF')
  eq(light.focusSurfaceText, '#0F172A')
  // 焦点边框跟随强调色（非固定值，只校验是合法十六进制）
  ok(/^#[0-9A-F]{6}$/i.test(light.focusSurfaceBorder))

  eq(
    resolvePlaylistCover('http://y.gtimg.cn/playlist.jpg', [{ meta: { picUrl: 'https://a.jpg' } }]),
    'http://y.gtimg.cn/playlist.jpg',
  )
  eq(
    resolvePlaylistCover('//y.gtimg.cn/proto.jpg', []),
    'https://y.gtimg.cn/proto.jpg',
  )
  // 第 0 首歌无图时自动取后续带封面的歌曲，避免显示默认音符图标
  eq(
    resolvePlaylistCover('', [{ meta: { picUrl: '' } }, { meta: { picUrl: 'http://p2.music.126.net/song.jpg' } }]),
    'http://p2.music.126.net/song.jpg',
  )
})
