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

interface HslColor {
  h: number
  s: number
  l: number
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
  const normalized = normalizeHexColor(hex) ?? '#007AFF'
  const intVal = Number.parseInt(normalized.slice(1), 16)
  return {
    r: (intVal >> 16) & 255,
    g: (intVal >> 8) & 255,
    b: intVal & 255,
  }
}

const hexToHsl = (hex: string): HslColor => {
  const { r: r255, g: g255, b: b255 } = hexToRgb(hex)
  const r = r255 / 255
  const g = g255 / 255
  const b = b255 / 255

  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const delta = max - min

  if (delta === 0) {
    return { h: 224, s: 0, l: l * 100 }
  }

  const s = delta / (1 - Math.abs(2 * l - 1))
  let h: number
  if (max === r) {
    h = ((g - b) / delta) % 6
  } else if (max === g) {
    h = (b - r) / delta + 2
  } else {
    h = (r - g) / delta + 4
  }
  h = Math.round(h * 60)
  if (h < 0) h += 360

  return { h, s: s * 100, l: l * 100 }
}

const hslToHex = (h: number, s: number, l: number): string => {
  const hue = ((h % 360) + 360) % 360
  const sat = clamp(s, 0, 100) / 100
  const light = clamp(l, 0, 100) / 100

  const c = (1 - Math.abs(2 * light - 1)) * sat
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = light - c / 2

  let r1 = 0
  let g1 = 0
  let b1 = 0

  if (hue < 60) {
    r1 = c
    g1 = x
  } else if (hue < 120) {
    r1 = x
    g1 = c
  } else if (hue < 180) {
    g1 = c
    b1 = x
  } else if (hue < 240) {
    g1 = x
    b1 = c
  } else if (hue < 300) {
    r1 = x
    b1 = c
  } else {
    r1 = c
    b1 = x
  }

  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase()

  return `#${toHex(r1)}${toHex(g1)}${toHex(b1)}`
}

const resolveNeutralSurfaceHue = (hue: number): number => {
  // Pure sky/azure hues (like #007AFF at ~210deg) look greenish on dark surfaces
  // in sRGB HSL; nudge neutral slate surfaces toward clean cobalt (224deg).
  if (hue >= 195 && hue <= 223) {
    return 224
  }
  return hue
}

