/**
 * TV 全局深色 / 浅色 / 跟随系统外观色板（纯逻辑、零 React Native 依赖，供全端组件与单测共用）。
 *
 * 设计规范（对齐 Apple tvOS / Apple Music / Material 3 TV）：
 * - 深色模式：深邃暗夜幕布 + 通透玻璃层 + 经典 Apple tvOS 珍珠白抬升焦点（#F7F9FC）+ 深墨黑文字；
 * - 浅色模式：柔和瓷白画布 + 空气感磨砂白玻璃（让封面氛围色自然透出）+ 分层亮色焦点：
 *   · 按钮 / 顶栏 Tab / 筛选胶囊 / 键盘按键：鲜明 Apple System Blue（#007AFF）+ 纯白文字，明亮通透；
 *   · 大卡片 / 歌曲行 / 榜单卡 / 歌手卡 / 设置偏好行：悬浮纯白表面（#FFFFFF）+ 2.5dp 苹果蓝高光环（#007AFF）
 *     + 深墨黑加粗文字，告别浅色界面贴黑补丁的违和感。
 */

export type TVThemeMode = 'dark' | 'light' | 'system'
export type TVThemeModeSetting = '' | TVThemeMode

export interface TVThemeModeOption {
  id: TVThemeMode
  label: string
}

export const TV_THEME_MODE_OPTIONS: TVThemeModeOption[] = [
  { id: 'dark', label: '深色' },
  { id: 'light', label: '浅色' },
  { id: 'system', label: '根据系统' },
]

/** 将持久化配置规范化为三态模式，无缝兼容升级前仅写过 tv.playerLightTheme 的老用户 */
export const normalizeTVThemeMode = (
  rawMode?: string | null,
  legacyLightTheme = false,
): TVThemeMode => {
  if (rawMode === 'dark' || rawMode === 'light' || rawMode === 'system') return rawMode
  return legacyLightTheme ? 'light' : 'dark'
}

/** 结合系统颜色方案解析当前实际生效的外观（dark | light） */
export const resolveEffectiveTVTheme = (
  mode: TVThemeMode,
  systemScheme?: 'light' | 'dark' | null,
): 'light' | 'dark' => {
  if (mode === 'light') return 'light'
  if (mode === 'dark') return 'dark'
  return systemScheme === 'light' ? 'light' : 'dark'
}

export interface TVPalette {
  isLight: boolean
  bgDeep: string
  text: string
  subtext: string
  dimText: string
  accent: string
  accentText: string
  accentBg: string
  accentBorder: string
  glass: string
  glassAccent: string
  glassAccentBorder: string
  panelBg: string
  cardBg: string
  rowBg: string
  subtleBg: string
  pillBg: string
  pillActiveBg: string
  pillActiveBorder: string
  border: string
  line: string
  dangerText: string
  dangerBg: string
  dangerBorder: string
  warnText: string
  warnBg: string
  warnBorder: string
  /** 按钮 / 顶栏 Tab / 筛选胶囊 / 键盘按键 / 弹窗按钮获焦样式 */
  focusBg: string
  focusText: string
  focusSubtext: string
  focusAccent: string
  focusBorder: string
  focusRing: string
  /** 大卡片 / 歌曲行 / 榜单卡 / 歌手卡 / 设置偏好行获焦样式（浅色悬浮纯白+亮蓝环，深色经典纯白抬升） */
  focusSurfaceBg: string
  focusSurfaceBorder: string
  focusSurfaceText: string
  focusSurfaceSubtext: string
  focusSurfaceAccent: string
  focusSurfacePillBg: string
  focusSurfacePillBorder: string
  focusSurfacePillText: string
  focusDangerBg: string
  focusWarnBg: string
  focusWarnText: string
  modalBackdrop: string
  modalCardBg: string
  inputBg: string
  trackOff: string
  trackOffFocused: string
  thumbOff: string
  coverSurface: string
  tabInactiveText: string
  tabActiveBg: string
  tabActiveBorder: string
  posterTitle: string
  posterTitleFocused: string
}

