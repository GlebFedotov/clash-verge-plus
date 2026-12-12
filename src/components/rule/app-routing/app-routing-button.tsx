import { AppsRounded } from '@mui/icons-material'
import { Button } from '@mui/material'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AppRoutingDialog } from './app-routing-dialog'

interface Props {
  onApplied?: () => void
}

export const AppRoutingButton = ({ onApplied }: Props) => {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button
        variant="contained"
        color="primary"
        size="small"
        startIcon={<AppsRounded />}
        onClick={() => setOpen(true)}
      >
        {t('rules.page.appRouting.trigger')}
      </Button>

      <AppRoutingDialog
        open={open}
        onClose={() => setOpen(false)}
        onApplied={onApplied}
      />
    </>
  )
}
