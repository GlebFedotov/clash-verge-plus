import { AppsRounded, EditNoteRounded } from '@mui/icons-material'
import {
  alpha,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Typography,
} from '@mui/material'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { RulesEditorViewer } from '@/components/profile/rules-editor-viewer'
import { useProfiles } from '@/hooks/use-profiles'
import { useAppRefreshers } from '@/providers/app-data-context'
import { enhanceProfiles, ensureProfileRulesUid } from '@/services/cmds'
import { mutate } from '@/services/mutate'
import { showNotice } from '@/services/notice-service'

import { AppRoutingDialog } from './app-routing-dialog'
import { cleanProfileDisplayName } from './rule-engine'

const LAST_TAB_STORAGE_KEY = 'verge-rules-editor-last-tab'

export type RulesEditorTab = 'apps' | 'native'

function readLastRulesTab(): RulesEditorTab {
  try {
    const saved = window.localStorage.getItem(LAST_TAB_STORAGE_KEY)
    return saved === 'native' ? 'native' : 'apps'
  } catch {
    return 'apps'
  }
}

function saveLastRulesTab(tab: RulesEditorTab) {
  try {
    window.localStorage.setItem(LAST_TAB_STORAGE_KEY, tab)
  } catch {
    // ignore storage errors
  }
}

interface Props {
  open: boolean
  onClose: () => void
  onApplied?: () => void
}