export const TV_DARK_PALETTE: TVPalette = {
  isLight: false,
  bgDeep: '#070911',
  text: '#F5F7FA',
  subtext: '#B4BCCB',
  dimText: '#788296',
  accent: '#4DA3FF',
  accentText: '#8CC5FF',
  accentBg: 'rgba(77,163,255,0.18)',
  accentBorder: 'rgba(77,163,255,0.48)',
  glass: 'rgba(255,255,255,0.085)',
  glassAccent: 'rgba(130,162,216,0.14)',
  glassAccentBorder: 'rgba(176,208,255,0.26)',
  panelBg: 'rgba(14,18,30,0.62)',
  cardBg: 'rgba(255,255,255,0.072)',
  rowBg: 'rgba(255,255,255,0.055)',
  subtleBg: 'rgba(255,255,255,0.048)',
  pillBg: 'rgba(255,255,255,0.09)',
  pillActiveBg: 'rgba(77,163,255,0.22)',
  pillActiveBorder: 'rgba(77,163,255,0.56)',
  border: 'rgba(255,255,255,0.14)',
  line: 'rgba(255,255,255,0.10)',
  dangerText: '#FFD1D1',
  dangerBg: 'rgba(255,95,95,0.16)',
  dangerBorder: 'rgba(255,95,95,0.44)',
  warnText: '#FFE4A8',
  warnBg: 'rgba(245,196,81,0.16)',
  warnBorder: 'rgba(245,196,81,0.42)',
  focusBg: '#F7F9FC',
  focusText: '#0B101B',
  focusSubtext: '#475569',
  focusAccent: '#0066E6',
  focusBorder: '#FFFFFF',
  focusRing: '#FFFFFF',
  focusSurfaceBg: '#F7F9FC',
  focusSurfaceBorder: '#FFFFFF',
  focusSurfaceText: '#0B101B',
  focusSurfaceSubtext: '#475569',
  focusSurfaceAccent: '#0066E6',
  focusSurfacePillBg: 'rgba(11,16,27,0.10)',
  focusSurfacePillBorder: 'rgba(11,16,27,0.16)',
  focusSurfacePillText: '#0B101B',
  focusDangerBg: '#FF4D4F',
  focusWarnBg: '#F5C451',
  focusWarnText: '#0B101B',
  modalBackdrop: 'rgba(2,4,10,0.82)',
  modalCardBg: 'rgba(18,22,34,0.97)',
  inputBg: 'rgba(255,255,255,0.085)',
  trackOff: 'rgba(255,255,255,0.18)',
  trackOffFocused: 'rgba(11,16,27,0.22)',
  thumbOff: 'rgba(245,247,250,0.72)',
  coverSurface: 'rgba(140,164,204,0.15)',
  tabInactiveText: 'rgba(245,247,250,0.72)',
  tabActiveBg: 'rgba(255,255,255,0.14)',
  tabActiveBorder: 'rgba(255,255,255,0.24)',
  posterTitle: 'rgba(245,247,250,0.90)',
  posterTitleFocused: '#FFFFFF',
}

