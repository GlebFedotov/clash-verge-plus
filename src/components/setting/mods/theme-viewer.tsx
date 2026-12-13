import {
  ColorizeRounded,
  EditRounded,
  RestartAltRounded,
} from '@mui/icons-material'
import {
  Box,
  Button,
  IconButton,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Select,
  styled,
  TextField,
  Tooltip,
  Typography,
  useTheme,
} from '@mui/material'
import { useLockFn } from 'ahooks'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  BaseDialog,
  DialogRef,
  Switch,
  switchChangeValue,
} from '@/components/base'
import { EditorViewer } from '@/components/profile/editor-viewer'
import { useVerge } from '@/hooks/use-verge'
import {
  defaultTheme,
  getContrastInk,
  getPresetThemeTokens,
  NEW_THEME_ACCENT_SWATCHES,
  normalizeHexColor,
  resolveThemePreset,
} from '@/pages/_theme'
import { showNotice } from '@/services/notice-service'

import { useSettingDialog } from '../settings-search-context'

import { ThemePresetSwitch } from './theme-preset-switch'

const textProps = {
  size: 'small',
  autoComplete: 'off',
  sx: { width: 135 },
} as const

export function ThemeViewer(props: { ref?: React.Ref<DialogRef> }) {
  const { ref } = props
  const { t } = useTranslation()

  const [open, setOpen] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [cssEditorValue, setCssEditorValue] = useState('')
  const [cssEditorSavedValue, setCssEditorSavedValue] = useState('')
  const { verge, patchVerge } = useVerge()
  const { theme_setting, menu_icon } = verge ?? {}
  const [theme, setTheme] = useState(theme_setting || {})
  const [navIcon, setNavIcon] = useState<string>(menu_icon ?? 'monochrome')
  // Latest theme ref to avoid stale closures when saving CSS
  const themeRef = useRef(theme)
  useEffect(() => {
    themeRef.current = theme
  }, [theme])

  useSettingDialog(ref, 'theme-viewer', open, () => ({
    open: () => {
      setOpen(true)
      setTheme({ ...theme_setting })
      setNavIcon(menu_icon ?? 'monochrome')
    },
    close: () => setOpen(false),
  }))

  const handleChange = (field: keyof typeof theme) => (e: any) => {
    setTheme((t) => ({ ...t, [field]: e.target.value }))
  }

  const onSave = useLockFn(async () => {
    try {
      await patchVerge({
        theme_setting: theme,
        menu_icon: navIcon as IVergeConfig['menu_icon'],
      })
      setOpen(false)
    } catch (err) {
      showNotice.error(err)
    }
  })

  const { palette } = useTheme()

  const activePreset = resolveThemePreset(theme.theme_preset)
  const isNewPreset = activePreset === 'new'
  const frostedGlass = theme.frosted_glass ?? true
  const { colors: dt, surfaces: previewSurfaces } = getPresetThemeTokens(
    activePreset,
    palette.mode,
    {
      accentColor: theme.primary_color,
      frostedGlass,
    },
  )

  const effectiveAccentHex =
    normalizeHexColor(theme.primary_color) ?? dt.primary_color

  type ThemeKey = keyof typeof theme & keyof typeof defaultTheme

  const fieldDefinitions: Array<{ labelKey: string; key: ThemeKey }> = useMemo(
    () => [
      {
        labelKey: 'settings.components.verge.theme.fields.primaryColor',
        key: 'primary_color',
      },
      {
        labelKey: 'settings.components.verge.theme.fields.secondaryColor',
        key: 'secondary_color',
      },
      {
        labelKey: 'settings.components.verge.theme.fields.primaryText',
        key: 'primary_text',
      },
      {
        labelKey: 'settings.components.verge.theme.fields.secondaryText',
        key: 'secondary_text',
      },
      {
        labelKey: 'settings.components.verge.theme.fields.infoColor',
        key: 'info_color',
      },
      {
        labelKey: 'settings.components.verge.theme.fields.warningColor',
        key: 'warning_color',
      },
      {
        labelKey: 'settings.components.verge.theme.fields.errorColor',
        key: 'error_color',
      },
      {
        labelKey: 'settings.components.verge.theme.fields.successColor',
        key: 'success_color',
      },
    ],
    [],
  )

  const openCssEditor = () => {
    const nextCss = themeRef.current?.css_injection ?? ''
    setCssEditorValue(nextCss)
    setCssEditorSavedValue(nextCss)
    setEditorOpen(true)
  }

  const handleSaveCss = useLockFn(async () => {
    const prevTheme = themeRef.current || {}
    setTheme({ ...prevTheme, css_injection: cssEditorValue })
    setCssEditorSavedValue(cssEditorValue)
  })

  const renderItem = (labelKey: string, key: ThemeKey) => {
    const label = t(labelKey)
    return (
      <Item key={key} data-setting-target={labelKey}>
        <ListItemText primary={label} />
        <Round sx={{ background: theme[key] || dt[key] }} />
        <TextField
          {...textProps}
          value={theme[key] ?? ''}
          placeholder={dt[key]}
          onChange={handleChange(key)}
          onKeyDown={(e) => e.key === 'Enter' && onSave()}
        />
      </Item>
    )
  }

  return (
    <BaseDialog
      open={open}
      title={t('settings.components.verge.theme.title')}
      okBtn={t('shared.actions.save')}
      cancelBtn={t('shared.actions.cancel')}
      contentSx={{ width: 450, maxHeight: 560, overflow: 'auto', pb: 0 }}
      onClose={() => setOpen(false)}
      onCancel={() => setOpen(false)}
      onOk={onSave}
    >
      <span data-settings-dialog="theme-viewer" />
      <List sx={{ pt: 0 }}>
        <Item data-setting-target="settings.components.verge.theme.fields.themePreset">
          <ListItemText
            primary={t('settings.components.verge.theme.fields.themePreset')}
          />
          <ThemePresetSwitch
            value={activePreset}
            onChange={(preset) =>
              setTheme((prev) => ({ ...prev, theme_preset: preset }))
            }
          />
        </Item>

        <Item data-setting-target="settings.components.verge.layout.fields.navIcon">
          <ListItemText
            primary={t('settings.components.verge.layout.fields.navIcon')}
          />
          <Select
            size="small"
            value={navIcon}
            onChange={(e) => setNavIcon(String(e.target.value))}
            sx={{ width: 140, '> div': { py: '7.5px' } }}
          >
            <MenuItem value="monochrome">
              {t('settings.components.verge.layout.options.icon.monochrome')}
            </MenuItem>
            <MenuItem value="colorful">
              {t('settings.components.verge.layout.options.icon.colorful')}
            </MenuItem>
            <MenuItem value="disable">
              {t('settings.components.verge.layout.options.icon.disable')}
            </MenuItem>
          </Select>
        </Item>

        {isNewPreset ? (
          <>
            <Item data-setting-target="settings.components.verge.theme.fields.frostedGlass">
              <ListItemText
                primary={t(
                  'settings.components.verge.theme.fields.frostedGlass',
                )}
              />
              <Switch
                edge="end"
                checked={frostedGlass}
                onChange={(_, checked) =>
                  setTheme((prev) => ({
                    ...prev,
                    frosted_glass: switchChangeValue(null, checked),
                  }))
                }
              />
            </Item>

            <Item
              data-setting-target="settings.components.verge.theme.fields.accentColor"
              sx={{ alignItems: 'center' }}
            >
              <ListItemText
                primary={t(
                  'settings.components.verge.theme.fields.accentColor',
                )}
                secondary={t(
                  'settings.components.verge.theme.fields.accentColorHint',
                )}
              />
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <ColorPickerLabel
                  sx={{
                    backgroundColor: effectiveAccentHex,
                    color: getContrastInk(effectiveAccentHex),
                    boxShadow:
                      palette.mode === 'dark'
                        ? 'inset 0 0 0 1px rgba(255, 255, 255, 0.22)'
                        : 'inset 0 0 0 1px rgba(15, 23, 42, 0.14)',
                  }}
                >
                  <ColorizeRounded
                    sx={{ fontSize: 16, pointerEvents: 'none' }}
                  />
                  <HiddenColorInput
                    type="color"
                    aria-label={t(
                      'settings.components.verge.theme.fields.accentColor',
                    )}
                    value={effectiveAccentHex}
                    onChange={(e) =>
                      setTheme((prev) => ({
                        ...prev,
                        primary_color: e.target.value.toUpperCase(),
                      }))
                    }
                  />
                </ColorPickerLabel>
                <TextField
                  size="small"
                  autoComplete="off"
                  sx={{ width: 108 }}
                  value={theme.primary_color ?? ''}
                  placeholder={dt.primary_color}
                  onChange={handleChange('primary_color')}
                  onKeyDown={(e) => e.key === 'Enter' && onSave()}
                />
                {theme.primary_color && (
                  <Tooltip title={t('shared.actions.resetToDefault')}>
                    <IconButton
                      size="small"
                      aria-label={t('shared.actions.resetToDefault')}
                      onClick={() =>
                        setTheme((prev) => ({ ...prev, primary_color: null }))
                      }
                    >
                      <RestartAltRounded fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            </Item>

            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                px: 1.5,
                py: 1.25,
                my: 0.75,
                borderRadius: 2,
                backgroundColor: previewSurfaces.insetBg,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                {NEW_THEME_ACCENT_SWATCHES.map((swatch) => {
                  const isActive =
                    effectiveAccentHex.toUpperCase() === swatch.toUpperCase()
                  return (
                    <SwatchButton
                      key={swatch}
                      type="button"
                      aria-label={swatch}
                      onClick={() =>
                        setTheme((prev) => ({ ...prev, primary_color: swatch }))
                      }
                      sx={{
                        backgroundColor: swatch,
                        transform: isActive ? 'scale(1.12)' : 'none',
                        boxShadow: isActive
                          ? `0 0 0 2px ${previewSurfaces.insetBg}, 0 0 0 4px ${swatch}`
                          : 'none',
                      }}
                    />
                  )
                })}
              </Box>

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
                <PreviewDot sx={{ backgroundColor: dt.primary_color }} />
                <PreviewDot sx={{ backgroundColor: dt.secondary_color }} />
                <PreviewDot sx={{ backgroundColor: dt.info_color }} />
                <PreviewDot sx={{ backgroundColor: previewSurfaces.shellBg }} />
              </Box>
            </Box>
          </>
        ) : (
          fieldDefinitions.map((field) => renderItem(field.labelKey, field.key))
        )}

        <Item data-setting-target="settings.components.verge.theme.fields.fontFamily">
          <ListItemText
            primary={t('settings.components.verge.theme.fields.fontFamily')}
          />
          <TextField
            {...textProps}
            value={theme.font_family ?? ''}
            placeholder="Inter"
            onChange={handleChange('font_family')}
            onKeyDown={(e) => e.key === 'Enter' && onSave()}
          />
        </Item>
        <Item data-setting-target="settings.components.verge.theme.fields.cssInjection">
          <ListItemText
            primary={t('settings.components.verge.theme.fields.cssInjection')}
          />
          <Button
            data-setting-target="settings.components.verge.theme.actions.editCss"
            startIcon={<EditRounded />}
            variant="outlined"
            onClick={openCssEditor}
          >
            {t('settings.components.verge.theme.actions.editCss')}
          </Button>
          {editorOpen && (
            <EditorViewer
              open={true}
              title={t('settings.components.verge.theme.dialogs.editCssTitle')}
              value={cssEditorValue}
              language="css"
              path="theme-css.css"
              dirty={cssEditorValue !== cssEditorSavedValue}
              onChange={setCssEditorValue}
              onSave={handleSaveCss}
              onClose={() => {
                setEditorOpen(false)
              }}
            />
          )}
        </Item>
        {isNewPreset && (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: 'block', px: 0.5, pt: 0.5, pb: 1 }}
          >
            {t('settings.components.verge.theme.fields.accentAutoNotice')}
          </Typography>
        )}
      </List>
    </BaseDialog>
  )
}

const Item = styled(ListItem)(() => ({
  padding: '6px 2px',
}))

const Round = styled('div')(() => ({
  width: '24px',
  height: '24px',
  borderRadius: '18px',
  display: 'inline-block',
  marginRight: '8px',
}))

const ColorPickerLabel = styled('label')(() => ({
  position: 'relative',
  width: '30px',
  height: '30px',
  borderRadius: '50%',
  overflow: 'hidden',
  flexShrink: 0,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
}))

const HiddenColorInput = styled('input')(() => ({
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  opacity: 0,
  padding: 0,
  margin: 0,
  border: 'none',
  cursor: 'pointer',
}))

const SwatchButton = styled('button')(() => ({
  width: '20px',
  height: '20px',
  borderRadius: '9999px',
  border: 'none',
  padding: 0,
  cursor: 'pointer',
  transition: 'none',
}))

const PreviewDot = styled('div')(() => ({
  width: '12px',
  height: '12px',
  borderRadius: '9999px',
}))
