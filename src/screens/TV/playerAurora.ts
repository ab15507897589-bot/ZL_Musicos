/**
 * 借鉴 Coda / Apple Music 的动态流光背景调色引擎（纯逻辑，零 React Native 依赖，有单测）。
 *
 * P7-c（v1.9.35）改造：**背景底色跟主题，不再跟封面主色**。
 *
 * 旧行为：baseBg 固定 `#070911` / `#F2F4F8`，无封面时 hue 固定 222。
 * 结果是换「随身听（墨绿）」「樱（粉紫）」时，播放页底色仍然是一模一样的深蓝黑，
 * 用户感知就是「换主题没变化」。
 *
 * 新行为：
 * - baseBg 由调用方传入主题画布色（palette.playerCanvas）；
 * - 光球色以**主题强调色**为基准色相，封面主色只作为偏移微调（±22° 以内）；
 * - 没封面时用主题色相，不再回退到固定的 222°。
 */

export interface AuroraPalette {
  baseBg: string
  orb1: string
  orb2: string
  orb3: string
  orb4: string
  lyricGlow: string
  orbOpacityScale: number
}

export interface AuroraOptions {
  /** 主题画布底色（palette.playerCanvas） */
  themeCanvas: string
  /** 主题强调色（palette.accent） */
  themeAccent: string
  /** 封面主色；可空 */
  dominantColor?: string | null
  isLight?: boolean
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

/** 色相差的环形最短距离（0~180） */
const hueDistance = (a: number, b: number): number => {
  const diff = Math.abs(a - b) % 360
  return diff > 180 ? 360 - diff : diff
}

export const parseHexColor = (hex?: string | null): { r: number, g: number, b: number } | null => {
  if (typeof hex !== 'string') return null
  const clean = hex.trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null
  const n = parseInt(clean, 16)
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255,
  }
}

export const rgbToHsl = (r: number, g: number, b: number): { h: number, s: number, l: number } => {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return { h: (h * 60) % 360, s, l }
}

const hueToRgb = (p: number, q: number, tInput: number) => {
  let t = tInput
  if (t < 0) t += 1
  if (t > 1) t -= 1
  if (t < 1 / 6) return p + (q - p) * 6 * t
  if (t < 1 / 2) return q
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
  return p
}

export const hslToHex = (hDeg: number, sRaw: number, lRaw: number): string => {
  const h = (((hDeg % 360) + 360) % 360) / 360
  const s = clamp(sRaw, 0, 1)
  const l = clamp(lRaw, 0, 1)
  let r: number
  let g: number
  let b: number
  if (s === 0) {
    r = l; g = l; b = l
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s
    const p = 2 * l - q
    r = hueToRgb(p, q, h + 1 / 3)
    g = hueToRgb(p, q, h)
    b = hueToRgb(p, q, h - 1 / 3)
  }
  const toHex = (v: number) => Math.round(clamp(v * 255, 0, 255)).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

const hexToRgba = (hex: string, alpha: number) => {
  const rgb = parseHexColor(hex)
  if (!rgb) return `rgba(138,173,255,${alpha})`
  return `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`
}

/** 从主题强调色取基准色相；解析失败回退 222 */
export const resolveThemeHue = (accentHex?: string | null): number => {
  const parsed = parseHexColor(accentHex)
  if (!parsed) return 222
  const hsl = rgbToHsl(parsed.r, parsed.g, parsed.b)
  return hsl.s < 0.08 ? 222 : hsl.h
}

/**
 * 封面主色相对主题色相的偏移，限制在 ±22° 内。
 *
 * 为什么限制：如果完全跟封面，粉色主题配青铜封面会变成完全不同的观感，
 * 「我选了樱却没看到樱」。限幅后主题色相主导，封面只做同色系的轻微温度变化。
 */
export const resolveCoverHueOffset = (coverHex: string | null | undefined, themeHue: number): number => {
  const parsed = parseHexColor(coverHex)
  if (!parsed) return 0
  const hsl = rgbToHsl(parsed.r, parsed.g, parsed.b)
  if (hsl.s < 0.09) return 0
  let diff = hsl.h - themeHue
  while (diff > 180) diff -= 360
  while (diff < -180) diff += 360
  if (hueDistance(hsl.h, themeHue) > 90) {
    // 差异过大说明是撞色封面，不做偏移，保持主题本色
    return 0
  }
  return clamp(diff * 0.35, -22, 22)
}

/**
 * 构建流光色板。
 *
 * @param options 主题画布 / 主题强调色 / 封面主色 / 明暗
 */
export const buildAuroraPalette = (options: AuroraOptions): AuroraPalette => {
  const { themeCanvas, themeAccent, dominantColor, isLight = false } = options
  const themeHue = resolveThemeHue(themeAccent)
  const baseHue = themeHue + resolveCoverHueOffset(dominantColor, themeHue)
  const parsedAccent = parseHexColor(themeAccent)
  const accentHsl = parsedAccent
    ? rgbToHsl(parsedAccent.r, parsedAccent.g, parsedAccent.b)
    : { h: themeHue, s: 0.65, l: 0.45 }
  const baseSat = clamp(accentHsl.s * 1.1, 0.44, 0.88)

  if (isLight) {
    const orb1 = hslToHex(baseHue, clamp(baseSat * 0.82, 0.38, 0.78), 0.72)
    const orb2 = hslToHex(baseHue + 30, clamp(baseSat * 0.78, 0.35, 0.74), 0.75)
    const orb3 = hslToHex(baseHue - 36, clamp(baseSat * 0.72, 0.34, 0.72), 0.78)
    const orb4 = hslToHex(baseHue + 120, clamp(baseSat * 0.56, 0.28, 0.62), 0.80)
    return {
      baseBg: themeCanvas,
      orb1,
      orb2,
      orb3,
      orb4,
      lyricGlow: hexToRgba(hslToHex(baseHue, clamp(baseSat, 0.5, 0.85), 0.46), 0.24),
      orbOpacityScale: 0.62,
    }
  }

  const orb1 = hslToHex(baseHue, baseSat, 0.52)
  const orb2 = hslToHex(baseHue + 32, clamp(baseSat * 0.94, 0.42, 0.86), 0.46)
  const orb3 = hslToHex(baseHue - 38, clamp(baseSat * 0.88, 0.40, 0.84), 0.50)
  const orb4 = hslToHex(baseHue + 140, clamp(baseSat * 0.72, 0.34, 0.72), 0.36)
  return {
    baseBg: themeCanvas,
    orb1,
    orb2,
    orb3,
    orb4,
    lyricGlow: hexToRgba(orb1, 0.58),
    orbOpacityScale: 1,
  }
}