export const TV_LIGHT_PALETTE: TVPalette = {
  isLight: true,
  bgDeep: '#F2F4F8',
  text: '#141824',
  subtext: '#4B5568',
  dimText: '#717C90',
  accent: '#007AFF',
  accentText: '#0062D6',
  accentBg: 'rgba(0,122,255,0.10)',
  accentBorder: 'rgba(0,122,255,0.30)',
  glass: 'rgba(255,255,255,0.68)',
  glassAccent: 'rgba(240,247,255,0.82)',
  glassAccentBorder: 'rgba(0,122,255,0.22)',
  panelBg: 'rgba(255,255,255,0.64)',
  cardBg: 'rgba(255,255,255,0.74)',
  rowBg: 'rgba(255,255,255,0.70)',
  subtleBg: 'rgba(255,255,255,0.52)',
  pillBg: 'rgba(255,255,255,0.82)',
  pillActiveBg: 'rgba(0,122,255,0.13)',
  pillActiveBorder: 'rgba(0,122,255,0.38)',
  border: 'rgba(15,23,42,0.09)',
  line: 'rgba(15,23,42,0.07)',
  dangerText: '#C62828',
  dangerBg: 'rgba(229,57,53,0.10)',
  dangerBorder: 'rgba(229,57,53,0.30)',
  warnText: '#B45309',
  warnBg: 'rgba(217,119,6,0.11)',
  warnBorder: 'rgba(217,119,6,0.32)',
  // 按钮 / 顶栏 / 筛选胶囊 / 键盘按键：清澈 Apple Blue 高亮，告别浅色黑块
  focusBg: '#007AFF',
  focusText: '#FFFFFF',
  focusSubtext: 'rgba(255,255,255,0.86)',
  focusAccent: '#FFFFFF',
  focusBorder: '#66B2FF',
  focusRing: '#007AFF',
  // 大卡片 / 列表行 / 设置与偏好行：悬浮纯白 + 鲜明苹果蓝高光边框，干净通透
  focusSurfaceBg: '#FFFFFF',
  focusSurfaceBorder: '#007AFF',
  focusSurfaceText: '#0F172A',
  focusSurfaceSubtext: '#475569',
  focusSurfaceAccent: '#007AFF',
  focusSurfacePillBg: 'rgba(0,122,255,0.11)',
  focusSurfacePillBorder: 'rgba(0,122,255,0.34)',
  focusSurfacePillText: '#0062D6',
  focusDangerBg: '#E53935',
  focusWarnBg: '#F59E0B',
  focusWarnText: '#0B101B',
  modalBackdrop: 'rgba(15,23,42,0.38)',
  modalCardBg: 'rgba(255,255,255,0.97)',
  inputBg: 'rgba(255,255,255,0.86)',
  trackOff: 'rgba(15,23,42,0.16)',
  trackOffFocused: 'rgba(15,23,42,0.22)',
  thumbOff: '#FFFFFF',
  coverSurface: 'rgba(226,232,240,0.86)',
  tabInactiveText: '#4B5568',
  tabActiveBg: 'rgba(0,122,255,0.12)',
  tabActiveBorder: 'rgba(0,122,255,0.32)',
  posterTitle: '#141824',
  posterTitleFocused: '#0062D6',
}

/* ────────────────────────────────────────────────────────────────────────────
 * 多配色主题（v1.9.33 新增）
 *
 * 设计：把「明暗」与「强调色系」拆成两个正交维度。
 *   mode       = dark | light | system      （原有，保留）
 *   themeColor = aurora | walkman | sakura | ocean | amber（新增）
 *
 * 每套主题只定义 6 个种子色，其余 49 个语义槽由 buildTVPalette 用 HSL 运算派生，
 * 避免 5 套 × 55 槽 = 275 个硬编码色值导致维护失控。
 * ──────────────────────────────────────────────────────────────────────────── */

export type TVThemeColorId = 'aurora' | 'walkman' | 'sakura' | 'ocean' | 'amber'

export interface TVThemeColorOption {
  id: TVThemeColorId
  label: string
}

export const TV_THEME_COLOR_OPTIONS: TVThemeColorOption[] = [
  { id: 'aurora', label: '极光' },
  { id: 'walkman', label: '随身听' },
  { id: 'sakura', label: '樱' },
  { id: 'ocean', label: '深海' },
  { id: 'amber', label: '琥珀' },
]

/** 主题种子色：底色、强调色与文案色 */
export interface TVThemeSeed {
  /** 深色模式的画布底色 */
  bgDeep: string
  /** 强调色（焦点环、进度条、选中态） */
  accent: string
  /** 主文字色 */
  text: string
  /** 次文字色 */
  subtext: string
  /** 弱化文字色 */
  dimText: string
  /** 深色模式下的焦点表面（一般用珍珠白，保证对比度） */
  focusSurface?: string
}