export const UnifiedRulesEditorDialog = ({
  open,
  onClose,
  onApplied,
}: Props) => {
  const { t } = useTranslation()
  const { current: currentProfile, mutateProfiles } = useProfiles()
  const { refreshRules, refreshRuleProviders, refreshProxy } =
    useAppRefreshers()

  const [activeTab, setActiveTab] = useState<RulesEditorTab>(readLastRulesTab)
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setActiveTab(readLastRulesTab())
    }
  }
  const [nativeVisualization, setNativeVisualization] = useState(true)
  const [ensuredRulesMap, setEnsuredRulesMap] = useState<
    Record<string, string>
  >({})
  const [failedEnsureProfile, setFailedEnsureProfile] = useState<string | null>(
    null,
  )

  const profileUid = currentProfile?.uid ?? ''
  const profileOptionRules = currentProfile?.option?.rules ?? ''
  const resolvedRulesUid =
    profileOptionRules || (profileUid ? ensuredRulesMap[profileUid] : '') || ''
  const resolvingRulesUid =
    open &&
    activeTab === 'native' &&
    Boolean(profileUid) &&
    !resolvedRulesUid &&
    failedEnsureProfile !== profileUid

  const handleSelectTab = (tab: RulesEditorTab) => {
    setActiveTab(tab)
    saveLastRulesTab(tab)
  }

  useEffect(() => {
    if (!resolvingRulesUid) {
      return
    }
    let cancelled = false
    void ensureProfileRulesUid(profileUid)
      .then((uid) => {
        if (cancelled) return
        setEnsuredRulesMap((prev) => ({ ...prev, [profileUid]: uid }))
        void mutateProfiles()
      })
      .catch((err) => {
        if (!cancelled) {
          setFailedEnsureProfile(profileUid)
          showNotice.error(String(err))
        }
      })

    return () => {
      cancelled = true
    }
  }, [mutateProfiles, profileUid, resolvingRulesUid])

  const handleNativeSave = async (prev?: string, curr?: string) => {
    if (prev !== curr) {
      await mutate(() => enhanceProfiles(), {
        id: 'enhance-profiles',
        errorNotice: false,
      })
    }
    void refreshRules()
    void refreshRuleProviders()
    void refreshProxy()
    onApplied?.()
  }

  const displayProfileName =
    cleanProfileDisplayName(currentProfile?.name) ||
    t('rules.page.appRouting.profileUnselected')

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="xl"
      fullWidth
      disableEnforceFocus={activeTab === 'native' && !nativeVisualization}
      slotProps={{
        paper: {
          sx: {
            height: '88vh',
            maxHeight: '88vh',
            display: 'flex',
            flexDirection: 'column',
          },
        },
      }}
    >
      <DialogTitle sx={{ py: 1.5, px: 3, flexShrink: 0 }}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 1.5,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
            {activeTab === 'apps' ? (
              <AppsRounded color="primary" />
            ) : (
              <EditNoteRounded color="primary" />
            )}
            <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
              {t('rules.modals.editor.title')}
            </Typography>
          </Box>

          {/* Segmented 2-tab switcher */}
          <Box
            role="tablist"
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 0.5,
              p: '3px',
              borderRadius: '12px',
              bgcolor: 'var(--input-background-color, action.hover)',
            }}
          >
            <Button
              role="tab"
              aria-selected={activeTab === 'apps'}
              size="small"
              startIcon={<AppsRounded fontSize="small" />}
              onClick={() => handleSelectTab('apps')}
              sx={(theme) => ({
                borderRadius: '9px',
                px: 1.5,
                py: 0.5,
                minHeight: 32,
                textTransform: 'none',
                fontWeight: 600,
                transition: 'none',
                color:
                  activeTab === 'apps'
                    ? `var(--primary-text-accent, ${theme.palette.primary.main})`
                    : theme.palette.text.secondary,
                bgcolor:
                  activeTab === 'apps'
                    ? 'var(--inset-background-color, background.paper)'
                    : 'transparent',
                boxShadow:
                  activeTab === 'apps'
                    ? `0 1px 3px ${alpha(theme.palette.common.black, 0.12)}`
                    : 'none',
                '&:hover': {
                  bgcolor:
                    activeTab === 'apps'
                      ? 'var(--inset-background-color, background.paper)'
                      : alpha(theme.palette.text.primary, 0.06),
                },
              })}
            >
              {t('rules.page.appRouting.tabs.apps')}
            </Button>

            <Button
              role="tab"
              aria-selected={activeTab === 'native'}
              size="small"
              startIcon={<EditNoteRounded fontSize="small" />}
              onClick={() => handleSelectTab('native')}
              sx={(theme) => ({
                borderRadius: '9px',
                px: 1.5,
                py: 0.5,
                minHeight: 32,
                textTransform: 'none',
                fontWeight: 600,
                transition: 'none',
                color:
                  activeTab === 'native'
                    ? `var(--primary-text-accent, ${theme.palette.primary.main})`
                    : theme.palette.text.secondary,
                bgcolor:
                  activeTab === 'native'
                    ? 'var(--inset-background-color, background.paper)'
                    : 'transparent',
                boxShadow:
                  activeTab === 'native'
                    ? `0 1px 3px ${alpha(theme.palette.common.black, 0.12)}`
                    : 'none',
                '&:hover': {
                  bgcolor:
                    activeTab === 'native'
                      ? 'var(--inset-background-color, background.paper)'
                      : alpha(theme.palette.text.primary, 0.06),
                },
              })}
            >
              {t('rules.page.appRouting.tabs.native')}
            </Button>
          </Box>
        </Box>
      </DialogTitle>

      <Divider
        sx={{
          borderColor: 'var(--card-divider-color, var(--divider-color))',
        }}
      />

      {activeTab === 'apps' ? (
        <AppRoutingDialog
          embedded
          open={open}
          onClose={onClose}
          onApplied={() => {
            void refreshRules()
            void refreshRuleProviders()
            void refreshProxy()
            onApplied?.()
          }}
        />
      ) : !profileUid ? (
        <>
          <DialogContent
            sx={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              px: 3,
              py: 4,
            }}
          >
            <Typography variant="body2" color="text.secondary">
              {t('rules.page.appRouting.noActiveProfile')}
            </Typography>
          </DialogContent>
          <Divider
            sx={{
              borderColor: 'var(--card-divider-color, var(--divider-color))',
            }}
          />
          <DialogActions sx={{ px: 3, py: 2, flexShrink: 0 }}>
            <Button variant="outlined" onClick={onClose}>
              {t('shared.actions.cancel')}
            </Button>
          </DialogActions>
        </>
      ) : resolvingRulesUid && !resolvedRulesUid ? (
        <DialogContent
          sx={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <CircularProgress size={28} />
        </DialogContent>
      ) : (
        <RulesEditorViewer
          embedded
          open={open}
          profileUid={profileUid}
          groupsUid={currentProfile?.option?.groups ?? ''}
          mergeUid={currentProfile?.option?.merge ?? ''}
          property={resolvedRulesUid}
          profileDisplayName={displayProfileName}
          onVisualizationChange={setNativeVisualization}
          onClose={onClose}
          onSave={(prev, curr) => {
            void handleNativeSave(prev, curr)
          }}
        />
      )}
    </Dialog>
  )
}
