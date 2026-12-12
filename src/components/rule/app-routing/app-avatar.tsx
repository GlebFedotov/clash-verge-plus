import {
  AppsRounded,
  AutoAwesomeRounded,
  FolderRounded,
  PublicRounded,
  RocketLaunchRounded,
  SecurityRounded,
  SportsEsportsRounded,
} from '@mui/icons-material'
import { Box } from '@mui/material'
import { useState } from 'react'

import type { MediaUrlsResult } from './types'

interface AppAvatarProps {
  name: string
  category: string
  localDataUrl?: string | null
  media?: MediaUrlsResult | null
  isFolder?: boolean
  size?: number
}

function getCategoryBg(category: string, isFolder?: boolean): string {
  if (isFolder) return 'rgba(59, 130, 246, 0.14)'
  switch (category) {
    case 'game':
      return 'rgba(99, 102, 241, 0.14)'
    case 'launcher':
      return 'rgba(56, 189, 248, 0.14)'
    case 'anticheat':
      return 'rgba(245, 158, 11, 0.14)'
    case 'ai':
      return 'rgba(192, 132, 252, 0.14)'
    case 'geosite':
    case 'online':
      return 'rgba(52, 211, 153, 0.14)'
    default:
      return 'rgba(148, 163, 184, 0.14)'
  }
}

function renderFallbackIcon(
  category: string,
  isFolder: boolean | undefined,
  fontSize: number,
) {
  if (isFolder) {
    return <FolderRounded sx={{ fontSize, color: '#60a5fa' }} />
  }
  switch (category) {
    case 'game':
      return <SportsEsportsRounded sx={{ fontSize, color: '#818cf8' }} />
    case 'launcher':
      return <RocketLaunchRounded sx={{ fontSize, color: '#38bdf8' }} />
    case 'anticheat':
      return <SecurityRounded sx={{ fontSize, color: '#f59e0b' }} />
    case 'ai':
      return <AutoAwesomeRounded sx={{ fontSize, color: '#c084fc' }} />
    case 'geosite':
    case 'online':
      return <PublicRounded sx={{ fontSize, color: '#34d399' }} />
    default:
      return <AppsRounded sx={{ fontSize, color: '#94a3b8' }} />
  }
}

export const AppAvatar = ({
  name,
  category,
  localDataUrl,
  media,
  isFolder,
  size = 34,
}: AppAvatarProps) => {
  const candidates = media?.urls ?? []
  const remoteKey = `${localDataUrl ?? ''}|${candidates.join('|')}`
  const [failureState, setFailureState] = useState<{
    key: string
    idx: number
  }>({
    key: remoteKey,
    idx: 0,
  })

  const failedIdx = failureState.key === remoteKey ? failureState.idx : 0

  const advanceFallback = () => {
    if (localDataUrl) return
    setFailureState((prev) => ({
      key: remoteKey,
      idx: prev.key === remoteKey ? prev.idx + 1 : 1,
    }))
  }

  const activeSrc = localDataUrl
    ? localDataUrl
    : failedIdx < candidates.length
      ? candidates[failedIdx]
      : null

  const isRemoteCover =
    !localDataUrl && Boolean(activeSrc && activeSrc.includes('steamstatic.com'))

  return (
    <Box
      sx={{
        width: size,
        height: size,
        borderRadius: 1.5,
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        bgcolor: activeSrc ? 'action.hover' : getCategoryBg(category, isFolder),
        border: '1px solid',
        borderColor: 'divider',
      }}
      title={name}
    >
      {activeSrc ? (
        <Box
          component="img"
          src={activeSrc}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={(e: React.SyntheticEvent<HTMLImageElement>) => {
            const img = e.currentTarget
            if (img.naturalWidth <= 1 || img.naturalHeight <= 1) {
              advanceFallback()
            }
          }}
          onError={advanceFallback}
          sx={{
            width: isRemoteCover ? '100%' : size - 6,
            height: isRemoteCover ? '100%' : size - 6,
            objectFit: isRemoteCover ? 'cover' : 'contain',
            display: 'block',
          }}
        />
      ) : (
        renderFallbackIcon(category, isFolder, Math.round(size * 0.56))
      )}
    </Box>
  )
}