export const getContrastInk = (hex: string): string => {
  const { r, g, b } = hexToRgb(hex)
  const toLinear = (channel: number) => {
    const c = channel / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  const luminance =
    0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
  return luminance > 0.36 ? '#0F172A' : '#FFFFFF'
}

const buildNewPresetTokens = (
  mode: 'light' | 'dark',
  customAccent?: string | null,
  frostedGlass = true,
): { colors: ThemePaletteTokens; surfaces: ThemeSurfaceTokens } => {
  const defaultAccent = NEW_THEME_DEFAULT_ACCENT
  const accent = normalizeHexColor(customAccent) ?? defaultAccent
  const hsl = hexToHsl(accent)
  const isNeutral = hsl.s < 8
  const neutralHue = resolveNeutralSurfaceHue(hsl.h)

  const surfaceChromaLight = isNeutral ? 2 : clamp(hsl.s * 0.14, 5, 13)
  const surfaceChromaDark = isNeutral ? 3 : clamp(hsl.s * 0.14, 7, 14)
  const textChroma = isNeutral ? 2 : 8

  const effectivePrimary =
    customAccent != null && normalizeHexColor(customAccent)
      ? accent
      : defaultAccent

  const secondaryColor = hslToHex(
    hsl.h + 28,
    isNeutral ? 18 : clamp(hsl.s * 0.6, 38, 72),
    mode === 'light' ? 44 : 70,
  )

  const rawInfoHue = (hsl.h + 348) % 360
  const infoHue = rawInfoHue >= 175 && rawInfoHue < 208 ? 208 : rawInfoHue
  const infoColor = hslToHex(
    infoHue,
    isNeutral ? 50 : clamp(hsl.s * 0.78, 56, 86),
    mode === 'light' ? 44 : 68,
  )

  if (mode === 'light') {
    const shellBg = hslToHex(neutralHue, surfaceChromaLight, 92.4)
    const pageBg = hslToHex(neutralHue, surfaceChromaLight * 0.85, 95.6)
    const cardBg = '#FFFFFF'
    const insetBg = hslToHex(neutralHue, surfaceChromaLight, 93.2)
    const elevatedBg = '#FFFFFF'
    const inputBg = hslToHex(neutralHue, surfaceChromaLight * 0.85, 94.8)
    const primaryText = hslToHex(neutralHue, textChroma, 11)
    const secondaryText = hslToHex(neutralHue, textChroma, 38)
    const primaryTextAccent = hslToHex(
      hsl.h,
      isNeutral ? 12 : clamp(hsl.s, 54, 92),
      clamp(hsl.l - 10, 28, 44),
    )
    const navSelectedBg = alpha(effectivePrimary, 0.13)
    const navSelectedColor = primaryTextAccent
    const textSelectionBg = hslToHex(
      hsl.h,
      isNeutral ? 12 : clamp(hsl.s, 70, 95),
      44,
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
        dividerColor: 'rgba(15, 23, 42, 0.075)',
        shellDividerColor: 'transparent',
        cardDividerColor: 'rgba(15, 23, 42, 0.06)',
        borderColor: 'rgba(15, 23, 42, 0.15)',
        cardBorder: '1px solid rgba(15, 23, 42, 0.06)',
        subtleBorder: '1px solid rgba(15, 23, 42, 0.08)',
        selectionColor: alpha(effectivePrimary, 0.18),
        textSelectionBg,
        textSelectionColor,
        scrollerColor: alpha(primaryText, 0.24),
        scrollbarBg: 'transparent',
        scrollbarThumb: alpha(primaryText, 0.2),
        scrollbarThumbHover: alpha(primaryText, 0.36),
        windowBorderColor: 'rgba(15, 23, 42, 0.09)',
        navSelectedBg,
        navSelectedColor,
        navHoverBg: 'rgba(15, 23, 42, 0.05)',
        primaryTextAccent,
        glassBg: frostedGlass ? 'rgba(255, 255, 255, 0.85)' : elevatedBg,
        glassBackdrop: frostedGlass ? 'blur(22px) saturate(180%)' : 'none',
        glassBorder: '1px solid rgba(15, 23, 42, 0.08)',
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

  const shellBg = hslToHex(neutralHue, surfaceChromaDark, 8.2)
  const pageBg = hslToHex(neutralHue, surfaceChromaDark, 11.0)
  const cardBg = hslToHex(neutralHue, surfaceChromaDark * 0.92, 14.8)
  const insetBg = hslToHex(neutralHue, surfaceChromaDark * 0.9, 19.2)
  const elevatedBg = hslToHex(neutralHue, surfaceChromaDark * 0.92, 17.6)
  const primaryText = hslToHex(neutralHue, textChroma, 95)
  const secondaryText = hslToHex(neutralHue, textChroma, 72)
  const primaryTextAccent = hslToHex(
    hsl.h,
    isNeutral ? 12 : clamp(hsl.s * 0.85, 58, 92),
    clamp(hsl.l + 14, 70, 82),
  )
  const navSelectedBg = alpha(effectivePrimary, 0.2)
  const navSelectedColor = hslToHex(
    neutralHue,
    isNeutral ? 10 : clamp(hsl.s * 0.45, 28, 66),
    92,
  )
  const textSelectionBg = hslToHex(
    hsl.h,
    isNeutral ? 16 : clamp(hsl.s, 68, 92),
    46,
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
      inputBg: hslToHex(neutralHue, surfaceChromaDark * 0.85, 12.2),
      dividerColor: 'rgba(255, 255, 255, 0.075)',
      shellDividerColor: 'transparent',
      cardDividerColor: 'rgba(255, 255, 255, 0.06)',
      borderColor: 'rgba(255, 255, 255, 0.16)',
      cardBorder: '1px solid rgba(255, 255, 255, 0.06)',
      subtleBorder: '1px solid rgba(255, 255, 255, 0.08)',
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
      glassBg: frostedGlass ? alpha(elevatedBg, 0.84) : elevatedBg,
      glassBackdrop: frostedGlass ? 'blur(22px) saturate(180%)' : 'none',
      glassBorder: frostedGlass
        ? '1px solid rgba(255, 255, 255, 0.11)'
        : '1px solid rgba(255, 255, 255, 0.08)',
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
      dialogShadow: '0 20px 48px rgba(0, 0, 0, 0.5)',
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
