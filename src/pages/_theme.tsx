import { alpha } from '@mui/material'

import getSystem from '@/utils/get-system'

const OS = getSystem()

const BASE_FONT_FAMILY = `'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", Roboto, "Helvetica Neue", Arial, sans-serif, "Apple Color Emoji"${
  OS === 'windows' ? ', twemoji mozilla' : ''
}`

export type ThemePresetId = 'default' | 'new'

export const THEME_PRESET_IDS: readonly ThemePresetId[] = ['new', 'default']

export const NEW_THEME_ACCENT_SWATCHES = [
  '#007AFF', // Stock Clash Blue
  '#5E5CE6', // Indigo (Default)
  '#10B981', // Emerald
  '#0D9488', // Teal
  '#EC4899', // Rose
  '#F59E0B', // Amber
] as const

export const NEW_THEME_DEFAULT_ACCENT = NEW_THEME_ACCENT_SWATCHES[1]

export interface ThemePaletteTokens {
  primary_color: string
  secondary_color: string
  primary_text: string
  secondary_text: string
  info_color: string
  error_color: string
  warning_color: string
  success_color: string
  background_color: string
  font_family: string
}

export interface ThemeSurfaceTokens {
  shellBg: string
  pageBg: string
  cardBg: string
  insetBg: string
  elevatedBg: string
  inputBg: string
  dividerColor: string
  shellDividerColor: string
  cardDividerColor: string
  borderColor: string
  cardBorder: string
  subtleBorder: string
  selectionColor: string
  textSelectionBg: string
  textSelectionColor: string
  scrollerColor: string
  scrollbarBg: string
  scrollbarThumb: string
  scrollbarThumbHover: string
  windowBorderColor: string
  navSelectedBg: string
  navSelectedColor: string
  navHoverBg: string
  primaryTextAccent: string
  glassBg: string
  glassBackdrop: string
  glassBorder: string
  shapeRadius: number
  pageCornerRadius: number
  cardRadius: number
  innerRadius: number
  dialogRadius: number
  buttonRadius: number
  inputRadius: number
  navItemRadius: number
  chipRadius: number
  cardShadow: string
  dialogShadow: string
}

// default theme setting
export const defaultTheme: ThemePaletteTokens = {
  primary_color: '#007AFF',
  secondary_color: '#FC9B76',
  primary_text: '#000000',
  secondary_text: '#3C3C4399',
  info_color: '#007AFF',
  error_color: '#FF3B30',
  warning_color: '#FF9500',
  success_color: '#06943D',
  background_color: '#F5F5F5',
  font_family: BASE_FONT_FAMILY,
}

// dark mode
export const defaultDarkTheme: ThemePaletteTokens = {
  ...defaultTheme,
  primary_color: '#0A84FF',
  secondary_color: '#FF9F0A',
  primary_text: '#FFFFFF',
  background_color: '#2E303D',
  secondary_text: '#EBEBF599',
  info_color: '#0A84FF',
  error_color: '#FF453A',
  warning_color: '#FF9F0A',
  success_color: '#30D158',
}

