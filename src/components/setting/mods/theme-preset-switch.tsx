import { Button, ButtonGroup } from '@mui/material'
import { useTranslation } from 'react-i18next'

import {
  THEME_PRESET_IDS,
  resolveThemePreset,
  type ThemePresetId,
} from '@/pages/_theme'

interface Props {
  value?: string | null
  onChange?: (value: ThemePresetId) => void
}

export const ThemePresetSwitch = (props: Props) => {
  const { value, onChange } = props
  const { t } = useTranslation()
  const activePreset = resolveThemePreset(value)

  return (
    <ButtonGroup size="small" sx={{ my: '4px' }}>
      {THEME_PRESET_IDS.map((preset) => (
        <Button
          key={preset}
          variant={preset === activePreset ? 'contained' : 'outlined'}
          onClick={() => onChange?.(preset)}
          sx={{ whiteSpace: 'nowrap' }}
        >
          {t(`settings.sections.appearance.presets.${preset}`)}
        </Button>
      ))}
    </ButtonGroup>
  )
}
