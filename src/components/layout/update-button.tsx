import { Button } from '@mui/material'
import { useEffect, useRef } from 'react'

import { useUpdate } from '@/hooks/use-update'

import {
  UpdateViewer,
  type UpdateViewerRef,
} from '../setting/mods/update-viewer'

const AUTO_PROMPTED_VERSION_KEY = 'verge-update-prompted-version'

interface Props {
  className?: string
}

export const UpdateButton = (props: Props) => {
  const { className } = props
  const viewerRef = useRef<UpdateViewerRef>(null)

  const { updateInfo } = useUpdate()

  useEffect(() => {
    if (!updateInfo?.available || !updateInfo.version) return
    try {
      const promptedVersion = localStorage.getItem(AUTO_PROMPTED_VERSION_KEY)
      if (promptedVersion === updateInfo.version) return
      localStorage.setItem(AUTO_PROMPTED_VERSION_KEY, updateInfo.version)
    } catch {
      // Ignore storage access failures and still open once for the current session.
    }
    viewerRef.current?.open(updateInfo)
  }, [updateInfo])

  if (!updateInfo?.available) return null

  return (
    <>
      <UpdateViewer ref={viewerRef} />

      <Button
        color="error"
        variant="contained"
        size="small"
        className={className}
        onClick={() => viewerRef.current?.open(updateInfo)}
      >
        New
      </Button>
    </>
  )
}