interface OklchColor {
  l: number
  c: number
  h: number
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

export const normalizeHexColor = (input?: string | null): string | null => {
  if (!input) return null
  const trimmed = input.trim()
  const shortMatch = /^#([0-9a-fA-F]{3})$/.exec(trimmed)
  if (shortMatch) {
    const [r, g, b] = shortMatch[1]
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase()
  }
  const fullMatch = /^#([0-9a-fA-F]{6})$/.exec(trimmed)
  if (fullMatch) {
    return `#${fullMatch[1].toUpperCase()}`
  }
  return null
}

const hexToRgb = (hex: string): { r: number; g: number; b: number } => {
  const normalized = normalizeHexColor(hex) ?? NEW_THEME_DEFAULT_ACCENT
  const intVal = Number.parseInt(normalized.slice(1), 16)
  return {
    r: (intVal >> 16) & 255,
    g: (intVal >> 8) & 255,
    b: intVal & 255,
  }
}

const srgbChannelToLinear = (c255: number): number => {
  const c = c255 / 255
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

const linearToSrgbChannel = (c: number): number => {
  const clamped = clamp(c, 0, 1)
  return clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055
}

// Björn Ottosson's OKLab / OKLCH conversion (used by Material 3 / Tailwind v4 / Radix)
const hexToOklch = (hex: string): OklchColor => {
  const { r: r255, g: g255, b: b255 } = hexToRgb(hex)
  const r = srgbChannelToLinear(r255)
  const g = srgbChannelToLinear(g255)
  const b = srgbChannelToLinear(b255)

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)

  const okL = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const okA = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const okB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s

  const c = Math.hypot(okA, okB)
  let h = (Math.atan2(okB, okA) * 180) / Math.PI
  if (h < 0) h += 360

  return { l: okL, c, h: c < 0.001 ? 265 : h }
}

const oklchToLinearRgb = (
  okL: number,
  okC: number,
  okH: number,
): { r: number; g: number; b: number } => {
  const hRad = (okH * Math.PI) / 180
  const okA = okC * Math.cos(hRad)
  const okB = okC * Math.sin(hRad)

  const l_ = okL + 0.3963377774 * okA + 0.2158037573 * okB
  const m_ = okL - 0.1055613458 * okA - 0.0638541728 * okB
  const s_ = okL - 0.0894841775 * okA - 1.291485548 * okB

  const l = l_ * l_ * l_
  const m = m_ * m_ * m_
  const s = s_ * s_ * s_

  return {
    r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  }
}

const isInSrgbGamut = (rgb: { r: number; g: number; b: number }): boolean =>
  rgb.r >= -0.0005 &&
  rgb.r <= 1.0005 &&
  rgb.g >= -0.0005 &&
  rgb.g <= 1.0005 &&
  rgb.b >= -0.0005 &&
  rgb.b <= 1.0005

// Gamut-maps chroma in OKLCH while preserving perceptual lightness (L) and hue (H).
const oklchToHex = (okL: number, okC: number, okH: number): string => {
  const l = clamp(okL, 0, 1)
  const hue = ((okH % 360) + 360) % 360
  let low = 0
  let high = Math.max(0, okC)
  let rgb = oklchToLinearRgb(l, high, hue)

  if (!isInSrgbGamut(rgb)) {
    for (let i = 0; i < 14; i++) {
      const mid = (low + high) / 2
      if (isInSrgbGamut(oklchToLinearRgb(l, mid, hue))) {
        low = mid
      } else {
        high = mid
      }
    }
    rgb = oklchToLinearRgb(l, low, hue)
  }

  const toHex = (channel: number) =>
    Math.round(linearToSrgbChannel(channel) * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase()

  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`
}

const resolveNeutralSurfaceHue = (hue: number): number => {
  // Nudge pure cyan-sky hues slightly toward cobalt so dark neutral surfaces never turn muddy teal.
  if (hue >= 225 && hue <= 255) {
    return 260
  }
  return hue
}

export const getContrastInk = (hex: string): string => {
  const { r, g, b } = hexToRgb(hex)
  const luminance =
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  return luminance > 0.36 ? '#0F172A' : '#FFFFFF'
}

const buildNewPresetTokens = (
  mode: 'light' | 'dark',
  customAccent?: string | null,
  frostedGlass = true,
): { colors: ThemePaletteTokens; surfaces: ThemeSurfaceTokens } => {
  const defaultAccent = NEW_THEME_DEFAULT_ACCENT
  const accent = normalizeHexColor(customAccent) ?? defaultAccent
  const oklch = hexToOklch(accent)
  const isNeutral = oklch.c < 0.02
  const neutralHue = resolveNeutralSurfaceHue(oklch.h)
  const chromaFactor = isNeutral ? 0.14 : clamp(oklch.c / 0.19, 0.72, 1.15)

  const effectivePrimary =
    customAccent != null && normalizeHexColor(customAccent)
      ? accent
      : defaultAccent

  // Harmonized secondary & info roles with slightly richer chroma at constant perceptual lightness (OKLCH L).
  const secondaryColor = oklchToHex(
    mode === 'light' ? 0.56 : 0.74,
    isNeutral ? 0.04 : 0.165 * chromaFactor,
    oklch.h + 32,
  )

  const rawInfoHue = (oklch.h + 342) % 360
  const infoHue = rawInfoHue >= 195 && rawInfoHue < 235 ? 242 : rawInfoHue
  const infoColor = oklchToHex(
    mode === 'light' ? 0.54 : 0.72,
    isNeutral ? 0.11 : 0.155 * chromaFactor,
    infoHue,
  )

  if (mode === 'light') {
    // Material 3-inspired Light Tonal Surface Ladder (borderless, separated purely by tonal steps)
    const shellBg = oklchToHex(0.918, 0.024 * chromaFactor, neutralHue)
    const pageBg = oklchToHex(0.954, 0.015 * chromaFactor, neutralHue)
    const cardBg = '#FFFFFF'
    const elevatedBg = '#FFFFFF'
    const insetBg = oklchToHex(0.936, 0.024 * chromaFactor, neutralHue)
    const inputBg = oklchToHex(0.942, 0.02 * chromaFactor, neutralHue)
    const primaryText = oklchToHex(0.205, 0.024 * chromaFactor, neutralHue)
    const secondaryText = oklchToHex(0.485, 0.044 * chromaFactor, neutralHue)
    const primaryTextAccent = oklchToHex(
      0.47,
      isNeutral ? 0.02 : 0.195 * chromaFactor,
      oklch.h,
    )
    const navSelectedBg = alpha(effectivePrimary, 0.14)
    const navSelectedColor = oklchToHex(
      0.42,
      isNeutral ? 0.02 : 0.185 * chromaFactor,
      oklch.h,
    )
    const textSelectionBg = oklchToHex(
      0.54,
      isNeutral ? 0.03 : 0.195 * chromaFactor,
      oklch.h,
    )
    const textSelectionColor = getContrastInk(textSelectionBg)

    return {
      colors: {
        primary_color: effectivePrimary,
        secondary_color: secondaryColor,
        primary_text: primaryText,
        secondary_text: secondaryText,
        info_color: infoColor,
        error_color: '#D92D20',
        warning_color: '#C25E00',
        success_color: '#15803D',
        background_color: shellBg,
        font_family: BASE_FONT_FAMILY,
      },
      surfaces: {
        shellBg,
        pageBg,
        cardBg,
        insetBg,
        elevatedBg,
        inputBg,
        dividerColor: 'rgba(15, 23, 42, 0.07)',
        shellDividerColor: 'transparent',
        cardDividerColor: 'rgba(15, 23, 42, 0.06)',
        borderColor: 'rgba(15, 23, 42, 0.14)',
        cardBorder: 'none',
        subtleBorder: 'none',
        selectionColor: alpha(effectivePrimary, 0.18),
        textSelectionBg,
        textSelectionColor,
        scrollerColor: alpha(primaryText, 0.24),
        scrollbarBg: 'transparent',
        scrollbarThumb: alpha(primaryText, 0.2),
        scrollbarThumbHover: alpha(primaryText, 0.36),
        windowBorderColor: 'rgba(15, 23, 42, 0.08)',
        navSelectedBg,
        navSelectedColor,
        navHoverBg: 'rgba(15, 23, 42, 0.05)',
        primaryTextAccent,
        glassBg: frostedGlass ? 'rgba(255, 255, 255, 0.86)' : elevatedBg,
        glassBackdrop: frostedGlass ? 'blur(22px) saturate(180%)' : 'none',
        glassBorder: 'none',
        shapeRadius: 10,
        pageCornerRadius: 18,
        cardRadius: 16,
        innerRadius: 10,
        dialogRadius: 20,
        buttonRadius: 10,
        inputRadius: 10,
        navItemRadius: 99,
        chipRadius: 8,
        cardShadow: 'none',
        dialogShadow: '0 18px 42px rgba(15, 23, 42, 0.14)',
      },
    }
  }

  // Material 3-inspired Dark Tonal Surface Ladder (OKLCH L monotonically climbs with elevation):
  // shellBg (0.160) < pageBg (0.194) < cardBg (0.242) ~ elevatedBg (0.238) < insetBg (0.298)
  // inputBg (0.172) sits recessed below cardBg/elevatedBg for clean borderless inputs.
  const shellBg = oklchToHex(0.16, 0.018 * chromaFactor, neutralHue)
  const pageBg = oklchToHex(0.194, 0.022 * chromaFactor, neutralHue)
  const cardBg = oklchToHex(0.242, 0.027 * chromaFactor, neutralHue)
  const elevatedBg = oklchToHex(0.238, 0.027 * chromaFactor, neutralHue)
  const insetBg = oklchToHex(0.298, 0.035 * chromaFactor, neutralHue)
  const inputBg = oklchToHex(0.172, 0.021 * chromaFactor, neutralHue)
  const primaryText = oklchToHex(0.955, 0.014 * chromaFactor, neutralHue)
  const secondaryText = oklchToHex(0.75, 0.038 * chromaFactor, neutralHue)
  const primaryTextAccent = oklchToHex(
    0.78,
    isNeutral ? 0.02 : 0.155 * chromaFactor,
    oklch.h,
  )
  const navSelectedBg = alpha(effectivePrimary, 0.22)
  const navSelectedColor = oklchToHex(
    0.935,
    isNeutral ? 0.01 : 0.055 * chromaFactor,
    oklch.h,
  )
  const textSelectionBg = oklchToHex(
    0.58,
    isNeutral ? 0.03 : 0.19 * chromaFactor,
    oklch.h,
  )
  const textSelectionColor = getContrastInk(textSelectionBg)

  return {
    colors: {
      primary_color: effectivePrimary,
      secondary_color: secondaryColor,
      primary_text: primaryText,
      secondary_text: secondaryText,
      info_color: infoColor,
      error_color: '#FF7070',
      warning_color: '#FBBF24',
      success_color: '#4ADE80',
      background_color: shellBg,
      font_family: BASE_FONT_FAMILY,
    },
    surfaces: {
      shellBg,
      pageBg,
      cardBg,
      insetBg,
      elevatedBg,
      inputBg,
      dividerColor: 'rgba(255, 255, 255, 0.075)',
      shellDividerColor: 'transparent',
      cardDividerColor: 'rgba(255, 255, 255, 0.06)',
      borderColor: 'rgba(255, 255, 255, 0.16)',
      cardBorder: 'none',
      subtleBorder: 'none',
      selectionColor: alpha(effectivePrimary, 0.3),
      textSelectionBg,
      textSelectionColor,
      scrollerColor: alpha(primaryText, 0.24),
      scrollbarBg: 'transparent',
      scrollbarThumb: alpha(primaryText, 0.22),
      scrollbarThumbHover: alpha(primaryText, 0.38),
      windowBorderColor: 'rgba(255, 255, 255, 0.08)',
      navSelectedBg,
      navSelectedColor,
      navHoverBg: 'rgba(255, 255, 255, 0.06)',
      primaryTextAccent,
      glassBg: frostedGlass ? alpha(elevatedBg, 0.86) : elevatedBg,
      glassBackdrop: frostedGlass ? 'blur(22px) saturate(180%)' : 'none',
      glassBorder: 'none',
      shapeRadius: 10,
      pageCornerRadius: 18,
      cardRadius: 16,
      innerRadius: 10,
      dialogRadius: 20,
      buttonRadius: 10,
      inputRadius: 10,
      navItemRadius: 99,
      chipRadius: 8,
      cardShadow: 'none',
      dialogShadow: '0 20px 48px rgba(0, 0, 0, 0.48)',
    },
  }
}

const DEFAULT_SURFACE_TOKENS: Record<'light' | 'dark', ThemeSurfaceTokens> = {
  light: {
    shellBg: '#ECECEC',
    pageBg: '#ECECEC',
    cardBg: '#FFFFFF',
    insetBg: '#F5F5F5',
    elevatedBg: '#FFFFFF',
    inputBg: '#FFFFFF',
    dividerColor: 'rgba(0, 0, 0, 0.06)',
    shellDividerColor: 'rgba(0, 0, 0, 0.06)',
    cardDividerColor: 'rgba(0, 0, 0, 0.06)',
    borderColor: 'rgba(0, 0, 0, 0.12)',
    cardBorder: 'none',
    subtleBorder: '1px solid var(--primary-main)',
    selectionColor: '#F5F5F5',
    textSelectionBg: defaultTheme.primary_color,
    textSelectionColor: '#FFFFFF',
    scrollerColor: '#90939980',
    scrollbarBg: '#F1F1F1',
    scrollbarThumb: '#C1C1C1',
    scrollbarThumbHover: '#A1A1A1',
    windowBorderColor: '#CCCCCC',
    navSelectedBg: 'rgba(0, 122, 255, 0.15)',
    navSelectedColor: '#1F1F1F',
    navHoverBg: 'rgba(0, 0, 0, 0.04)',
    primaryTextAccent: defaultTheme.primary_color,
    glassBg: '#FFFFFF',
    glassBackdrop: 'none',
    glassBorder: 'none',
    shapeRadius: 10,
    pageCornerRadius: 0,
    cardRadius: 12,
    innerRadius: 10,
    dialogRadius: 12,
    buttonRadius: 10,
    inputRadius: 10,
    navItemRadius: 99,
    chipRadius: 16,
    cardShadow: 'none',
    dialogShadow: 'none',
  },
  dark: {
    shellBg: '#2E303D',
    pageBg: '#1E1F27',
    cardBg: '#282A36',
    insetBg: '#24252f',
    elevatedBg: '#2E303D',
    inputBg: 'transparent',
    dividerColor: 'rgba(255, 255, 255, 0.06)',
    shellDividerColor: 'rgba(255, 255, 255, 0.06)',
    cardDividerColor: 'rgba(255, 255, 255, 0.06)',
    borderColor: 'rgba(255, 255, 255, 0.12)',
    cardBorder: 'none',
    subtleBorder: '1px solid var(--primary-main)',
    selectionColor: '#3E3E3E',
    textSelectionBg: defaultDarkTheme.primary_color,
    textSelectionColor: '#FFFFFF',
    scrollerColor: '#555555',
    scrollbarBg: '#2E303D',
    scrollbarThumb: '#555555',
    scrollbarThumbHover: '#666666',
    windowBorderColor: '#1E1E1E',
    navSelectedBg: 'rgba(10, 132, 255, 0.35)',
    navSelectedColor: '#FFFFFF',
    navHoverBg: 'rgba(255, 255, 255, 0.06)',
    primaryTextAccent: defaultDarkTheme.primary_color,
    glassBg: '#2E303D',
    glassBackdrop: 'none',
    glassBorder: 'none',
    shapeRadius: 10,
    pageCornerRadius: 0,
    cardRadius: 12,
    innerRadius: 10,
    dialogRadius: 12,
    buttonRadius: 10,
    inputRadius: 10,
    navItemRadius: 99,
    chipRadius: 16,
    cardShadow: 'none',
    dialogShadow: 'none',
  },
}

export const resolveThemePreset = (value?: string | null): ThemePresetId => {
  if (value === 'default' || value === 'classic') {
    return 'default'
  }
  return 'new'
}

export const getPresetThemeTokens = (
  preset: ThemePresetId,
  mode: 'light' | 'dark',
  options?: {
    accentColor?: string | null
    frostedGlass?: boolean | null
  },
): { colors: ThemePaletteTokens; surfaces: ThemeSurfaceTokens } => {
  if (preset === 'new') {
    return buildNewPresetTokens(
      mode,
      options?.accentColor,
      options?.frostedGlass ?? true,
    )
  }

  return {
    colors: mode === 'light' ? defaultTheme : defaultDarkTheme,
    surfaces: DEFAULT_SURFACE_TOKENS[mode],
  }
}
