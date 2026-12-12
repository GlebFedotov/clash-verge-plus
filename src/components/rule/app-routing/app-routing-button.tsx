import { EditNoteRounded } from '@mui/icons-material'
import { Button } from '@mui/material'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { UnifiedRulesEditorDialog } from './unified-rules-dialog'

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
        startIcon={<EditNoteRounded />}
        onClick={() => setOpen(true)}
      >
        {t('rules.modals.editor.title')}
      </Button>

      {open && (
        <UnifiedRulesEditorDialog
          open={open}
          onClose={() => setOpen(false)}
          onApplied={onApplied}
        />
      )}
    </>
  )
}
