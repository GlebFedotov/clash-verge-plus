import { alpha, Box, styled } from '@mui/material'

export const ProfileBox = styled(Box)(
  ({ theme, 'aria-selected': selected }) => {
    const { mode, primary, text } = theme.palette
    const key = `${mode}-${!!selected}`

    const backgroundColor = `var(--card-background-color, ${
      mode === 'light' ? '#ffffff' : '#282A36'
    })`

    const color = {
      'light-true': text.secondary,
      'light-false': text.secondary,
      'dark-true': alpha(text.secondary, 0.65),
      'dark-false': alpha(text.secondary, 0.65),
    }[key]!

    const h2color = {
      'light-true': `var(--primary-text-accent, ${primary.main})`,
      'light-false': text.primary,
      'dark-true': `var(--primary-text-accent, ${primary.main})`,
      'dark-false': text.primary,
    }[key]!

    const borderSelect = {
      'light-true': {
        boxShadow: `inset 3px 0 0 ${primary.main}`,
        width: '100%',
      },
      'light-false': {
        width: '100%',
      },
      'dark-true': {
        boxShadow: `inset 3px 0 0 ${primary.main}`,
        width: '100%',
      },
      'dark-false': {
        width: '100%',
      },
    }[key]

    return {
      position: 'relative',
      display: 'block',
      cursor: 'pointer',
      textAlign: 'left',
      padding: '8px 16px',
      boxSizing: 'border-box',
      backgroundColor,
      border: 'var(--card-border, none)',
      boxShadow: 'var(--shadow-card, none)',
      ...borderSelect,
      borderRadius: 'var(--card-radius, 8px)',
      color,
      '& h2': { color: h2color },
      '[data-theme-preset="new"] &': {
        padding: '12px 16px',
      },
    }
  },
)
