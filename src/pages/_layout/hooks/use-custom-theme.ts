import { alpha, createTheme, Theme as MuiTheme, Shadows } from '@mui/material'
import {
  getCurrentWebviewWindow,
  WebviewWindow,
} from '@tauri-apps/api/webviewWindow'
import { Theme as TauriOsTheme } from '@tauri-apps/api/window'
import { useEffect, useMemo } from 'react'

import { DialogTransition } from '@/components/base/dialog-transition'
import { useVerge } from '@/hooks/use-verge'
import {
  getContrastInk,
  getPresetThemeTokens,
  normalizeHexColor,
  resolveThemePreset,
  type ThemePresetId,
  type ThemeSurfaceTokens,
} from '@/pages/_theme'
import { useSetThemeMode, useThemeMode } from '@/services/states'
import getSystem from '@/utils/get-system'

const CSS_INJECTION_SCOPE_ROOT = '[data-css-injection-root]'
const CSS_INJECTION_SCOPE_LIMIT =
  ':is(.monaco-editor .view-lines, .monaco-editor .view-line, .monaco-editor .margin, .monaco-editor .margin-view-overlays, .monaco-editor .view-overlays, .monaco-editor [class^="mtk"], .monaco-editor [class*=" mtk"])'
const TOP_LEVEL_AT_RULES = [
  '@charset',
  '@import',
  '@namespace',
  '@font-face',
  '@keyframes',
  '@counter-style',
  '@page',
  '@property',
  '@font-feature-values',
  '@color-profile',
]
let cssScopeSupport: boolean | null = null

const canUseCssScope = () => {
  if (cssScopeSupport !== null) {
    return cssScopeSupport
  }
  try {
    const testStyle = document.createElement('style')
    testStyle.textContent = '@scope (:root) { }'
    document.head.appendChild(testStyle)
    cssScopeSupport = !!testStyle.sheet?.cssRules?.length
    document.head.removeChild(testStyle)
  } catch {
    cssScopeSupport = false
  }
  return cssScopeSupport
}

const wrapCssInjectionWithScope = (css?: string) => {
  if (!css?.trim()) {
    return ''
  }
  const lowerCss = css.toLowerCase()
  const hasTopLevelOnlyRule = TOP_LEVEL_AT_RULES.some((rule) =>
    lowerCss.includes(rule),
  )
  if (hasTopLevelOnlyRule) {
    return null
  }
  const scopeRoot = CSS_INJECTION_SCOPE_ROOT
  const scopeLimit = `${CSS_INJECTION_SCOPE_LIMIT} > *`
  return `@scope (${scopeRoot}) to (${scopeLimit}) {
${css}
}`
}

const DIALOG_TRANSITION_EASING = {
  enter: 'cubic-bezier(0.2, 0, 0, 1)',
  exit: 'cubic-bezier(0.4, 0, 1, 1)',
} as const

const UI_TRANSITION_DURATIONS = {
  shortest: 65,
  shorter: 80,
  short: 90,
  standard: 95,
  complex: 100,
  enteringScreen: 100,
  leavingScreen: 85,
} as const

const OVERLAY_TRANSITION_DURATION = {
  enter: 100,
  exit: 85,
} as const

const MENU_TRANSITION_DURATION = {
  enter: 95,
  exit: 85,
} as const

const COLLAPSE_TRANSITION_DURATION = {
  enter: 100,
  exit: 85,
} as const

const TOOLTIP_TRANSITION_DURATION = {
  enter: 85,
  exit: 70,
} as const

