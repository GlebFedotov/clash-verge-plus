import { describe, expect, it } from 'vitest'

import {
  THEME_PRESET_IDS,
  defaultDarkTheme,
  defaultTheme,
  getPresetThemeTokens,
  normalizeHexColor,
  resolveThemePreset,
} from './_theme'

describe('theme presets', () => {
  it('resolves supported presets and maps legacy material-you to new', () => {
    expect(resolveThemePreset(undefined)).toBe('default')
    expect(resolveThemePreset(null)).toBe('default')
    expect(resolveThemePreset('shadcn')).toBe('default')
    expect(resolveThemePreset('default')).toBe('default')
    expect(resolveThemePreset('new')).toBe('new')
    expect(resolveThemePreset('material-you')).toBe('new')
  })

  it('normalizes short and full hex accent colors', () => {
    expect(normalizeHexColor('#07f')).toBe('#0077FF')
    expect(normalizeHexColor(' #10b981 ')).toBe('#10B981')
    expect(normalizeHexColor('invalid')).toBeNull()
  })

  it('keeps default preset aligned and uses stock Clash accent as default for New', () => {
    expect(getPresetThemeTokens('default', 'light').colors).toEqual(
      defaultTheme,
    )
    expect(getPresetThemeTokens('default', 'dark').colors).toEqual(
      defaultDarkTheme,
    )

    const newLight = getPresetThemeTokens('new', 'light')
    const newDark = getPresetThemeTokens('new', 'dark')

    expect(newLight.colors.primary_color).toBe(defaultTheme.primary_color)
    expect(newDark.colors.primary_color).toBe(defaultDarkTheme.primary_color)
    expect(newLight.surfaces.cardBorder).toBe('none')
    expect(newLight.surfaces.shellBg).not.toBe(newLight.surfaces.pageBg)
    expect(newLight.surfaces.pageBg).not.toBe(newLight.surfaces.cardBg)
    expect(newDark.surfaces.shellBg).not.toBe(newDark.surfaces.pageBg)
    expect(newDark.surfaces.pageBg).not.toBe(newDark.surfaces.cardBg)
  })

  it('dynamically harmonizes secondary, info and surface tints from any custom accent', () => {
    const emerald = getPresetThemeTokens('new', 'dark', {
      accentColor: '#10B981',
      frostedGlass: true,
    })
    const rose = getPresetThemeTokens('new', 'dark', {
      accentColor: '#EC4899',
      frostedGlass: false,
    })

    expect(emerald.colors.primary_color).toBe('#10B981')
    expect(rose.colors.primary_color).toBe('#EC4899')
    expect(emerald.colors.secondary_color).not.toBe(rose.colors.secondary_color)
    expect(emerald.surfaces.shellBg).not.toBe(rose.surfaces.shellBg)
    expect(emerald.surfaces.cardShadow).toBe('none')
    expect(emerald.surfaces.pageCornerRadius).toBe(18)
    expect(emerald.surfaces.glassBackdrop).toContain('blur(')
    expect(rose.surfaces.glassBackdrop).toBe('none')
    expect(emerald.colors.font_family).toContain('Inter')
    expect(emerald.surfaces.textSelectionColor).not.toBe(
      emerald.surfaces.textSelectionBg,
    )
    expect(THEME_PRESET_IDS).toEqual(['default', 'new'])
  })
})