export const TV_THEME_SEEDS: Record<TVThemeColorId, TVThemeSeed> = {
  // 默认：深蓝 + 天蓝（与现有配色完全一致，保证老用户升级无感）
  aurora: {
    bgDeep: '#070911',
    accent: '#4DA3FF',
    text: '#F5F7FA',
    subtext: '#B4BCCB',
    dimText: '#788296',
  },
  // 随身听：近黑 + 薄荷绿（色值取自 walkman-tv 1.4.7 的 resources.arsc）
  walkman: {
    bgDeep: '#0A0D14',
    accent: '#4ADE80',
    text: '#F2F7F4',
    subtext: '#AEBDB7',
    dimText: '#74857E',
  },
  // 樱：暗紫 + 粉
  sakura: {
    bgDeep: '#12101A',
    accent: '#FF7EB6',
    text: '#F8F4F8',
    subtext: '#C4B4C6',
    dimText: '#8A7B8F',
  },
  // 深海：墨绿 + 青
  ocean: {
    bgDeep: '#061318',
    accent: '#22D3EE',
    text: '#EFF9FB',
    subtext: '#A9C2C9',
    dimText: '#6E8891',
  },
  // 琥珀：咖褐 + 金
  amber: {
    bgDeep: '#14100A',
    accent: '#F5C451',
    text: '#FBF6EC',
    subtext: '#C6B695',
    dimText: '#8B7D63',
  },
}

/* ── 颜色运算工具（零依赖，纯函数，可单测） ── */

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** #RRGGBB → {r,g,b} */
export const hexToRgb = (hex: string): { r: number, g: number, b: number } => {
  const raw = hex.replace('#', '')
  const full = raw.length === 3 ? raw.split('').map(c => c + c).join('') : raw
  return {
    r: parseInt(full.slice(0, 2), 16) || 0,
    g: parseInt(full.slice(2, 4), 16) || 0,
    b: parseInt(full.slice(4, 6), 16) || 0,
  }
}

/** {r,g,b} → #RRGGBB */
export const rgbToHex = (r: number, g: number, b: number): string => {
  const hex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0')
  return `#${hex(r)}${hex(g)}${hex(b)}`.toUpperCase()
}

