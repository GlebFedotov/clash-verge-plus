import {
  AddRounded,
  FolderOpenRounded,
  SearchRounded,
  SecurityRounded,
} from '@mui/icons-material'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { open as openNativeDialog } from '@tauri-apps/plugin-dialog'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  type AppRoutingBlock,
  type FolderScanResult,
  resolveAppIcons,
  scanCustomFolder,
} from '@/services/cmds'
import { showNotice } from '@/services/notice-service'

import { AppAvatar } from './app-avatar'
import { resolveMediaForHint } from './media-resolver'
import { OFFLINE_BY_ID } from './offline-catalog'
import { buildFolderScanBlock } from './rule-engine'

interface Props {
  open: boolean
  onClose: () => void
  targetOptions: string[]
  defaultTarget: string
  globalTargetLabel?: string
  onAddBlock: (block: AppRoutingBlock) => void
}

export const FolderScannerDialog = ({
  open,
  onClose,
  targetOptions,
  defaultTarget,
  globalTargetLabel,
  onAddBlock,
}: Props) => {
  const { t } = useTranslation()
  const [folderPathInput, setFolderPathInput] = useState('')
  const [scanning, setScanning] = useState(false)
  const [scanResult, setScanResult] = useState<FolderScanResult | null>(null)
  const [blockName, setBlockName] = useState('')
  const [folderRegex, setFolderRegex] = useState('')
  const [selectedTarget, setSelectedTarget] = useState(defaultTarget)
  const [selectedExes, setSelectedExes] = useState<Set<string>>(() => new Set())
  const [selectedAcs, setSelectedAcs] = useState<Set<string>>(() => new Set())
  const [showUtils, setShowUtils] = useState(false)
  const [folderIconUrl, setFolderIconUrl] = useState<string | null>(null)

  const performScan = async (path: string) => {
    const clean = path.trim().replace(/^"+|"+$/g, '')
    if (!clean) {
      showNotice.warning(t('rules.page.appRouting.scanner.enterPathWarning'))
      return
    }
    setScanning(true)
    try {
      const result = await scanCustomFolder(clean)
      setScanResult(result)
      setFolderPathInput(result.folderPath)
      setBlockName(result.folderName)
      setFolderRegex(result.folderRegex)
      setSelectedTarget(defaultTarget)
      setSelectedExes(
        new Set(result.mainExes.filter((e) => e.checked).map((e) => e.name)),
      )
      setSelectedAcs(new Set(result.detectedAnticheats))
      setShowUtils(false)
      setFolderIconUrl(null)

      const primaryExe = result.mainExes[0]
      if (primaryExe || result.folderPath) {
        resolveAppIcons([
          {
            key: 'folder_preview',
            exePath: primaryExe?.fullPath ?? null,
            installDir: result.folderPath,
            exeNames: result.mainExes.slice(0, 8).map((e) => e.name),
          },
        ])
          .then((icons) => {
            setFolderIconUrl(icons[0]?.dataUrl ?? null)
          })
          .catch(() => {
            // ignore optional icon failure
          })
      }

      showNotice.success(
        t('rules.page.appRouting.scanner.scanSuccess', {
          total: result.totalFiles,
          main: result.mainExes.length,
        }),
      )
    } catch (err) {
      showNotice.error(
        t('rules.page.appRouting.scanner.scanFailed', { error: String(err) }),
      )
    } finally {
      setScanning(false)
    }
  }

  const handleBrowseFolder = async () => {
    try {
      const picked = await openNativeDialog({
        directory: true,
        multiple: false,
        title: t('rules.page.appRouting.scanner.pickFolderDialogTitle'),
      })
      if (typeof picked === 'string' && picked.trim()) {
        await performScan(picked)
      }
    } catch (err) {
      showNotice.error(
        t('rules.page.appRouting.scanner.browseFailed', { error: String(err) }),
      )
    }
  }

  const toggleExe = (exeName: string) => {
    setSelectedExes((prev) => {
      const next = new Set(prev)
      if (next.has(exeName)) next.delete(exeName)
      else next.add(exeName)
      return next
    })
  }

  const toggleAc = (acId: string) => {
    setSelectedAcs((prev) => {
      const next = new Set(prev)
      if (next.has(acId)) next.delete(acId)
      else next.add(acId)
      return next
    })
  }

  const handleCommit = (mode: 'path' | 'process') => {
    if (!scanResult) return
    const blk = buildFolderScanBlock({
      blockName: blockName || scanResult.folderName,
      folderRegex: folderRegex || scanResult.folderRegex,
      mode,
      selectedExes: Array.from(selectedExes),
      selectedAnticheats: Array.from(selectedAcs),
      target: selectedTarget,
    })
    onAddBlock(blk)
    onClose()
  }

  const matchedMedia = scanResult
    ? resolveMediaForHint(
        blockName || scanResult.folderName,
        scanResult.mainExes.map((e) => e.name),
      )
    : null

  const safeSelectedTarget =
    selectedTarget === ''
      ? ''
      : targetOptions.includes(selectedTarget)
        ? selectedTarget
        : ''

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ pb: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <FolderOpenRounded color="primary" />
          <Typography variant="h6">
            {t('rules.page.appRouting.scanner.title')}
          </Typography>
        </Box>
      </DialogTitle>

      <Divider />

      <DialogContent
        sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}
      >
        <Stack direction="row" spacing={1}>
          <TextField
            fullWidth
            size="small"
            value={folderPathInput}
            onChange={(e) => setFolderPathInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                void performScan(folderPathInput)
              }
            }}
            placeholder={t('rules.page.appRouting.scanner.pathPlaceholder')}
          />
          <Button
            variant="outlined"
            startIcon={<SearchRounded />}
            disabled={scanning || !folderPathInput.trim()}
            onClick={() => void performScan(folderPathInput)}
            sx={{ flexShrink: 0 }}
          >
            {t('rules.page.appRouting.scanner.scan')}
          </Button>
          <Button
            variant="contained"
            startIcon={<FolderOpenRounded />}
            disabled={scanning}
            onClick={() => void handleBrowseFolder()}
            sx={{ flexShrink: 0 }}
          >
            {t('rules.page.appRouting.scanner.pickFolder')}
          </Button>
        </Stack>

        {!scanResult ? (
          <Box
            sx={{
              p: 3,
              borderRadius: '12px',
              bgcolor: 'var(--inset-background-color, action.hover)',
              textAlign: 'center',
            }}
          >
            <Typography variant="body2" color="text.secondary">
              {t('rules.page.appRouting.scanner.emptyHint')}
            </Typography>
          </Box>
        ) : (
          <Stack spacing={1.5}>
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.25,
                flexWrap: 'wrap',
              }}
            >
              <AppAvatar
                name={blockName || scanResult.folderName}
                category="game"
                localDataUrl={folderIconUrl}
                media={matchedMedia}
                isFolder
                size={38}
              />
              <TextField
                size="small"
                label={t('rules.page.appRouting.scanner.blockNameLabel')}
                value={blockName}
                onChange={(e) => setBlockName(e.target.value)}
                sx={{ flex: 1, minWidth: 200 }}
              />
              <Select
                size="small"
                displayEmpty
                value={safeSelectedTarget}
                onChange={(e) => setSelectedTarget(e.target.value)}
                renderValue={(val) =>
                  val
                    ? val
                    : `↳ ${globalTargetLabel || targetOptions[0] || 'PROXY'}`
                }
                sx={{ minWidth: 155 }}
              >
                <MenuItem value="">
                  {t('rules.page.appRouting.inheritOption', {
                    target: globalTargetLabel || targetOptions[0] || 'PROXY',
                  })}
                </MenuItem>
                <Divider sx={{ my: 0.5 }} />
                {targetOptions.map((opt) => (
                  <MenuItem key={opt} value={opt}>
                    {opt}
                  </MenuItem>
                ))}
              </Select>
            </Box>

            <TextField
              size="small"
              fullWidth
              label={t('rules.page.appRouting.scanner.regexLabel')}
              value={folderRegex}
              onChange={(e) => setFolderRegex(e.target.value)}
              slotProps={{
                input: { sx: { fontFamily: 'monospace', fontSize: '12px' } },
              }}
            />

            {scanResult.detectedAnticheats.length > 0 && (
              <Alert
                severity="warning"
                icon={<SecurityRounded fontSize="small" />}
                sx={{ py: 0.75 }}
              >
                <Typography
                  variant="caption"
                  sx={{ display: 'block', fontWeight: 600 }}
                >
                  {t('rules.page.appRouting.scanner.anticheatDetected')}
                </Typography>
                <Box
                  sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 0.5 }}
                >
                  {scanResult.detectedAnticheats.map((acId) => {
                    const ac = OFFLINE_BY_ID[acId]
                    if (!ac) return null
                    return (
                      <FormControlLabel
                        key={acId}
                        control={
                          <Checkbox
                            size="small"
                            checked={selectedAcs.has(acId)}
                            onChange={() => toggleAc(acId)}
                          />
                        }
                        label={
                          <Typography variant="caption">
                            {ac.name} ({(ac.processes ?? []).join(', ')})
                          </Typography>
                        }
                      />
                    )
                  })}
                </Box>
              </Alert>
            )}

            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1,
              }}
            >
              <Typography variant="caption" color="text.secondary">
                {t('rules.page.appRouting.scanner.filesSummary', {
                  total: scanResult.totalFiles,
                  main: scanResult.mainExes.length,
                  utils: scanResult.utilExes.length,
                })}
              </Typography>
              {scanResult.utilExes.length > 0 && (
                <Button
                  size="small"
                  onClick={() => setShowUtils((prev) => !prev)}
                >
                  {showUtils
                    ? t('rules.page.appRouting.scanner.hideUtils')
                    : t('rules.page.appRouting.scanner.showUtils', {
                        count: scanResult.utilExes.length,
                      })}
                </Button>
              )}
            </Box>

            <Box
              sx={{
                maxHeight: 200,
                overflowY: 'auto',
                bgcolor: 'var(--inset-background-color, action.hover)',
                borderRadius: '12px',
                p: 1,
              }}
            >
              {scanResult.mainExes.length === 0 ? (
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ p: 1.5, textAlign: 'center' }}
                >
                  {t('rules.page.appRouting.scanner.noMainExes')}
                </Typography>
              ) : (
                scanResult.mainExes.map((exe) => (
                  <Box
                    key={exe.fullPath}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 1,
                      px: 0.5,
                    }}
                  >
                    <FormControlLabel
                      control={
                        <Checkbox
                          size="small"
                          checked={selectedExes.has(exe.name)}
                          onChange={() => toggleExe(exe.name)}
                        />
                      }
                      label={
                        <Typography variant="body2" noWrap>
                          {exe.name}
                        </Typography>
                      }
                      sx={{ minWidth: 0, mr: 1 }}
                    />
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      noWrap
                      sx={{ fontFamily: 'monospace' }}
                      title={exe.relPath}
                    >
                      {exe.relPath}
                    </Typography>
                  </Box>
                ))
              )}

              <Collapse in={showUtils}>
                <Divider sx={{ my: 0.75 }} />
                {scanResult.utilExes.map((exe) => (
                  <Box
                    key={exe.fullPath}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 1,
                      px: 0.5,
                      opacity: 0.75,
                    }}
                  >
                    <FormControlLabel
                      control={
                        <Checkbox
                          size="small"
                          checked={selectedExes.has(exe.name)}
                          onChange={() => toggleExe(exe.name)}
                        />
                      }
                      label={
                        <Stack
                          direction="row"
                          spacing={0.75}
                          sx={{ alignItems: 'center' }}
                        >
                          <Typography variant="body2" noWrap>
                            {exe.name}
                          </Typography>
                          <Chip
                            label={t('rules.page.appRouting.scanner.utilBadge')}
                            size="small"
                            variant="outlined"
                          />
                        </Stack>
                      }
                      sx={{ minWidth: 0, mr: 1 }}
                    />
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      noWrap
                      sx={{ fontFamily: 'monospace' }}
                    >
                      {exe.relPath}
                    </Typography>
                  </Box>
                ))}
              </Collapse>
            </Box>
          </Stack>
        )}
      </DialogContent>

      <Divider />

      <DialogActions sx={{ px: 2.5, py: 1.5, justifyContent: 'space-between' }}>
        <Button onClick={onClose}>
          {t('rules.page.appRouting.scanner.close')}
        </Button>
        {scanResult && (
          <Stack direction="row" spacing={1}>
            <Button
              variant="outlined"
              disabled={selectedExes.size === 0}
              startIcon={<AddRounded />}
              onClick={() => handleCommit('process')}
            >
              {t('rules.page.appRouting.scanner.addExeList', {
                count: selectedExes.size,
              })}
            </Button>
            <Button
              variant="contained"
              startIcon={<AddRounded />}
              onClick={() => handleCommit('path')}
            >
              {t('rules.page.appRouting.scanner.addPathRegex')}
            </Button>
          </Stack>
        )}
      </DialogActions>
    </Dialog>
  )
}
