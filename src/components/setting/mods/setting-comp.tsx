import { ChevronRightRounded } from '@mui/icons-material'
import {
  Box,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  ListSubheader,
} from '@mui/material'
import CircularProgress from '@mui/material/CircularProgress'
import React, { ReactNode, useState } from 'react'

import isAsyncFunction from '@/utils/is-async-function'

interface ItemProps {
  'data-setting-target'?: string
  label: ReactNode
  extra?: ReactNode
  children?: ReactNode
  secondary?: ReactNode
  onClick?: () => void | Promise<any>
}

export const SettingItem: React.FC<ItemProps> = ({
  'data-setting-target': searchTarget,
  label,
  extra,
  children,
  secondary,
  onClick,
}) => {
  const clickable = !!onClick

  const primary = (
    <Box sx={{ display: 'flex', alignItems: 'center', fontSize: '14px' }}>
      <span>{label}</span>
      {extra ? extra : null}
    </Box>
  )

  const [isLoading, setIsLoading] = useState(false)
  const handleClick = () => {
    if (onClick) {
      if (isAsyncFunction(onClick)) {
        setIsLoading(true)
        onClick()!.finally(() => setIsLoading(false))
      } else {
        onClick()
      }
    }
  }

  return clickable ? (
    <ListItem data-setting-target={searchTarget} disablePadding>
      <ListItemButton
        onClick={handleClick}
        disabled={isLoading}
        sx={{
          '[data-theme-preset="new"] &': {
            mx: 1,
            px: 1.25,
            py: 0.9,
            borderRadius: '10px',
          },
        }}
      >
        <ListItemText primary={primary} secondary={secondary} />
        {isLoading ? (
          <CircularProgress color="inherit" size={20} />
        ) : (
          <ChevronRightRounded />
        )}
      </ListItemButton>
    </ListItem>
  ) : (
    <ListItem
      data-setting-target={searchTarget}
      sx={{
        pt: '5px',
        pb: '5px',
        '&:hover': { bgcolor: 'action.hover' },
        '[data-theme-preset="new"] &': {
          mx: 1,
          px: 1.25,
          py: 0.75,
          width: 'auto',
          borderRadius: '10px',
        },
      }}
    >
      <ListItemText primary={primary} secondary={secondary} />
      {children}
    </ListItem>
  )
}

export const SettingList: React.FC<{
  title: string
  children: ReactNode
}> = ({ title, children }) => (
  <List
    sx={{
      '[data-theme-preset="new"] &': {
        pb: 1,
      },
    }}
  >
    <ListSubheader
      sx={[
        {
          background: 'transparent',
          fontSize: '16px',
          fontWeight: '700',
          '[data-theme-preset="new"] &': {
            px: 2.25,
            pt: 1.25,
            pb: 0.75,
            lineHeight: 1.4,
          },
        },
        ({ palette }) => {
          return {
            color: palette.text.primary,
          }
        },
      ]}
      disableSticky
    >
      {title}
    </ListSubheader>

    {children}
  </List>
)