/** rgba(...) 字符串，便于统一生成半透明层 */
export const rgbaOf = (hex: string, alpha: number): string => {
  const { r, g, b } = hexToRgb(hex)
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1)})`
}

/** 按比例把颜色推向白色（amount>0）或黑色（amount<0），用于生成 hover/active 变体 */
export const shadeColor = (hex: string, amount: number): string => {
  const { r, g, b } = hexToRgb(hex)
  if (amount >= 0) {
    return rgbToHex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount)
  }
  const k = 1 + amount
  return rgbToHex(r * k, g * k, b * k)
}

/** 计算颜色相对亮度（WCAG 近似），用于自动判断该配深字还是浅字 */
export const relativeLuminance = (hex: string): number => {
  const { r, g, b } = hexToRgb(hex)
  const channel = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** 根据强调色亮度决定焦点态上该用深色字还是白色字，保证任何主题都可读 */
export const pickReadableTextColor = (bgHex: string): 'light' | 'dark' =>
  relativeLuminance(bgHex) > 0.45 ? 'dark' : 'light'

/** 深色模式下 `focusBg` 统一用珍珠白（与现有设计规范一致），文字用深墨黑 */
const PEAK_SURFACE_LIGHT = '#F7F9FC'
const PEAK_SURFACE_DARK_TEXT = '#0B101B'
const PEAK_SURFACE_DARK_SUBTEXT = '#475569'

/** 由种子构建深色色板：保持 55 个语义槽的名字不变，只替换色值 */
export const buildTVDarkPalette = (seed: TVThemeSeed): TVPalette => {
  const accent = seed.accent
  const dimmerAccent = shadeColor(accent, 0.28)
  return {
    isLight: false,
    bgDeep: seed.bgDeep,
    text: seed.text,
    subtext: seed.subtext,
    dimText: seed.dimText,
    accent,
    accentText: dimmerAccent,
    accentBg: rgbaOf(accent, 0.18),
    accentBorder: rgbaOf(accent, 0.48),
    glass: 'rgba(255,255,255,0.085)',
    glassAccent: rgbaOf(accent, 0.14),
    glassAccentBorder: rgbaOf(accent, 0.26),
    panelBg: rgbaOf(seed.bgDeep, 0.62),
    cardBg: 'rgba(255,255,255,0.072)',
    rowBg: 'rgba(255,255,255,0.055)',
    subtleBg: 'rgba(255,255,255,0.048)',
    pillBg: 'rgba(255,255,255,0.09)',
    pillActiveBg: rgbaOf(accent, 0.22),
    pillActiveBorder: rgbaOf(accent, 0.56),
    border: 'rgba(255,255,255,0.14)',
    line: 'rgba(255,255,255,0.10)',
    dangerText: '#FFD1D1',
    dangerBg: 'rgba(255,95,95,0.16)',
    dangerBorder: 'rgba(255,95,95,0.44)',
    warnText: '#FFE4A8',
    warnBg: 'rgba(245,196,81,0.16)',
    warnBorder: 'rgba(245,196,81,0.42)',
    focusBg: PEAK_SURFACE_LIGHT,
    focusText: PEAK_SURFACE_DARK_TEXT,
    focusSubtext: PEAK_SURFACE_DARK_SUBTEXT,
    focusAccent: shadeColor(accent, -0.35),
    focusBorder: '#FFFFFF',
    focusRing: '#FFFFFF',
    focusSurfaceBg: PEAK_SURFACE_LIGHT,
    focusSurfaceBorder: '#FFFFFF',
    focusSurfaceText: PEAK_SURFACE_DARK_TEXT,
    focusSurfaceSubtext: PEAK_SURFACE_DARK_SUBTEXT,
    focusSurfaceAccent: shadeColor(accent, -0.35),
    focusSurfacePillBg: 'rgba(11,16,27,0.10)',
    focusSurfacePillBorder: 'rgba(11,16,27,0.16)',
    focusSurfacePillText: PEAK_SURFACE_DARK_TEXT,
    focusDangerBg: '#FF4D4F',
    focusWarnBg: '#F5C451',
    focusWarnText: PEAK_SURFACE_DARK_TEXT,
    modalBackdrop: rgbaOf(seed.bgDeep, 0.92),
    modalCardBg: shadeColor(seed.bgDeep, 0.08),
    inputBg: 'rgba(255,255,255,0.085)',
    trackOff: 'rgba(255,255,255,0.18)',
    trackOffFocused: 'rgba(11,16,27,0.22)',
    thumbOff: 'rgba(245,247,250,0.72)',
    coverSurface: rgbaOf(accent, 0.15),
    tabInactiveText: rgbaOf(seed.text, 0.72),
    tabActiveBg: 'rgba(255,255,255,0.14)',
    tabActiveBorder: 'rgba(255,255,255,0.24)',
    posterTitle: rgbaOf(seed.text, 0.90),
    posterTitleFocused: '#FFFFFF',
  }
}

/** 由种子构建浅色色板：底色偏亮、强调色自动加深保证在白底上可读 */
export const buildTVLightPalette = (seed: TVThemeSeed): TVPalette => {
  // 浅色模式下强调色必须足够深，否则白底上几乎看不见
  const accent = relativeLuminance(seed.accent) > 0.42 ? shadeColor(seed.accent, -0.42) : seed.accent
  const accentDeep = shadeColor(accent, -0.22)
  const focusText = pickReadableTextColor(accent) === 'dark' ? '#0B101B' : '#FFFFFF'
  return {
    isLight: true,
    bgDeep: '#F2F4F8',
    text: '#141824',
    subtext: '#4B5568',
    dimText: '#717C90',
    accent,
    accentText: accentDeep,
    accentBg: rgbaOf(accent, 0.10),
    accentBorder: rgbaOf(accent, 0.30),
    glass: 'rgba(255,255,255,0.68)',
    glassAccent: rgbaOf(accent, 0.10),
    glassAccentBorder: rgbaOf(accent, 0.22),
    panelBg: 'rgba(255,255,255,0.64)',
    cardBg: 'rgba(255,255,255,0.74)',
    rowBg: 'rgba(255,255,255,0.70)',
    subtleBg: 'rgba(255,255,255,0.52)',
    pillBg: 'rgba(255,255,255,0.82)',
    pillActiveBg: rgbaOf(accent, 0.13),
    pillActiveBorder: rgbaOf(accent, 0.38),
    border: 'rgba(15,23,42,0.09)',
    line: 'rgba(15,23,42,0.07)',
    dangerText: '#C62828',
    dangerBg: 'rgba(229,57,53,0.10)',
    dangerBorder: 'rgba(229,57,53,0.30)',
    warnText: '#B45309',
    warnBg: 'rgba(217,119,6,0.11)',
    warnBorder: 'rgba(217,119,6,0.32)',
    focusBg: accent,
    focusText,
    focusSubtext: rgbaOf(focusText, 0.86),
    focusAccent: focusText,
    focusBorder: shadeColor(accent, 0.35),
    focusRing: accent,
    focusSurfaceBg: '#FFFFFF',
    focusSurfaceBorder: accent,
    focusSurfaceText: '#0F172A',
    focusSurfaceSubtext: '#475569',
    focusSurfaceAccent: accent,
    focusSurfacePillBg: rgbaOf(accent, 0.11),
    focusSurfacePillBorder: rgbaOf(accent, 0.34),
    focusSurfacePillText: accentDeep,
    focusDangerBg: '#E53935',
    focusWarnBg: '#F59E0B',
    focusWarnText: '#0B101B',
    modalBackdrop: 'rgba(15,23,42,0.38)',
    modalCardBg: 'rgba(255,255,255,0.97)',
    inputBg: 'rgba(255,255,255,0.86)',
    trackOff: 'rgba(15,23,42,0.16)',
    trackOffFocused: 'rgba(15,23,42,0.22)',
    thumbOff: '#FFFFFF',
    coverSurface: 'rgba(226,232,240,0.86)',
    tabInactiveText: '#4B5568',
    tabActiveBg: rgbaOf(accent, 0.12),
    tabActiveBorder: rgbaOf(accent, 0.32),
    posterTitle: '#141824',
    posterTitleFocused: accentDeep,
  }
}

/** 规范化主题色 id，非法值回退到默认 aurora（老用户升级后视觉不变） */
export const resolveTVThemeColor = (raw?: string | null): TVThemeColorId => {
  const hit = TV_THEME_COLOR_OPTIONS.find(opt => opt.id === raw)
  return hit ? hit.id : 'aurora'
}

/**
 * 按「明暗 + 配色」取完整色板。
 *
 * v1.9.35（P7-b）**必须带缓存**：buildTVDarkPalette / buildTVLightPalette 每次调用都会
 * 新建一个 55 键的对象。全端有上百个组件调 useTVTheme()，若不缓存：
 *   - 每个组件拿到的 palette 引用都不同 → 依赖 palette 的 memo/useCallback 全部失效；
 *   - 队列列表 renderItem 的依赖里含 palette → 任意父组件重渲染都会生成新的 renderItem，
 *     FlatList 于是全量重绘可见行，长按连发时直接卡死。
 * 色板是纯函数产物（输入只有 isLight + themeColor），按这对键缓存即可恒定同一引用。
 */
const paletteCache = new Map<string, TVPalette>()

export const getTVPalette = (
  isLight: boolean,
  themeColor: TVThemeColorId = 'aurora',
): TVPalette => {
  const key = `${isLight ? 'light' : 'dark'}|${themeColor}`
  const cached = paletteCache.get(key)
  if (cached) return cached
  const seed = TV_THEME_SEEDS[themeColor] ?? TV_THEME_SEEDS.aurora
  const palette = isLight ? buildTVLightPalette(seed) : buildTVDarkPalette(seed)
  paletteCache.set(key, palette)
  return palette
}
