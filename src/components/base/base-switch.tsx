import { styled } from '@mui/material/styles'
import { default as MuiSwitch, SwitchProps } from '@mui/material/Switch'

/**
 * MUI Switch delivers the boolean as the second onChange argument, so
 * switch handlers use this adapter to stay boolean-only.
 */
export const switchChangeValue = (_event: unknown, value: boolean): boolean =>
  value

export const Switch = styled((props: SwitchProps) => (
  <MuiSwitch
    focusVisibleClassName=".Mui-focusVisible"
    disableRipple
    {...props}
  />
))(({ theme }) => ({
  width: 42,
  height: 26,
  padding: 0,
  marginRight: 1,
  '& .MuiSwitch-switchBase': {
    padding: 0,
    margin: 2,
    transition: theme.transitions.create(['transform'], {
      duration: 240,
      easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
    }),
    '&.Mui-checked': {
      transform: 'translateX(16px)',
      color: '#fff',
      '& + .MuiSwitch-track': {
        backgroundColor: theme.palette.primary.main,
        opacity: 1,
        border: 0,
      },
      '&.Mui-disabled + .MuiSwitch-track': {
        opacity: 0.5,
      },
    },
    '&.Mui-focusVisible .MuiSwitch-thumb': {
      color: '#33cf4d',
      border: '6px solid #fff',
    },
    '&.Mui-disabled .MuiSwitch-thumb': {
      color:
        theme.palette.mode === 'light'
          ? theme.palette.grey[100]
          : theme.palette.grey[600],
    },
    '&.Mui-disabled + .MuiSwitch-track': {
      opacity: theme.palette.mode === 'light' ? 0.7 : 0.3,
    },
  },
  '& .MuiSwitch-thumb': {
    boxSizing: 'border-box',
    width: 22,
    height: 22,
  },
  '& .MuiSwitch-track': {
    borderRadius: 26 / 2,
    backgroundColor: theme.palette.mode === 'light' ? '#BBBBBB' : '#39393D',
    opacity: 1,
    transition: theme.transitions.create(['background-color', 'opacity'], {
      duration: 240,
      easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
    }),
  },
  '&.MuiSwitch-sizeSmall': {
    width: 34,
    height: 20,
    padding: 0,
    '& .MuiSwitch-switchBase': {
      padding: 0,
      margin: 2,
      '&.Mui-checked': {
        transform: 'translateX(14px)',
      },
    },
    '& .MuiSwitch-thumb': {
      width: 16,
      height: 16,
    },
    '& .MuiSwitch-track': {
      borderRadius: 9999,
    },
  },
  '[data-theme-preset="new"] &:not(.MuiSwitch-sizeSmall)': {
    width: 44,
    height: 24,
    padding: 0,
    marginRight: 0,
    overflow: 'visible',
    flexShrink: 0,
    '&.MuiSwitch-edgeEnd': {
      marginRight: 0,
    },
    '& .MuiSwitch-switchBase': {
      padding: 0,
      margin: '3px',
      transition: theme.transitions.create(['transform'], {
        duration: 180,
        easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
      }),
      '&:hover': {
        backgroundColor: 'transparent',
      },
      '&.Mui-checked': {
        transform: 'translateX(20px)',
        color: '#fff',
        '& + .MuiSwitch-track': {
          backgroundColor: theme.palette.primary.main,
          opacity: 1,
          border: 'none',
        },
      },
    },
    '& .MuiSwitch-thumb': {
      width: 18,
      height: 18,
      boxShadow: '0 1px 2px rgba(0, 0, 0, 0.18)',
    },
    '& .MuiSwitch-track': {
      boxSizing: 'border-box',
      width: '100%',
      height: '100%',
      borderRadius: 9999,
      border: 'none',
      backgroundColor:
        theme.palette.mode === 'light'
          ? 'rgba(15, 23, 42, 0.18)'
          : 'rgba(255, 255, 255, 0.2)',
      opacity: 1,
      transition: theme.transitions.create(['background-color', 'opacity'], {
        duration: 180,
        easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
      }),
    },
  },
  '[data-theme-preset="new"] &.MuiSwitch-sizeSmall': {
    width: 36,
    height: 20,
    padding: 0,
    marginRight: 0,
    overflow: 'visible',
    flexShrink: 0,
    '&.MuiSwitch-edgeEnd': {
      marginRight: 0,
    },
    '& .MuiSwitch-switchBase': {
      padding: 0,
      margin: '3px',
      transition: theme.transitions.create(['transform'], {
        duration: 180,
        easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
      }),
      '&:hover': {
        backgroundColor: 'transparent',
      },
      '&.Mui-checked': {
        transform: 'translateX(16px)',
        color: '#fff',
        '& + .MuiSwitch-track': {
          backgroundColor: theme.palette.primary.main,
          opacity: 1,
          border: 'none',
        },
      },
    },
    '& .MuiSwitch-thumb': {
      width: 14,
      height: 14,
      boxShadow: '0 1px 2px rgba(0, 0, 0, 0.18)',
    },
    '& .MuiSwitch-track': {
      boxSizing: 'border-box',
      width: '100%',
      height: '100%',
      borderRadius: 9999,
      border: 'none',
      backgroundColor:
        theme.palette.mode === 'light'
          ? 'rgba(15, 23, 42, 0.18)'
          : 'rgba(255, 255, 255, 0.2)',
      opacity: 1,
      transition: theme.transitions.create(['background-color', 'opacity'], {
        duration: 180,
        easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
      }),
    },
  },
}))