const buildComponentsOverrides = (
  preset: ThemePresetId,
  surfaces: ThemeSurfaceTokens,
  primaryMain: string,
  textPrimary: string,
  lightMode: boolean,
): MuiTheme['components'] => {
  if (preset === 'default') {
    return {
      MuiDialog: {
        defaultProps: {
          slots: {
            transition: DialogTransition,
          },
          transitionDuration: OVERLAY_TRANSITION_DURATION,
        },
      },
      MuiMenu: {
        defaultProps: {
          transitionDuration: MENU_TRANSITION_DURATION,
          slotProps: {
            transition: {
              easing: DIALOG_TRANSITION_EASING,
            },
          },
        },
      },
      MuiPopover: {
        defaultProps: {
          transitionDuration: MENU_TRANSITION_DURATION,
          slotProps: {
            transition: {
              easing: DIALOG_TRANSITION_EASING,
            },
          },
        },
      },
      MuiSelect: {
        defaultProps: {
          MenuProps: {
            transitionDuration: MENU_TRANSITION_DURATION,
            slotProps: {
              transition: {
                easing: DIALOG_TRANSITION_EASING,
              },
            },
          },
        },
      },
      MuiCollapse: {
        defaultProps: {
          timeout: COLLAPSE_TRANSITION_DURATION,
        },
      },
      MuiSnackbar: {
        defaultProps: {
          transitionDuration: OVERLAY_TRANSITION_DURATION,
        },
      },
      MuiTooltip: {
        defaultProps: {
          slotProps: {
            transition: { timeout: TOOLTIP_TRANSITION_DURATION },
          },
        },
      },
    }
  }

  const frostedGlassActive = surfaces.glassBackdrop !== 'none'
  const glassSurfaceStyles = {
    backgroundImage: 'none',
    backgroundColor: surfaces.glassBg,
    backdropFilter: surfaces.glassBackdrop,
    WebkitBackdropFilter: surfaces.glassBackdrop,
    border: surfaces.glassBorder,
    boxShadow: surfaces.dialogShadow,
    ...(frostedGlassActive && {
      isolation: 'isolate' as const,
      willChange: 'opacity, transform',
    }),
  }

  return {
    MuiButtonBase: {
      styleOverrides: {
        root: {
          '&:not(.MuiSwitch-switchBase)': {
            transition: 'none',
          },
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: surfaces.buttonRadius,
          textTransform: 'none',
          fontWeight: 600,
          boxShadow: 'none',
          transition: 'none',
          '&:hover': {
            boxShadow: 'none',
          },
          '&.MuiButton-containedPrimary:hover': {
            backgroundColor: alpha(primaryMain, lightMode ? 0.88 : 0.86),
          },
        },
        outlined: {
          borderColor: surfaces.borderColor,
          color: textPrimary,
          '&:hover': {
            borderColor: alpha(primaryMain, 0.65),
            backgroundColor: alpha(primaryMain, lightMode ? 0.08 : 0.14),
          },
        },
        text: {
          '&.MuiButton-colorPrimary': {
            color: surfaces.primaryTextAccent,
          },
          '&:hover': {
            backgroundColor: alpha(primaryMain, lightMode ? 0.09 : 0.14),
          },
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 600,
          transition: 'none',
          '&.Mui-selected': {
            color: surfaces.primaryTextAccent,
          },
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          borderRadius: surfaces.buttonRadius,
          transition: 'none',
          '&:hover': {
            backgroundColor: alpha(textPrimary, lightMode ? 0.08 : 0.11),
          },
        },
      },
    },
    MuiSwitch: {
      styleOverrides: {
        root: {
          overflow: 'visible',
          flexShrink: 0,
        },
        switchBase: {
          transition: 'transform 180ms cubic-bezier(0.4, 0, 0.2, 1)',
          '&:hover': {
            backgroundColor: 'transparent',
          },
          '&.Mui-checked + .MuiSwitch-track': {
            backgroundColor: primaryMain,
            opacity: 1,
          },
        },
        track: {
          borderRadius: 9999,
          opacity: 1,
          backgroundColor: lightMode
            ? 'rgba(15, 23, 42, 0.2)'
            : 'rgba(255, 255, 255, 0.22)',
          transition:
            'background-color 180ms cubic-bezier(0.4, 0, 0.2, 1), opacity 180ms ease',
        },
      },
    },
    MuiButtonGroup: {
      styleOverrides: {
        root: {
          borderRadius: surfaces.buttonRadius,
          boxShadow: 'none',
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: surfaces.cardRadius,
          backgroundImage: 'none',
          backgroundColor: surfaces.cardBg,
          border: surfaces.cardBorder,
          boxShadow: 'none',
        },
      },
    },
    MuiDialog: {
      defaultProps: {
        slots: {
          transition: DialogTransition,
        },
        transitionDuration: OVERLAY_TRANSITION_DURATION,
      },
      styleOverrides: {
        paper: {
          borderRadius: surfaces.dialogRadius,
          ...glassSurfaceStyles,
        },
      },
    },
    MuiDialogTitle: {
      styleOverrides: {
        root: {
          padding: '18px 24px 12px',
          fontWeight: 700,
          fontSize: '1.08rem',
        },
      },
    },
    MuiDialogContent: {
      styleOverrides: {
        root: {
          padding: '12px 24px',
        },
      },
    },
    MuiDialogActions: {
      styleOverrides: {
        root: {
          padding: '12px 24px 18px',
          gap: '8px',
        },
      },
    },
    MuiMenu: {
      defaultProps: {
        transitionDuration: MENU_TRANSITION_DURATION,
        slotProps: {
          transition: {
            easing: DIALOG_TRANSITION_EASING,
          },
        },
      },
      styleOverrides: {
        paper: {
          borderRadius: 14,
          ...glassSurfaceStyles,
        },
      },
    },
    MuiPopover: {
      defaultProps: {
        transitionDuration: MENU_TRANSITION_DURATION,
        slotProps: {
          transition: {
            easing: DIALOG_TRANSITION_EASING,
          },
        },
      },
      styleOverrides: {
        paper: {
          borderRadius: 14,
          ...glassSurfaceStyles,
        },
      },
    },
    MuiSelect: {
      defaultProps: {
        MenuProps: {
          transitionDuration: MENU_TRANSITION_DURATION,
          slotProps: {
            transition: {
              easing: DIALOG_TRANSITION_EASING,
            },
          },
        },
      },
    },
    MuiCollapse: {
      defaultProps: {
        timeout: COLLAPSE_TRANSITION_DURATION,
      },
    },
    MuiSnackbar: {
      defaultProps: {
        transitionDuration: OVERLAY_TRANSITION_DURATION,
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: surfaces.inputRadius,
          backgroundColor: surfaces.inputBg,
          transition: 'none',
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: 'transparent',
            transition: 'none',
          },
          '&:hover .MuiOutlinedInput-notchedOutline': {
            borderColor: alpha(primaryMain, 0.36),
          },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
            borderColor: primaryMain,
            borderWidth: '1.5px',
          },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: surfaces.chipRadius,
          fontWeight: 500,
          transition: 'none',
        },
        outlined: {
          borderColor: surfaces.borderColor,
        },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          marginInline: 6,
          transition: 'none',
        },
      },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: {
          borderRadius: surfaces.innerRadius,
          transition: 'none',
        },
      },
    },
    MuiDivider: {
      styleOverrides: {
        root: {
          borderColor: surfaces.dividerColor,
        },
      },
    },
    MuiTooltip: {
      defaultProps: {
        slotProps: {
          transition: { timeout: TOOLTIP_TRANSITION_DURATION },
        },
      },
      styleOverrides: {
        tooltip: {
          borderRadius: 10,
          backgroundColor: frostedGlassActive
            ? alpha(lightMode ? '#1F2430' : '#262B3A', 0.9)
            : undefined,
          backdropFilter: surfaces.glassBackdrop,
          WebkitBackdropFilter: surfaces.glassBackdrop,
          ...(frostedGlassActive && {
            isolation: 'isolate' as const,
            willChange: 'opacity, transform',
          }),
        },
      },
    },
  }
}

