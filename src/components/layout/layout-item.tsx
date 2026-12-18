import {
  alpha,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
} from '@mui/material'
import type { ReactNode } from 'react'
import { useMatch, useNavigate, useResolvedPath } from 'react-router'

import type { SortableItemRenderProps } from '@/components/base/sortable-item'
import { useVerge } from '@/hooks/use-verge'

interface Props {
  to: string
  children: string
  icon: ReactNode[]
  sortable?: SortableItemRenderProps
  endAction?: ReactNode
}
export const LayoutItem = (props: Props) => {
  const { to, children, icon, sortable, endAction } = props
  const { verge } = useVerge()
  const { menu_icon } = verge ?? {}
  const navCollapsed = verge?.collapse_navbar ?? false
  const resolved = useResolvedPath(to)
  const match = useMatch({ path: resolved.pathname, end: true })
  const navigate = useNavigate()

  const effectiveMenuIcon =
    navCollapsed && menu_icon === 'disable' ? 'monochrome' : menu_icon
  const isMono = effectiveMenuIcon === 'monochrome' || !effectiveMenuIcon
  const isDisabledIcon = effectiveMenuIcon === 'disable'

  return (
    <ListItem
      ref={sortable?.ref}
      style={sortable?.style}
      sx={{ maxWidth: 260, mx: 'auto', py: '3px', px: '12px' }}
    >
      <ListItemButton
        ref={sortable?.handleRef}
        selected={!!match}
        sx={[
          {
            minHeight: 42,
            borderRadius: 'var(--nav-item-radius, 99px)',
            pt: '5px',
            pb: '5px',
            pl: isDisabledIcon && !navCollapsed ? '14px' : '5px',
            pr: endAction && !navCollapsed ? '7px' : '14px',
            display: 'flex',
            justifyContent: 'flex-start',
            alignItems: 'center',
            gap: '12px',
            cursor: 'pointer',
            border: 'none',
            transition: 'none',
            '&:hover': {
              bgcolor: 'var(--nav-hover-bg)',
            },
            '& .MuiListItemText-primary': {
              color: 'text.primary',
              fontWeight: 600,
              lineHeight: 1.35,
            },
          },
          ({ palette: { mode, primary, text } }) => {
            const fallbackBg =
              mode === 'light'
                ? alpha(primary.main, 0.14)
                : alpha(primary.main, 0.22)
            const fallbackColor = mode === 'light' ? '#1f1f1f' : '#ffffff'
            const bgcolor = `var(--nav-selected-bg, ${fallbackBg})`
            const color = `var(--nav-selected-color, ${fallbackColor})`
            const monoCircleBg =
              mode === 'light'
                ? 'rgba(15, 23, 42, 0.075)'
                : 'rgba(255, 255, 255, 0.085)'
            const monoCircleHoverBg =
              mode === 'light'
                ? 'rgba(15, 23, 42, 0.12)'
                : 'rgba(255, 255, 255, 0.135)'
            const monoIconColor =
              mode === 'light'
                ? 'rgba(15, 23, 42, 0.72)'
                : 'rgba(255, 255, 255, 0.78)'

            return {
              '& .nav-mono-icon': {
                bgcolor: monoCircleBg,
                color: monoIconColor,
              },
              '&:hover .nav-mono-icon': {
                bgcolor: monoCircleHoverBg,
                color: text.primary,
              },
              '&.Mui-selected': {
                bgcolor,
              },
              '&.Mui-selected:hover': { bgcolor },
              '&.Mui-selected .MuiListItemIcon-root': { color },
              '&.Mui-selected .nav-mono-icon': {
                bgcolor: primary.main,
                color: primary.contrastText,
              },
              '&.Mui-selected:hover .nav-mono-icon': {
                bgcolor: primary.main,
                color: primary.contrastText,
              },
              '&.Mui-selected .MuiListItemText-primary': { color },
            }
          },
        ]}
        title={navCollapsed ? children : undefined}
        aria-label={navCollapsed ? children : undefined}
        onClick={() => navigate(to)}
      >
        {isMono && (
          <ListItemIcon
            className="nav-mono-icon"
            sx={{
              width: 32,
              height: 32,
              minWidth: 32,
              borderRadius: '50%',
              mr: 0,
              ml: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              cursor: 'inherit',
              transition: 'none',
              '& svg': {
                width: 18,
                height: 18,
                display: 'block',
              },
            }}
          >
            {icon[0]}
          </ListItemIcon>
        )}
        {effectiveMenuIcon === 'colorful' && (
          <ListItemIcon
            sx={{
              width: 32,
              height: 32,
              minWidth: 32,
              mr: 0,
              ml: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              cursor: 'inherit',
              '& svg': {
                width: 32,
                height: 32,
                display: 'block',
              },
            }}
          >
            {icon[1]}
          </ListItemIcon>
        )}
        <ListItemText
          sx={{
            textAlign: 'left',
            m: 0,
            pl: 0,
            flex: 1,
            minWidth: 0,
            overflowWrap: 'anywhere',
          }}
          primary={children}
        />
        {endAction && !navCollapsed && endAction}
      </ListItemButton>
    </ListItem>
  )
}