/**
 * custom theme
 */
export const useCustomTheme = () => {
  const appWindow: WebviewWindow = useMemo(() => getCurrentWebviewWindow(), [])
  const { verge } = useVerge()
  const { theme_mode, theme_setting } = verge ?? {}
  const mode = useThemeMode()
  const setMode = useSetThemeMode()
  const userBackgroundImage = theme_setting?.background_image || ''
  const hasUserBackground = !!userBackgroundImage

  useEffect(() => {
    if (theme_mode === 'light' || theme_mode === 'dark') {
      setMode(theme_mode)
    }
  }, [theme_mode, setMode])

  useEffect(() => {
    if (theme_mode !== 'system') {
      return
    }

    let isMounted = true

    const timerId = setTimeout(() => {
      if (!isMounted) return
      appWindow
        .theme()
        .then((systemTheme) => {
          if (isMounted && systemTheme) {
            setMode(systemTheme)
          }
        })
        .catch((err) => {
          console.error('Failed to get initial system theme:', err)
        })
    }, 0)

    const unlistenPromise = appWindow.onThemeChanged(({ payload }) => {
      if (isMounted) {
        setMode(payload)
      }
    })

    return () => {
      isMounted = false
      clearTimeout(timerId)
      unlistenPromise
        .then((unlistenFn) => {
          if (typeof unlistenFn === 'function') {
            unlistenFn()
          }
        })
        .catch((err) => {
          console.error('Failed to unlisten from theme changes:', err)
        })
    }
  }, [theme_mode, appWindow, setMode])

  useEffect(() => {
    if (theme_mode === undefined) {
      return
    }

    if (theme_mode === 'system') {
      appWindow.setTheme(null).catch((err) => {
        console.error(
          'Failed to set window theme to follow system (setTheme(null)):',
          err,
        )
      })
    } else if (mode) {
      appWindow.setTheme(mode as TauriOsTheme).catch((err) => {
        console.error(`Failed to set window theme to ${mode}:`, err)
      })
    }
    if (getSystem() === 'macos' && mode) {
      const preset = resolveThemePreset(theme_setting?.theme_preset)
      const { colors } = getPresetThemeTokens(preset, mode, {
        accentColor: theme_setting?.primary_color,
        frostedGlass: theme_setting?.frosted_glass,
      })
      appWindow.setBackgroundColor(colors.background_color).catch((err) => {
        console.error('Failed to set window background:', err)
      })
    }
  }, [
    mode,
    appWindow,
    theme_mode,
    theme_setting?.theme_preset,
    theme_setting?.primary_color,
    theme_setting?.frosted_glass,
  ])

  const { theme, resolvedPreset, resolvedSurfaces, resolvedColors } =
    useMemo(() => {
      const setting = theme_setting || {}
      const preset = resolveThemePreset(setting.theme_preset)
      const { colors: dt, surfaces } = getPresetThemeTokens(preset, mode, {
        accentColor: setting.primary_color,
        frostedGlass: setting.frosted_glass,
      })
      const effectivePrimary =
        normalizeHexColor(setting.primary_color) ||
        setting.primary_color ||
        dt.primary_color
      let muiTheme: MuiTheme

      const resolvedTextPrimary =
        preset === 'new'
          ? dt.primary_text
          : setting.primary_text || dt.primary_text

      try {
        muiTheme = createTheme({
          breakpoints: {
            values: { xs: 0, sm: 650, md: 900, lg: 1200, xl: 1536 },
          },
          shape: {
            borderRadius: surfaces.shapeRadius,
          },
          transitions: {
            duration: UI_TRANSITION_DURATIONS,
          },
          palette: {
            mode,
            contrastThreshold: 3,
            primary: {
              main: effectivePrimary,
              contrastText: getContrastInk(effectivePrimary),
            },
            secondary: {
              main:
                preset === 'new'
                  ? dt.secondary_color
                  : setting.secondary_color || dt.secondary_color,
            },
            info: {
              main:
                preset === 'new'
                  ? dt.info_color
                  : setting.info_color || dt.info_color,
            },
            error: { main: setting.error_color || dt.error_color },
            warning: { main: setting.warning_color || dt.warning_color },
            success: { main: setting.success_color || dt.success_color },
            divider: surfaces.dividerColor,
            text: {
              primary: resolvedTextPrimary,
              secondary:
                preset === 'new'
                  ? dt.secondary_text
                  : setting.secondary_text || dt.secondary_text,
            },
            background: {
              paper: preset === 'new' ? surfaces.cardBg : dt.background_color,
              default: surfaces.pageBg,
            },
          },
          shadows: Array(25).fill('none') as Shadows,
          typography: {
            fontFamily: setting.font_family
              ? `${setting.font_family}, ${dt.font_family}`
              : dt.font_family,
          },
          components: buildComponentsOverrides(
            preset,
            surfaces,
            effectivePrimary,
            resolvedTextPrimary,
            mode === 'light',
          ),
        })
      } catch (e) {
        console.error('Error creating MUI theme, falling back to defaults:', e)
        muiTheme = createTheme({
          breakpoints: {
            values: { xs: 0, sm: 650, md: 900, lg: 1200, xl: 1536 },
          },
          shape: {
            borderRadius: surfaces.shapeRadius,
          },
          transitions: {
            duration: UI_TRANSITION_DURATIONS,
          },
          palette: {
            mode,
            primary: {
              main: dt.primary_color,
              contrastText: getContrastInk(dt.primary_color),
            },
            secondary: { main: dt.secondary_color },
            info: { main: dt.info_color },
            error: { main: dt.error_color },
            warning: { main: dt.warning_color },
            success: { main: dt.success_color },
            divider: surfaces.dividerColor,
            text: { primary: dt.primary_text, secondary: dt.secondary_text },
            background: {
              paper: preset === 'new' ? surfaces.cardBg : dt.background_color,
              default: surfaces.pageBg,
            },
          },
          typography: { fontFamily: dt.font_family },
          components: buildComponentsOverrides(
            preset,
            surfaces,
            dt.primary_color,
            dt.primary_text,
            mode === 'light',
          ),
        })
      }

      return {
        theme: muiTheme,
        resolvedPreset: preset,
        resolvedSurfaces: surfaces,
        resolvedColors: dt,
      }
    }, [mode, theme_setting])

  useEffect(() => {
    const setting = theme_setting || {}
    const preset = resolvedPreset
    const surfaces = resolvedSurfaces
    const dt = resolvedColors
    const frostedActive = preset === 'new' && (setting.frosted_glass ?? true)
    const rootEle = document.documentElement

    if (rootEle) {
      const resolvedPrimary = theme.palette.primary.main

      rootEle.setAttribute('data-theme', mode)
      rootEle.setAttribute('data-theme-preset', preset)
      rootEle.setAttribute(
        'data-frosted-glass',
        frostedActive ? 'true' : 'false',
      )
      rootEle.style.colorScheme = mode
      rootEle.style.accentColor = resolvedPrimary
      rootEle.style.setProperty('--divider-color', surfaces.dividerColor)
      rootEle.style.setProperty(
        '--shell-divider-color',
        surfaces.shellDividerColor,
      )
      rootEle.style.setProperty(
        '--card-divider-color',
        surfaces.cardDividerColor,
      )
      rootEle.style.setProperty('--background-color', surfaces.shellBg)
      rootEle.style.setProperty('--page-background-color', surfaces.pageBg)
      rootEle.style.setProperty('--card-background-color', surfaces.cardBg)
      rootEle.style.setProperty('--inset-background-color', surfaces.insetBg)
      rootEle.style.setProperty('--input-background-color', surfaces.inputBg)
      rootEle.style.setProperty(
        '--elevated-background-color',
        surfaces.elevatedBg,
      )
      rootEle.style.setProperty(
        '--primary-text-accent',
        surfaces.primaryTextAccent,
      )
      rootEle.style.setProperty('--border-color', surfaces.borderColor)
      rootEle.style.setProperty('--card-border', surfaces.cardBorder)
      rootEle.style.setProperty('--subtle-border', surfaces.subtleBorder)
      rootEle.style.setProperty('--selection-color', surfaces.selectionColor)
      rootEle.style.setProperty('--text-selection-bg', surfaces.textSelectionBg)
      rootEle.style.setProperty(
        '--text-selection-color',
        surfaces.textSelectionColor,
      )
      rootEle.style.setProperty('--scroller-color', surfaces.scrollerColor)
      rootEle.style.setProperty('--primary-main', resolvedPrimary)
      rootEle.style.setProperty(
        '--background-color-alpha',
        alpha(resolvedPrimary, 0.1),
      )
      rootEle.style.setProperty(
        '--window-border-color',
        surfaces.windowBorderColor,
      )
      rootEle.style.setProperty('--scrollbar-bg', surfaces.scrollbarBg)
      rootEle.style.setProperty('--scrollbar-thumb', surfaces.scrollbarThumb)
      rootEle.style.setProperty(
        '--scrollbar-thumb-hover',
        surfaces.scrollbarThumbHover,
      )
      rootEle.style.setProperty(
        '--page-corner-radius',
        `${surfaces.pageCornerRadius}px`,
      )
      rootEle.style.setProperty('--card-radius', `${surfaces.cardRadius}px`)
      rootEle.style.setProperty('--inner-radius', `${surfaces.innerRadius}px`)
      rootEle.style.setProperty('--dialog-radius', `${surfaces.dialogRadius}px`)
      rootEle.style.setProperty('--button-radius', `${surfaces.buttonRadius}px`)
      rootEle.style.setProperty(
        '--nav-item-radius',
        `${surfaces.navItemRadius}px`,
      )
      rootEle.style.setProperty('--nav-selected-bg', surfaces.navSelectedBg)
      rootEle.style.setProperty(
        '--nav-selected-color',
        surfaces.navSelectedColor,
      )
      rootEle.style.setProperty('--nav-hover-bg', surfaces.navHoverBg)
      rootEle.style.setProperty('--shadow-card', surfaces.cardShadow)
      rootEle.style.setProperty('--shadow-dialog', surfaces.dialogShadow)
      rootEle.style.setProperty('--glass-bg', surfaces.glassBg)
      rootEle.style.setProperty('--glass-backdrop', surfaces.glassBackdrop)
      rootEle.style.setProperty('--glass-border', surfaces.glassBorder)
      rootEle.style.setProperty(
        '--user-background-image',
        hasUserBackground ? `url('${userBackgroundImage}')` : 'none',
      )
      rootEle.style.setProperty(
        '--background-blend-mode',
        setting.background_blend_mode || 'normal',
      )
      rootEle.style.setProperty(
        '--background-opacity',
        setting.background_opacity !== undefined
          ? String(setting.background_opacity)
          : '1',
      )
      rootEle.setAttribute('data-css-injection-root', 'true')
    }

    let styleElement = document.querySelector('style#verge-theme')
    if (!styleElement) {
      styleElement = document.createElement('style')
      styleElement.id = 'verge-theme'
      document.head.appendChild(styleElement)
    }

    let scopedCss: string | null = null
    if (canUseCssScope() && setting.css_injection) {
      scopedCss = wrapCssInjectionWithScope(setting.css_injection)
    }
    const effectiveInjectedCss = scopedCss ?? setting.css_injection ?? ''
    const focusAndShadowRules =
      preset === 'default'
        ? `
      * {
        outline: none !important;
        box-shadow: none !important;
      }
    `
        : `
      :focus {
        outline: none;
      }
      :focus-visible {
        outline: 2px solid var(--primary-main);
        outline-offset: 2px;
      }
      .MuiButtonBase-root:not(.MuiSwitch-switchBase),
      .MuiChip-clickable {
        transition: none !important;
      }
      .MuiSwitch-switchBase,
      .MuiSwitch-switchBase:hover {
        transition: transform 200ms cubic-bezier(0.4, 0, 0.2, 1) !important;
      }
      .MuiSwitch-track {
        transition: background-color 200ms cubic-bezier(0.4, 0, 0.2, 1), opacity 200ms ease !important;
      }
      .MuiButtonBase-root:focus-visible {
        outline: none;
        box-shadow: inset 0 0 0 2px var(--primary-main);
      }
    `
    const glassFloatingRules =
      preset === 'new'
        ? `
      .MuiDialog-paper,
      .MuiMenu-paper,
      .MuiPopover-paper {
        background-color: var(--glass-bg) !important;
        backdrop-filter: var(--glass-backdrop);
        -webkit-backdrop-filter: var(--glass-backdrop);
        border: var(--glass-border);
        border-radius: var(--dialog-radius) !important;
        box-shadow: var(--shadow-dialog) !important;
      }
      .MuiMenu-paper,
      .MuiPopover-paper {
        border-radius: 14px !important;
      }
      ${
        frostedActive
          ? `
      .MuiDialog-paper,
      .MuiMenu-paper,
      .MuiPopover-paper,
      .MuiAlert-root {
        isolation: isolate;
        will-change: opacity, transform;
      }
      `
          : ''
      }
    `
        : `
      .MuiDialog-paper {
        background-color: var(--elevated-background-color) !important;
        border-radius: var(--dialog-radius) !important;
        box-shadow: var(--shadow-dialog) !important;
      }
    `
    const globalStyles = `
      /* 滚动条样式 */
      ::-webkit-scrollbar {
        width: 8px;
        height: 8px;
        background-color: var(--scrollbar-bg);
      }
      ::-webkit-scrollbar-thumb {
        background-color: var(--scrollbar-thumb);
        border-radius: 6px;
      }
      ::-webkit-scrollbar-thumb:hover {
        background-color: var(--scrollbar-thumb-hover);
      }

      /* 背景图处理 */
      body {
        font-family: ${setting.font_family ? `${setting.font_family}, ${dt.font_family}` : dt.font_family};
        background-color: var(--background-color);
        color: ${preset === 'new' ? dt.primary_text : setting.primary_text || dt.primary_text};
        ${
          hasUserBackground
            ? `
          background-image: var(--user-background-image);
          background-size: cover;
          background-position: center;
          background-attachment: fixed;
          background-blend-mode: var(--background-blend-mode);
          opacity: var(--background-opacity);
        `
            : ''
        }
      }

      /* 对话框与表面容器 */
      .MuiPaper-root {
        border-color: var(--window-border-color);
      }

      ${glassFloatingRules}

      ${focusAndShadowRules}
    `

    styleElement.innerHTML = effectiveInjectedCss + globalStyles
  }, [
    mode,
    theme,
    theme_setting,
    resolvedPreset,
    resolvedSurfaces,
    resolvedColors,
    userBackgroundImage,
    hasUserBackground,
  ])

  useEffect(() => {
    const id = setTimeout(() => {
      const dom = document.querySelector('#Gradient2')
      if (dom) {
        dom.innerHTML = `
        <stop offset="0%" stop-color="${theme.palette.primary.main}" />
        <stop offset="80%" stop-color="${theme.palette.primary.dark}" />
        <stop offset="100%" stop-color="${theme.palette.primary.dark}" />
        `
      }
    }, 0)
    return () => clearTimeout(id)
  }, [theme.palette.primary.main, theme.palette.primary.dark])

  return { theme }
}
