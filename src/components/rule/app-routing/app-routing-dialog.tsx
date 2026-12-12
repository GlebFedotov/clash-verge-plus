import {
  AddRounded,
  AppsRounded,
  AutoFixHighRounded,
  CheckCircleOutlineRounded,
  CloudSyncRounded,
  CodeRounded,
  DeleteOutlineRounded,
  ExpandLessRounded,
  ExpandMoreRounded,
  FolderOpenRounded,
  InfoOutlined,
  LinkRounded,
  RefreshRounded,
  RestartAltRounded,
  SearchRounded,
  SportsEsportsRounded,
  TuneRounded,
  WarningAmberRounded,
} from '@mui/icons-material'
import {
  Alert,
  alpha,
  Box,
  Button,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  InputAdornment,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { useLockFn } from 'ahooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useProfiles } from '@/hooks/use-profiles'
import {
  useAppRefreshers,
  useProxiesData,
  useRulesData,
} from '@/providers/app-data-context'
import {
  type AppRoutingBlock,
  type AppRoutingState,
  type AppScanResult,
  type PreviewOutcome,
  type ProfileRoutingTopology,
  applyAppRoutingRules,
  fetchAppRoutingText,
  getAppRoutingState,
  getAppRoutingTopology,
  previewAppRoutingYaml,
  resetAppRoutingRules,
  resolveAppIcons,
  saveAppRoutingState,
  scanInstalledApps,
} from '@/services/cmds'
import { mutate } from '@/services/mutate'
import { showNotice } from '@/services/notice-service'

import { AppAvatar } from './app-avatar'
import {
  type CatalogLabelStrings,
  type UnifiedCatalogCard,
  buildCatalogCards,
} from './catalog-search'
import { FolderScannerDialog } from './folder-scanner-panel'
import { resolveBlockMedia } from './media-resolver'
import { OFFLINE_BY_ID } from './offline-catalog'
import {
  loadCachedOnlineCatalog,
  loadCustomSources,
  normalizeGithubRawUrl,
  resolveOnlineEntryRules,
  saveCustomSources,
  syncOnlineCatalogs,
} from './online-catalog'
import {
  LEGACY_MODE_GROUPS,
  buildCustomRuleBlock,
  buildDetectedExeBlock,
  buildDetectedGameBlock,
  buildEffectiveRuleLines,
  buildOfflineAppBlock,
  buildOnlineEntryBlock,
  buildPreviewYaml,
  cleanProfileDisplayName,
  computeDiagnostics,
  createDefaultAppRoutingState,
  formatRuleLine,
  isBlockInState,
} from './rule-engine'
import type {
  CatalogCategory,
  CustomOnlineSource,
  OnlineCatalogEntry,
} from './types'

interface Props {
  open: boolean
  onClose: () => void
  onApplied?: () => void
  embedded?: boolean
}

const BUILTIN_POLICIES = ['DIRECT', 'REJECT', 'REJECT-DROP']

const CATEGORY_IDS: CatalogCategory[] = [
  'all',
  'installed',
  'game',
  'launcher',
  'anticheat',
  'app',
  'ai',
  'geosite',
  'online',
]

const CUSTOM_RULE_TYPES = [
  'PROCESS-NAME',
  'PROCESS-PATH-REGEX',
  'DOMAIN-SUFFIX',
  'DOMAIN',
  'DOMAIN-KEYWORD',
  'GEOSITE',
  'IP-CIDR',
]

export const AppRoutingDialog = ({
  open,
  onClose,
  onApplied,
  embedded = false,
}: Props) => {
  const { t } = useTranslation()
  const { current: currentProfile } = useProfiles()
  const { ruleProviders } = useRulesData()
  const { proxyView } = useProxiesData()
  const { refreshProxy } = useAppRefreshers()

  const initialOnlineCache = useMemo(() => loadCachedOnlineCatalog(), [])

  const [routingState, setRoutingState] = useState<AppRoutingState>(
    createDefaultAppRoutingState,
  )
  const [topology, setTopology] = useState<ProfileRoutingTopology | null>(null)
  const [livePreview, setLivePreview] = useState<PreviewOutcome | null>(null)
  const [scanResult, setScanResult] = useState<AppScanResult | null>(null)
  const [onlineItems, setOnlineItems] = useState<OnlineCatalogEntry[]>(
    initialOnlineCache.items,
  )
  const [indexItems, setIndexItems] = useState<OnlineCatalogEntry[]>(
    initialOnlineCache.indexItems,
  )
  const [onlineLoadedAt, setOnlineLoadedAt] = useState<number | null>(
    initialOnlineCache.loadedAt,
  )
  const [customSources, setCustomSources] = useState<CustomOnlineSource[]>(() =>
    loadCustomSources(),
  )

  const [initDone, setInitDone] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [syncingOnline, setSyncingOnline] = useState(false)
  const [applying, setApplying] = useState(false)
  const [addingCardKey, setAddingCardKey] = useState<string | null>(null)

  const [searchText, setSearchText] = useState('')
  const [activeCategory, setActiveCategory] = useState<CatalogCategory>('all')
  const [visibleLimit, setVisibleLimit] = useState(120)
  const [expandedBlockIds, setExpandedBlockIds] = useState<
    Record<string, boolean>
  >({})
  const [showYamlPreview, setShowYamlPreview] = useState(false)
  const [showCustomForm, setShowCustomForm] = useState(false)
  const [showCustomSourceBox, setShowCustomSourceBox] = useState(false)
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false)
  const [customFolderInput, setCustomFolderInput] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)

  const [customRuleType, setCustomRuleType] = useState('PROCESS-NAME')
  const [customRuleValue, setCustomRuleValue] = useState('')
  const [customRuleName, setCustomRuleName] = useState('')
  const [customRuleTarget, setCustomRuleTarget] = useState('PROXY')

  const [customSrcName, setCustomSrcName] = useState('')
  const [customSrcUrl, setCustomSrcUrl] = useState('')

  const [localIcons, setLocalIcons] = useState<Record<string, string>>({})
  const requestedIconKeysRef = useRef<Set<string>>(new Set())
  const autoSyncTriggeredRef = useRef(false)

  const getRoleLabel = useCallback(
    (role: string): string => {
      switch (role) {
        case 'game':
          return t('rules.page.appRouting.roles.game')
        case 'launcher':
          return t('rules.page.appRouting.roles.launcher')
        case 'anticheat':
          return t('rules.page.appRouting.roles.anticheat')
        case 'domain':
          return t('rules.page.appRouting.roles.domain')
        default:
          return t('rules.page.appRouting.roles.rule')
      }
    },
    [t],
  )

  const catalogLabels = useMemo<CatalogLabelStrings>(
    () => ({
      categories: {
        game: t('rules.page.appRouting.categorySingular.game'),
        launcher: t('rules.page.appRouting.categorySingular.launcher'),
        anticheat: t('rules.page.appRouting.categorySingular.anticheat'),
        ai: t('rules.page.appRouting.categorySingular.ai'),
        geosite: t('rules.page.appRouting.categorySingular.geosite'),
        app: t('rules.page.appRouting.categorySingular.app'),
        rule: t('rules.page.appRouting.categorySingular.rule'),
      },
      byInstallFolder: t('rules.page.appRouting.cardSubtitles.byInstallFolder'),
      runningNow: t('rules.page.appRouting.cardSubtitles.runningNow'),
      rulesShort: (count: number) =>
        t('rules.page.appRouting.cardSubtitles.rulesShort', { count }),
      serviceDomains: t('rules.page.appRouting.cardSubtitles.serviceDomains'),
      loadsOnAdd: t('rules.page.appRouting.cardSubtitles.loadsOnAdd'),
    }),
    [t],
  )

  const fetchViaTauriOrBrowser = useCallback(
    async (urls: readonly string[]): Promise<string> => {
      try {
        return await fetchAppRoutingText([...urls])
      } catch {
        let lastErr: unknown = null
        for (const u of urls) {
          try {
            const resp = await fetch(u, { signal: AbortSignal.timeout(10000) })
            if (resp.ok) return await resp.text()
            lastErr = new Error(`HTTP ${resp.status}`)
          } catch (e) {
            lastErr = e
          }
        }
        throw lastErr instanceof Error ? lastErr : new Error('Network error')
      }
    },
    [],
  )

  const availableRuleSets = useMemo(
    () => new Set(Object.keys(ruleProviders || {})),
    [ruleProviders],
  )

  const targetOptions = useMemo(() => {
    const groups = (proxyView?.groups ?? [])
      .map((g) => g.name)
      .filter(
        (name) =>
          Boolean(name) && name !== 'GLOBAL' && !LEGACY_MODE_GROUPS.has(name),
      )
    const topoGroups = topology?.selectableGroups ?? []
    const merged: string[] = []
    const addUnique = (name?: string) => {
      if (name && !merged.includes(name) && !LEGACY_MODE_GROUPS.has(name)) {
        merged.push(name)
      }
    }
    for (const g of groups) addUnique(g)
    for (const g of topoGroups) addUnique(g)
    for (const policy of BUILTIN_POLICIES) addUnique(policy)

    // Keep PROXY selectable if profile has no groups yet or saved rules reference it
    const needsProxyFallback =
      groups.length === 0 ||
      routingState.settings.defaultTarget === 'PROXY' ||
      routingState.prependBlocks.some((b) => b.target === 'PROXY')
    if (needsProxyFallback) {
      addUnique('PROXY')
    }
    // Preserve any custom/node target already saved on a block
    for (const blk of routingState.prependBlocks) {
      addUnique(blk.target)
    }
    return merged
  }, [
    proxyView,
    routingState.prependBlocks,
    routingState.settings.defaultTarget,
    topology?.selectableGroups,
  ])

  const syncAllOnline = useCallback(
    async (silent = false) => {
      setSyncingOnline(true)
      try {
        const res = await syncOnlineCatalogs(fetchViaTauriOrBrowser)
        setOnlineItems(res.items)
        setIndexItems(res.indexItems)
        setOnlineLoadedAt(res.loadedAt)
        if (!silent) {
          const total = res.items.length + res.indexItems.length
          showNotice.success(
            t('rules.page.appRouting.notices.onlineUpdated', {
              total,
              sources: res.okSources,
              catalogs: res.okCatalogs,
            }),
          )
        }
      } catch (err) {
        if (!silent) {
          showNotice.error(
            t('rules.page.appRouting.notices.onlineFailed', {
              error: String(err),
            }),
          )
        }
      } finally {
        setSyncingOnline(false)
      }
    },
    [fetchViaTauriOrBrowser, t],
  )

  const runScan = useCallback(
    async (silent = false) => {
      setScanning(true)
      try {
        const result = await scanInstalledApps()
        requestedIconKeysRef.current.clear()
        setLocalIcons({})
        setScanResult(result)
        if (!silent) {
          showNotice.success(
            t('rules.page.appRouting.notices.scanDone', {
              games: result.games.length,
              exes: result.executables.length,
            }),
          )
        }
      } catch (err) {
        if (!silent) {
          showNotice.error(String(err))
        }
      } finally {
        setScanning(false)
      }
    },
    [t],
  )

  useEffect(() => {
    if (!open) return
    let active = true

    void (async () => {
      try {
        const profileUid = currentProfile?.uid ?? null
        const [savedState, scan, topo] = await Promise.all([
          getAppRoutingState(),
          scanInstalledApps(),
          getAppRoutingTopology(profileUid).catch(() => null),
        ])
        if (!active) return

        // Prefer the real visible main VPN group over generic "PROXY" for newly added rules
        const resolvedDefaultTarget =
          savedState.settings.defaultTarget === 'PROXY' &&
          topo?.mainGroup &&
          topo.mainGroup !== 'DIRECT' &&
          topo.selectableGroups.includes(topo.mainGroup)
            ? topo.mainGroup
            : savedState.settings.defaultTarget || topo?.mainGroup || 'PROXY'

        const syncedState: AppRoutingState = {
          ...savedState,
          settings: {
            ...savedState.settings,
            defaultTarget: resolvedDefaultTarget,
          },
        }
        setRoutingState(syncedState)
        setTopology(topo)
        setCustomRuleTarget(resolvedDefaultTarget)
        setScanResult(scan)

        if (!autoSyncTriggeredRef.current && !initialOnlineCache.isFresh) {
          autoSyncTriggeredRef.current = true
          void syncAllOnline(true)
        }
      } catch (err) {
        if (active) {
          showNotice.error(String(err))
        }
      } finally {
        if (active) {
          setInitDone(true)
        }
      }
    })()

    return () => {
      active = false
    }
  }, [currentProfile?.uid, initialOnlineCache.isFresh, open, syncAllOnline])

  const updateAndPersist = useCallback(
    (updater: (prev: AppRoutingState) => AppRoutingState) => {
      setRoutingState((prev) => {
        const next = updater(prev)
        void saveAppRoutingState(next).catch(() => {
          // ignore background state save failure
        })
        return next
      })
    },
    [],
  )

  const allCatalogCards = useMemo<UnifiedCatalogCard[]>(
    () =>
      buildCatalogCards({
        scanResult,
        onlineItems,
        indexItems,
        prependBlocks: routingState.prependBlocks,
        searchText,
        activeCategory,
        labels: catalogLabels,
      }),
    [
      activeCategory,
      catalogLabels,
      indexItems,
      onlineItems,
      routingState.prependBlocks,
      scanResult,
      searchText,
    ],
  )

  const visibleCards = useMemo(
    () => allCatalogCards.slice(0, visibleLimit),
    [allCatalogCards, visibleLimit],
  )

  // Extract real Windows .exe icons asynchronously for currently visible cards
  useEffect(() => {
    if (!open || visibleCards.length === 0) return
    const pending = visibleCards
      .map((card) => card.iconRequest)
      .filter(
        (req): req is NonNullable<typeof req> =>
          req !== null && !requestedIconKeysRef.current.has(req.key),
      )

    if (pending.length === 0) return

    const batch = pending.slice(0, 32)
    for (const req of batch) {
      requestedIconKeysRef.current.add(req.key)
    }

    let cancelled = false
    void resolveAppIcons(batch)
      .then((results) => {
        if (cancelled) return
        setLocalIcons((prev) => {
          let changed = false
          const next = { ...prev }
          for (const res of results) {
            if (res.dataUrl && !next[res.key]) {
              next[res.key] = res.dataUrl
              changed = true
            }
          }
          return changed ? next : prev
        })
      })
      .catch(() => {
        // ignore optional native icon errors
      })

    return () => {
      cancelled = true
    }
  }, [open, visibleCards])

  useEffect(() => {
    if (!open) {
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void previewAppRoutingYaml(currentProfile?.uid ?? null, routingState)
        .then((res) => {
          if (!cancelled) {
            setLivePreview(res)
            setTopology(res.topology)
          }
        })
        .catch(() => {
          // fallback to client bundle
        })
    }, 140)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [currentProfile?.uid, open, routingState])

  const activeLivePreview = open ? livePreview : null

  const effectiveBundle = useMemo(
    () =>
      buildEffectiveRuleLines(
        routingState,
        availableRuleSets,
        scanResult?.games,
        topology
          ? {
              mainGroup: topology.mainGroup,
              gamesGroup: topology.gamesGroup,
              hasDedicatedGamesGroup: topology.hasDedicatedGamesGroup,
            }
          : undefined,
      ),
    [routingState, availableRuleSets, scanResult?.games, topology],
  )

  const previewYaml = useMemo(() => {
    if (!showYamlPreview) return ''
    if (activeLivePreview?.yaml) {
      return activeLivePreview.yaml
    }
    return buildPreviewYaml(
      effectiveBundle.prependLines,
      effectiveBundle.appendLines,
    )
  }, [activeLivePreview, effectiveBundle, showYamlPreview])

  const diagnostics = useMemo(
    () =>
      computeDiagnostics(
        routingState.prependBlocks,
        routingState.appendBlocks,
        (key, params) => t(key, params),
      ),
    [routingState.prependBlocks, routingState.appendBlocks, t],
  )

  const effectiveMainGroup =
    routingState.settings.mainGroup || topology?.mainGroup || 'VPN'
  const hasDedicatedGamesGroup = Boolean(topology?.hasDedicatedGamesGroup)
  const effectiveGamesGroup =
    routingState.settings.gamesGroup || topology?.gamesGroup || ''
  const effectiveGamesMode = useMemo(() => {
    const raw = routingState.settings.gamesMode
    if (raw === 'off' || raw === 'direct') return raw
    return hasDedicatedGamesGroup ? 'follow_group' : 'direct'
  }, [hasDedicatedGamesGroup, routingState.settings.gamesMode])

  const safeDefaultTarget = targetOptions.includes(
    routingState.settings.defaultTarget,
  )
    ? routingState.settings.defaultTarget
    : (targetOptions[0] ?? 'PROXY')

  const safeCustomRuleTarget = targetOptions.includes(customRuleTarget)
    ? customRuleTarget
    : safeDefaultTarget

  const handleAddCard = async (card: UnifiedCatalogCard) => {
    if (card.added) {
      showNotice.info(
        t('rules.page.appRouting.notices.alreadyAdded', { name: card.name }),
      )
      return
    }
    const target = safeDefaultTarget
    let newBlock: AppRoutingBlock

    if (card.kind === 'offline') {
      newBlock = buildOfflineAppBlock(
        card.item,
        target,
        routingState.settings,
        availableRuleSets,
      )
    } else if (card.kind === 'detected_game') {
      newBlock = buildDetectedGameBlock(
        card.game,
        target,
        routingState.settings.matchMode,
      )
    } else if (card.kind === 'detected_exe') {
      newBlock = buildDetectedExeBlock(card.exe, target)
    } else {
      let resolvedEntry = card.entry
      if (resolvedEntry.rules.length === 0) {
        setAddingCardKey(card.key)
        try {
          resolvedEntry = await resolveOnlineEntryRules(
            card.entry,
            fetchViaTauriOrBrowser,
          )
          setIndexItems((prev) =>
            prev.map((it) => (it.id === resolvedEntry.id ? resolvedEntry : it)),
          )
        } catch (err) {
          showNotice.error(
            t('rules.page.appRouting.notices.loadItemRulesFailed', {
              name: card.name,
              error: String(err),
            }),
          )
          setAddingCardKey(null)
          return
        }
        setAddingCardKey(null)
      }
      newBlock = buildOnlineEntryBlock(resolvedEntry, target, availableRuleSets)
    }

    updateAndPersist((prev) => ({
      ...prev,
      prependBlocks: [...prev.prependBlocks, newBlock],
    }))
    showNotice.success(
      t('rules.page.appRouting.notices.addedItem', {
        name: card.name,
        target,
      }),
    )
  }

  const handleApplyStarterPreset = () => {
    const target = safeDefaultTarget
    const starterIds = ['discord_app', 'telegram_app', 'youtube_svc', 'ai_all']
    let added = 0
    updateAndPersist((prev) => {
      const nextBlocks = [...prev.prependBlocks]
      for (const id of starterIds) {
        const item = OFFLINE_BY_ID[id]
        if (!item) continue
        if (
          !isBlockInState(
            nextBlocks,
            item.id,
            item.processes?.[0] ?? item.rules?.[0]?.value,
          )
        ) {
          nextBlocks.push(
            buildOfflineAppBlock(
              item,
              target,
              prev.settings,
              availableRuleSets,
            ),
          )
          added += 1
        }
      }
      return { ...prev, prependBlocks: nextBlocks }
    })
    if (added > 0) {
      showNotice.success(
        t('rules.page.appRouting.notices.starterAdded', {
          count: added,
          target,
        }),
      )
    } else {
      showNotice.info(t('rules.page.appRouting.notices.starterAlreadyAdded'))
    }
  }

  const handleSyncOnline = useLockFn(async () => {
    await syncAllOnline(false)
  })

  const handleAddCustomSource = () => {
    const url = normalizeGithubRawUrl(customSrcUrl)
    if (!/^https?:\/\//i.test(url)) {
      showNotice.warning(t('rules.page.appRouting.notices.invalidSourceUrl'))
      return
    }
    const name =
      customSrcName.trim() ||
      url
        .split('/')
        .pop()
        ?.replace(/\.(ya?ml|txt|list)$/i, '') ||
      t('rules.page.appRouting.notices.customSourceDefaultName')

    const next: CustomOnlineSource[] = [
      ...customSources,
      {
        id: `custom_src_${Date.now().toString(36)}`,
        name,
        url,
        enabled: true,
      },
    ]
    saveCustomSources(next)
    setCustomSources(next)
    setCustomSrcName('')
    setCustomSrcUrl('')
    void syncAllOnline(false)
  }

  const handleRemoveCustomSource = (id: string) => {
    const next = customSources.filter((s) => s.id !== id)
    saveCustomSources(next)
    setCustomSources(next)
    void syncAllOnline(true)
  }

  const handleChangeBlockTarget = (blockId: string, nextTarget: string) => {
    updateAndPersist((prev) => ({
      ...prev,
      prependBlocks: prev.prependBlocks.map((b) =>
        b.id === blockId
          ? {
              ...b,
              target: nextTarget,
              rules: b.rules.map((r) => ({ ...r, target: nextTarget })),
            }
          : b,
      ),
    }))
  }

  const handleDeleteBlock = (blockId: string) => {
    updateAndPersist((prev) => ({
      ...prev,
      prependBlocks: prev.prependBlocks.filter((b) => b.id !== blockId),
    }))
  }

  const handleDeleteRule = (blockId: string, ruleId: string) => {
    updateAndPersist((prev) => ({
      ...prev,
      prependBlocks: prev.prependBlocks
        .map((b) =>
          b.id === blockId
            ? { ...b, rules: b.rules.filter((r) => r.id !== ruleId) }
            : b,
        )
        .filter((b) => b.rules.length > 0),
    }))
  }

  const handleAddCustomRule = () => {
    const val = customRuleValue.trim()
    if (!val) {
      showNotice.warning(t('rules.page.appRouting.notices.emptyRuleValue'))
      return
    }
    const blk = buildCustomRuleBlock(
      customRuleName,
      customRuleType,
      val,
      safeCustomRuleTarget,
      customRuleType === 'IP-CIDR',
    )
    updateAndPersist((prev) => ({
      ...prev,
      prependBlocks: [...prev.prependBlocks, blk],
    }))
    setCustomRuleValue('')
    setCustomRuleName('')
    setShowCustomForm(false)
    showNotice.success(
      t('rules.page.appRouting.notices.ruleAdded', {
        type: customRuleType,
        value: val,
      }),
    )
  }

  const handleApplyToClash = useLockFn(async () => {
    setApplying(true)
    try {
      const result = await mutate(
        () =>
          applyAppRoutingRules(
            currentProfile?.uid ?? null,
            routingState,
            effectiveBundle.prependLines,
            effectiveBundle.appendLines,
          ),
        {
          id: 'apply-app-routing-rules',
          errorNotice: false,
        },
      )
      if (!result.ok) {
        showNotice.warning(t('rules.page.appRouting.notices.coreBusy'))
        return
      }
      const outcome = result.value
      if (outcome.validation.status === 'invalid') {
        showNotice.error(outcome.validation.message)
        return
      }
      if (outcome.validation.status === 'busy') {
        showNotice.warning(t('rules.page.appRouting.notices.coreBusy'))
        return
      }
      const fresh = await getAppRoutingState()
      setRoutingState(fresh)
      void refreshProxy()
      showNotice.success(
        t('rules.page.appRouting.notices.appliedSuccess', {
          count: outcome.appliedCount,
          profile: cleanProfileDisplayName(outcome.profileName),
        }),
      )
      onApplied?.()
      onClose()
    } catch (err) {
      showNotice.error(String(err))
    } finally {
      setApplying(false)
    }
  })

  const handleResetProfileRules = useLockFn(async () => {
    setApplying(true)
    try {
      const outcome = await resetAppRoutingRules(currentProfile?.uid ?? null)
      if (outcome.validation.status === 'invalid') {
        showNotice.error(outcome.validation.message)
        return
      }
      const fresh = await getAppRoutingState()
      setRoutingState(fresh)
      void refreshProxy()
      showNotice.success(
        t('rules.page.appRouting.notices.resetSuccess', {
          profile: cleanProfileDisplayName(outcome.profileName),
        }),
      )
      onApplied?.()
    } catch (err) {
      showNotice.error(String(err))
    } finally {
      setApplying(false)
    }
  })

  const displayProfileName =
    cleanProfileDisplayName(currentProfile?.name) ||
    t('rules.page.appRouting.profileUnselected')
  const totalOnlineCount = onlineItems.length + indexItems.length

  const lookupLocalIconForBlock = (block: AppRoutingBlock): string | null => {
    const byDirect =
      localIcons[`off_${block.sourceId}`] ||
      localIcons[`det_game_${block.sourceId.toLowerCase()}`] ||
      localIcons[`det_${block.sourceId.toLowerCase()}`]
    if (byDirect) return byDirect
    const firstExe = block.rules.find(
      (r) => r.ruleType.toUpperCase() === 'PROCESS-NAME',
    )?.value
    if (firstExe) {
      return localIcons[`det_exe_${firstExe.toLowerCase()}`] ?? null
    }
    return null
  }

  const toolbarActions = (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
      <Button
        size="small"
        variant="outlined"
        startIcon={<FolderOpenRounded />}
        onClick={() => setScannerOpen(true)}
      >
        {t('rules.page.appRouting.folderScanner')}
      </Button>
      <Button
        size="small"
        variant="outlined"
        startIcon={<RefreshRounded />}
        disabled={scanning || !initDone}
        onClick={() => void runScan(false)}
      >
        {scanning
          ? t('rules.page.appRouting.scanning')
          : t('rules.page.appRouting.scanPc')}
      </Button>
      <Button
        size="small"
        variant="outlined"
        startIcon={
          syncingOnline ? (
            <CircularProgress size={14} color="inherit" />
          ) : (
            <CloudSyncRounded />
          )
        }
        disabled={syncingOnline}
        onClick={handleSyncOnline}
      >
        {syncingOnline
          ? t('rules.page.appRouting.loading')
          : onlineLoadedAt
            ? t('rules.page.appRouting.onlineBasesCount', {
                count: totalOnlineCount,
              })
            : t('rules.page.appRouting.onlineBases')}
      </Button>
    </Stack>
  )

  const profileMetaLine = (
    <Typography variant="caption" color="text.secondary">
      {t('rules.page.appRouting.profileLabel')}{' '}
      <strong>{displayProfileName}</strong>
      {scanResult
        ? ` · ${t('rules.page.appRouting.pcSummary', {
            games: scanResult.games.length,
            exes: scanResult.executables.length,
          })}`
        : ''}
      {totalOnlineCount > 0
        ? ` · ${t('rules.page.appRouting.onlineSummary', {
            count: totalOnlineCount,
          })}`
        : ''}
    </Typography>
  )

  const bodyContent = (
    <>
      <DialogContent
        sx={{
          px: 3,
          py: 2,
          display: 'flex',
          flexDirection: 'column',
          gap: 1.5,
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        {embedded && (
          <Box
            sx={{
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 1,
            }}
          >
            {profileMetaLine}
            {toolbarActions}
          </Box>
        )}

        {/* Global settings strip */}
          <Box
            sx={{
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 1,
              px: 1.75,
              py: 1.25,
              borderRadius: '14px',
              bgcolor: 'var(--inset-background-color, action.hover)',
            }}
          >
            {/* Row 1: General traffic, Other games, Route for new rules */}
            <Box
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 1.5,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <Typography variant="body2" color="text.secondary">
                  {t('rules.page.appRouting.generalTraffic')}
                </Typography>
                <Select
                  size="small"
                  value={
                    routingState.settings.generalMode === 'whitelist'
                      ? 'whitelist'
                      : 'all'
                  }
                  onChange={(e) => {
                    const generalMode = e.target.value
                    updateAndPersist((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, generalMode },
                    }))
                  }}
                  sx={{ minWidth: 230 }}
                >
                  <MenuItem value="all">
                    {t('rules.page.appRouting.generalModeAll', {
                      group: effectiveMainGroup,
                    })}
                  </MenuItem>
                  <MenuItem value="whitelist">
                    {t('rules.page.appRouting.generalModeWhitelist')}
                  </MenuItem>
                </Select>
              </Box>

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <Typography variant="body2" color="text.secondary">
                  {t('rules.page.appRouting.otherGames')}
                </Typography>
                <Select
                  size="small"
                  value={effectiveGamesMode}
                  onChange={(e) => {
                    const gamesMode = e.target.value
                    updateAndPersist((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, gamesMode },
                    }))
                  }}
                  sx={{ minWidth: 245 }}
                >
                  {hasDedicatedGamesGroup && (
                    <MenuItem value="follow_group">
                      {topology?.liveGamesNode
                        ? t('rules.page.appRouting.gamesModeFollowGroupNow', {
                            group: effectiveGamesGroup,
                            now: topology.liveGamesNode,
                          })
                        : t('rules.page.appRouting.gamesModeFollowGroup', {
                            group: effectiveGamesGroup,
                          })}
                    </MenuItem>
                  )}
                  <MenuItem value="direct">
                    {t('rules.page.appRouting.gamesModeDirect')}
                  </MenuItem>
                  <MenuItem value="off">
                    {t('rules.page.appRouting.gamesModeOff')}
                  </MenuItem>
                </Select>
              </Box>

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <Tooltip title={t('rules.page.appRouting.newRuleTargetHint')}>
                  <Box
                    sx={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 0.4,
                      cursor: 'help',
                    }}
                  >
                    <Typography variant="body2" color="text.secondary">
                      {t('rules.page.appRouting.newRuleTarget')}
                    </Typography>
                    <InfoOutlined
                      sx={{ fontSize: 15, color: 'text.secondary' }}
                    />
                  </Box>
                </Tooltip>
                <Select
                  size="small"
                  value={safeDefaultTarget}
                  onChange={(e) => {
                    const target = e.target.value
                    setCustomRuleTarget(target)
                    updateAndPersist((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, defaultTarget: target },
                    }))
                  }}
                  sx={{ minWidth: 140 }}
                >
                  {targetOptions.map((opt) => (
                    <MenuItem key={opt} value={opt}>
                      {opt}
                    </MenuItem>
                  ))}
                </Select>
              </Box>
            </Box>

            {/* Row 2: +Launcher, +Anti-cheat (outside Advanced!), contextual hint, Advanced toggle */}
            <Box
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 1.5,
              }}
            >
              <Tooltip title={t('rules.page.appRouting.addLauncherHint')}>
                <FormControlLabel
                  sx={{ m: 0 }}
                  control={
                    <Switch
                      size="small"
                      checked={routingState.settings.addLauncher}
                      onChange={(e) => {
                        const checked = e.target.checked
                        updateAndPersist((prev) => ({
                          ...prev,
                          settings: {
                            ...prev.settings,
                            addLauncher: checked,
                          },
                        }))
                      }}
                    />
                  }
                  label={
                    <Typography variant="body2">
                      {t('rules.page.appRouting.addLauncher')}
                    </Typography>
                  }
                />
              </Tooltip>

              <Tooltip title={t('rules.page.appRouting.addAnticheatHint')}>
                <FormControlLabel
                  sx={{ m: 0 }}
                  control={
                    <Switch
                      size="small"
                      checked={routingState.settings.addAnticheat}
                      onChange={(e) => {
                        const checked = e.target.checked
                        updateAndPersist((prev) => ({
                          ...prev,
                          settings: {
                            ...prev.settings,
                            addAnticheat: checked,
                          },
                        }))
                      }}
                    />
                  }
                  label={
                    <Typography variant="body2">
                      {t('rules.page.appRouting.addAnticheat')}
                    </Typography>
                  }
                />
              </Tooltip>

              {hasDedicatedGamesGroup &&
                effectiveGamesMode === 'follow_group' && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ flex: 1, minWidth: 220 }}
                  >
                    {t('rules.page.appRouting.followGroupHint', {
                      group: effectiveGamesGroup,
                    })}
                  </Typography>
                )}

              <Button
                size="small"
                variant={showAdvancedSettings ? 'contained' : 'outlined'}
                color={showAdvancedSettings ? 'primary' : 'inherit'}
                startIcon={<TuneRounded />}
                onClick={() => setShowAdvancedSettings((v) => !v)}
                sx={{ ml: 'auto' }}
              >
                {t('rules.page.appRouting.advancedSettings')}
              </Button>
            </Box>

            <Collapse in={showAdvancedSettings}>
              <Divider sx={{ my: 0.5 }} />
              <Box
                sx={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 1,
                  pt: 0.5,
                }}
              >
                <Box
                  sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 1.5,
                  }}
                >
                  <FormControlLabel
                    control={
                      <Switch
                        size="small"
                        checked={routingState.settings.matchMode === 'path'}
                        onChange={(e) => {
                          const matchMode = e.target.checked
                            ? 'path'
                            : 'process'
                          updateAndPersist((prev) => ({
                            ...prev,
                            settings: { ...prev.settings, matchMode },
                          }))
                        }}
                      />
                    }
                    label={
                      <Typography variant="body2">
                        {t('rules.page.appRouting.advanced.matchByFolder')}
                      </Typography>
                    }
                  />

                  {routingState.settings.generalMode === 'whitelist' && (
                    <FormControlLabel
                      control={
                        <Switch
                          size="small"
                          checked={routingState.settings.strictGeneralWhitelist}
                          onChange={(e) => {
                            const checked = e.target.checked
                            updateAndPersist((prev) => ({
                              ...prev,
                              settings: {
                                ...prev.settings,
                                strictGeneralWhitelist: checked,
                              },
                            }))
                          }}
                        />
                      }
                      label={
                        <Tooltip
                          title={t(
                            'rules.page.appRouting.advanced.strictGeneralHint',
                          )}
                        >
                          <Typography variant="body2">
                            {t('rules.page.appRouting.advanced.strictGeneral')}
                          </Typography>
                        </Tooltip>
                      }
                    />
                  )}

                  <FormControlLabel
                    control={
                      <Switch
                        size="small"
                        checked={routingState.settings.steamDownloadsDirect}
                        onChange={(e) => {
                          const checked = e.target.checked
                          updateAndPersist((prev) => ({
                            ...prev,
                            settings: {
                              ...prev.settings,
                              steamDownloadsDirect: checked,
                            },
                          }))
                        }}
                      />
                    }
                    label={
                      <Typography variant="body2">
                        {t(
                          'rules.page.appRouting.advanced.steamDownloadsDirect',
                        )}
                      </Typography>
                    }
                  />

                  <FormControlLabel
                    control={
                      <Switch
                        size="small"
                        checked={routingState.settings.useOnlineGamesProvider}
                        onChange={(e) => {
                          const checked = e.target.checked
                          updateAndPersist((prev) => ({
                            ...prev,
                            settings: {
                              ...prev.settings,
                              useOnlineGamesProvider: checked,
                            },
                          }))
                        }}
                      />
                    }
                    label={
                      <Typography variant="body2">
                        {t(
                          'rules.page.appRouting.advanced.onlineGamesProvider',
                        )}
                      </Typography>
                    }
                  />

                  <FormControlLabel
                    control={
                      <Switch
                        size="small"
                        checked={routingState.settings.gameDnsHygiene}
                        onChange={(e) => {
                          const checked = e.target.checked
                          updateAndPersist((prev) => ({
                            ...prev,
                            settings: {
                              ...prev.settings,
                              gameDnsHygiene: checked,
                            },
                          }))
                        }}
                      />
                    }
                    label={
                      <Typography variant="body2">
                        {t('rules.page.appRouting.advanced.gameDnsHygiene')}
                      </Typography>
                    }
                  />
                </Box>

                {topology && (
                  <Box
                    sx={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: 1.5,
                    }}
                  >
                    <Box
                      sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}
                    >
                      <Typography variant="caption" color="text.secondary">
                        {t('rules.page.appRouting.advanced.mainGroupLabel')}
                      </Typography>
                      <Select
                        size="small"
                        value={routingState.settings.mainGroup || ''}
                        displayEmpty
                        onChange={(e) => {
                          const val = e.target.value
                          updateAndPersist((prev) => ({
                            ...prev,
                            settings: { ...prev.settings, mainGroup: val },
                          }))
                        }}
                        sx={{ minWidth: 155 }}
                      >
                        <MenuItem value="">
                          {t('rules.page.appRouting.advanced.autoGroup', {
                            group: topology.mainGroup,
                          })}
                        </MenuItem>
                        {topology.selectableGroups.map((g) => (
                          <MenuItem key={g} value={g}>
                            {g}
                          </MenuItem>
                        ))}
                      </Select>
                    </Box>

                    <Box
                      sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}
                    >
                      <Typography variant="caption" color="text.secondary">
                        {t('rules.page.appRouting.advanced.gamesGroupLabel')}
                      </Typography>
                      <Select
                        size="small"
                        value={routingState.settings.gamesGroup || ''}
                        displayEmpty
                        onChange={(e) => {
                          const val = e.target.value
                          updateAndPersist((prev) => ({
                            ...prev,
                            settings: { ...prev.settings, gamesGroup: val },
                          }))
                        }}
                        sx={{ minWidth: 155 }}
                      >
                        <MenuItem value="">
                          {t('rules.page.appRouting.advanced.autoGroup', {
                            group: topology.gamesGroup,
                          })}
                        </MenuItem>
                        {topology.selectableGroups.map((g) => (
                          <MenuItem key={g} value={g}>
                            {g}
                          </MenuItem>
                        ))}
                      </Select>
                    </Box>

                    {topology.detectedServices.length > 0 && (
                      <Box
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 0.5,
                          flexWrap: 'wrap',
                        }}
                      >
                        <Typography variant="caption" color="text.secondary">
                          {t(
                            'rules.page.appRouting.advanced.independentServices',
                          )}
                        </Typography>
                        {topology.selectableGroups
                          .filter(
                            (g) =>
                              g !==
                                (routingState.settings.mainGroup ||
                                  topology.mainGroup) &&
                              g !==
                                (routingState.settings.gamesGroup ||
                                  topology.gamesGroup),
                          )
                          .map((svc) => {
                            const activeList = routingState.settings
                              .keepServicesCustom
                              ? routingState.settings.keepServices
                              : topology.detectedServices
                            const isKept = activeList.includes(svc)
                            return (
                              <Chip
                                key={svc}
                                size="small"
                                label={svc}
                                color={isKept ? 'primary' : 'default'}
                                variant={isKept ? 'filled' : 'outlined'}
                                clickable
                                onClick={() => {
                                  updateAndPersist((prev) => {
                                    const base = prev.settings
                                      .keepServicesCustom
                                      ? prev.settings.keepServices
                                      : topology.detectedServices
                                    const next = base.includes(svc)
                                      ? base.filter((s) => s !== svc)
                                      : [...base, svc]
                                    return {
                                      ...prev,
                                      settings: {
                                        ...prev.settings,
                                        keepServicesCustom: true,
                                        keepServices: next,
                                      },
                                    }
                                  })
                                }}
                              />
                            )
                          })}
                      </Box>
                    )}
                  </Box>
                )}

                <Box
                  sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 0.75,
                  }}
                >
                  <Typography variant="caption" color="text.secondary">
                    {t('rules.page.appRouting.advanced.customGameFolders')}
                  </Typography>
                  {(routingState.settings.customGameFolders ?? []).map(
                    (folder) => (
                      <Chip
                        key={folder}
                        size="small"
                        label={folder}
                        onDelete={() => {
                          updateAndPersist((prev) => ({
                            ...prev,
                            settings: {
                              ...prev.settings,
                              customGameFolders: (
                                prev.settings.customGameFolders ?? []
                              ).filter((f) => f !== folder),
                            },
                          }))
                        }}
                      />
                    ),
                  )}
                  <TextField
                    size="small"
                    value={customFolderInput}
                    onChange={(e) => setCustomFolderInput(e.target.value)}
                    placeholder={t(
                      'rules.page.appRouting.advanced.customFolderPlaceholder',
                    )}
                    sx={{ width: 220 }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const val = customFolderInput.trim()
                        if (val) {
                          updateAndPersist((prev) => ({
                            ...prev,
                            settings: {
                              ...prev.settings,
                              customGameFolders: Array.from(
                                new Set([
                                  ...(prev.settings.customGameFolders ?? []),
                                  val,
                                ]),
                              ),
                            },
                          }))
                          setCustomFolderInput('')
                        }
                      }
                    }}
                  />
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => {
                      const val = customFolderInput.trim()
                      if (!val) return
                      updateAndPersist((prev) => ({
                        ...prev,
                        settings: {
                          ...prev.settings,
                          customGameFolders: Array.from(
                            new Set([
                              ...(prev.settings.customGameFolders ?? []),
                              val,
                            ]),
                          ),
                        },
                      }))
                      setCustomFolderInput('')
                    }}
                  >
                    {t('rules.page.appRouting.advanced.addFolderBtn')}
                  </Button>
                </Box>
              </Box>
            </Collapse>
          </Box>

          {/* Main 2-column workspace with equal 50/50 split and independent nested scroll */}
          <Box
            sx={{
              flex: 1,
              minHeight: 0,
              overflow: 'hidden',
              display: 'grid',
              gridTemplateColumns: {
                xs: '1fr',
                md: 'minmax(0, 1fr) minmax(0, 1fr)',
              },
              gridTemplateRows: {
                xs: 'minmax(0, 1fr) minmax(0, 1fr)',
                md: 'minmax(0, 1fr)',
              },
              gap: 1.5,
            }}
          >
            {/* Left Column: Catalog & Detected PC Software */}
            <Box
              sx={{
                display: 'flex',
                flexDirection: 'column',
                bgcolor: 'var(--inset-background-color, action.hover)',
                borderRadius: '16px',
                overflow: 'hidden',
                minHeight: 0,
                height: '100%',
              }}
            >
              <Box
                sx={{
                  flexShrink: 0,
                  p: 1.25,
                  borderBottom:
                    '1px solid var(--card-divider-color, var(--divider-color))',
                }}
              >
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{ alignItems: 'center' }}
                >
                  <TextField
                    fullWidth
                    size="small"
                    value={searchText}
                    onChange={(e) => {
                      setSearchText(e.target.value)
                      setVisibleLimit(120)
                    }}
                    placeholder={t('rules.page.appRouting.searchPlaceholder')}
                    slotProps={{
                      input: {
                        startAdornment: (
                          <InputAdornment position="start">
                            <SearchRounded fontSize="small" />
                          </InputAdornment>
                        ),
                      },
                    }}
                  />
                  <Tooltip
                    title={t('rules.page.appRouting.addCustomSourceTooltip')}
                  >
                    <IconButton
                      size="small"
                      color={showCustomSourceBox ? 'primary' : 'default'}
                      onClick={() => setShowCustomSourceBox((v) => !v)}
                    >
                      <LinkRounded fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>

                <Box
                  sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1 }}
                >
                  {CATEGORY_IDS.map((catId) => (
                    <Chip
                      key={catId}
                      label={t(`rules.page.appRouting.categories.${catId}`)}
                      size="small"
                      clickable
                      color={activeCategory === catId ? 'primary' : 'default'}
                      variant={
                        activeCategory === catId ? 'filled' : 'outlined'
                      }
                      onClick={() => {
                        setActiveCategory(catId)
                        setVisibleLimit(120)
                      }}
                    />
                  ))}
                  <Chip
                    label={`${allCatalogCards.length}`}
                    size="small"
                    variant="outlined"
                    sx={{ ml: 'auto', opacity: 0.75 }}
                  />
                </Box>

                <Collapse in={showCustomSourceBox}>
                  <Box
                    sx={{
                      mt: 1,
                      p: 1,
                      borderRadius: 1.5,
                      bgcolor: 'action.hover',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 0.75,
                    }}
                  >
                    <Stack direction="row" spacing={0.75}>
                      <TextField
                        size="small"
                        value={customSrcName}
                        onChange={(e) => setCustomSrcName(e.target.value)}
                        placeholder={t(
                          'rules.page.appRouting.customSourceNamePlaceholder',
                        )}
                        sx={{ width: 150 }}
                      />
                      <TextField
                        size="small"
                        fullWidth
                        value={customSrcUrl}
                        onChange={(e) => setCustomSrcUrl(e.target.value)}
                        placeholder="https://github.com/.../games.yaml"
                      />
                      <Button
                        size="small"
                        variant="contained"
                        onClick={handleAddCustomSource}
                      >
                        {t('rules.page.appRouting.ok')}
                      </Button>
                    </Stack>
                    {customSources.length > 0 && (
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                        {customSources.map((src) => (
                          <Chip
                            key={src.id}
                            size="small"
                            label={src.name}
                            onDelete={() => handleRemoveCustomSource(src.id)}
                          />
                        ))}
                      </Box>
                    )}
                  </Box>
                </Collapse>
              </Box>

              <Box
                sx={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  p: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 1,
                }}
              >
                {visibleCards.length === 0 ? (
                  <Box sx={{ p: 3, textAlign: 'center' }}>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      sx={{ mb: 1.25 }}
                    >
                      {t('rules.page.appRouting.emptySearch')}
                    </Typography>
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<FolderOpenRounded />}
                      onClick={() => setScannerOpen(true)}
                    >
                      {t('rules.page.appRouting.pickFolderOnPc')}
                    </Button>
                  </Box>
                ) : (
                  <>
                    {visibleCards.map((card) => (
                      <Box
                        key={card.key}
                        sx={(theme) => ({
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 1.25,
                          p: 1.25,
                          borderRadius: '8px',
                          bgcolor: card.added
                            ? alpha(theme.palette.primary.main, 0.14)
                            : 'var(--card-background-color, background.paper)',
                          transition: 'none',
                          '&:hover': {
                            bgcolor: card.added
                              ? alpha(theme.palette.primary.main, 0.2)
                              : alpha(theme.palette.text.primary, 0.05),
                          },
                          flexShrink: 0,
                        })}
                      >
                        <AppAvatar
                          name={card.name}
                          category={card.category}
                          localDataUrl={localIcons[card.key]}
                          media={card.media}
                        />

                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Box
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 0.75,
                              flexWrap: 'wrap',
                            }}
                          >
                            <Typography variant="subtitle2" noWrap>
                              {card.name}
                            </Typography>
                            {card.running && (
                              <Chip
                                label={t('rules.page.appRouting.badges.running')}
                                size="small"
                                color="success"
                                variant="outlined"
                              />
                            )}
                            {!card.running && card.installed && (
                              <Chip
                                label={t(
                                  'rules.page.appRouting.badges.installed',
                                )}
                                size="small"
                                color="info"
                                variant="outlined"
                              />
                            )}
                          </Box>
                          <Typography
                            variant="caption"
                            color="text.secondary"
                            noWrap
                            sx={{ display: 'block' }}
                          >
                            {card.subtitle}
                          </Typography>
                        </Box>

                        {card.added ? (
                          <Chip
                            icon={<CheckCircleOutlineRounded />}
                            label={t('rules.page.appRouting.badges.added')}
                            size="small"
                            color="primary"
                            variant="outlined"
                            sx={{ flexShrink: 0 }}
                          />
                        ) : (
                          <Button
                            size="small"
                            variant="contained"
                            color="primary"
                            disabled={addingCardKey === card.key}
                            startIcon={
                              addingCardKey === card.key ? (
                                <CircularProgress size={14} color="inherit" />
                              ) : (
                                <AddRounded />
                              )
                            }
                            onClick={() => void handleAddCard(card)}
                            sx={{ flexShrink: 0 }}
                          >
                            {t('rules.page.appRouting.addButton')}
                          </Button>
                        )}
                      </Box>
                    ))}

                    {allCatalogCards.length > visibleCards.length && (
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => setVisibleLimit((v) => v + 120)}
                        sx={{ flexShrink: 0, mt: 0.5 }}
                      >
                        {t('rules.page.appRouting.showMore', {
                          count: allCatalogCards.length - visibleCards.length,
                        })}
                      </Button>
                    )}
                  </>
                )}
              </Box>
            </Box>

            {/* Right Column: Active Blocks, Diagnostics, Custom Rules */}
            <Box
              sx={{
                display: 'flex',
                flexDirection: 'column',
                bgcolor: 'var(--inset-background-color, action.hover)',
                borderRadius: '16px',
                overflow: 'hidden',
                minHeight: 0,
                height: '100%',
              }}
            >
              <Box
                sx={{
                  flexShrink: 0,
                  p: 1.25,
                  borderBottom:
                    '1px solid var(--card-divider-color, var(--divider-color))',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 1,
                }}
              >
                <Typography variant="subtitle2">
                  {t('rules.page.appRouting.configuredApps', {
                    count: routingState.prependBlocks.length,
                  })}
                </Typography>
                <Stack direction="row" spacing={0.75}>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<SportsEsportsRounded />}
                    onClick={handleApplyStarterPreset}
                  >
                    {t('rules.page.appRouting.starterPack')}
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<AddRounded />}
                    onClick={() => setShowCustomForm((prev) => !prev)}
                  >
                    {t('rules.page.appRouting.customRule')}
                  </Button>
                  <Tooltip title={t('rules.page.appRouting.showYamlTooltip')}>
                    <IconButton
                      size="small"
                      color={showYamlPreview ? 'primary' : 'default'}
                      onClick={() => setShowYamlPreview((prev) => !prev)}
                    >
                      <CodeRounded fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>
              </Box>

              <Collapse in={showCustomForm} sx={{ flexShrink: 0 }}>
                <Box
                  sx={{
                    p: 1.25,
                    borderBottom: '1px solid',
                    borderColor: 'divider',
                    bgcolor: 'action.hover',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1,
                  }}
                >
                  <Stack direction="row" spacing={1}>
                    <Select
                      size="small"
                      value={customRuleType}
                      onChange={(e) => setCustomRuleType(e.target.value)}
                      sx={{ minWidth: 185 }}
                    >
                      {CUSTOM_RULE_TYPES.map((rt) => (
                        <MenuItem key={rt} value={rt}>
                          {rt}
                        </MenuItem>
                      ))}
                    </Select>
                    <TextField
                      size="small"
                      fullWidth
                      value={customRuleValue}
                      onChange={(e) => setCustomRuleValue(e.target.value)}
                      placeholder={
                        customRuleType === 'PROCESS-NAME'
                          ? 'game.exe'
                          : customRuleType === 'GEOSITE'
                            ? 'discord'
                            : 'example.com'
                      }
                    />
                  </Stack>
                  <Stack direction="row" spacing={1}>
                    <TextField
                      size="small"
                      fullWidth
                      value={customRuleName}
                      onChange={(e) => setCustomRuleName(e.target.value)}
                      placeholder={t(
                        'rules.page.appRouting.blockNamePlaceholder',
                      )}
                    />
                    <Select
                      size="small"
                      value={safeCustomRuleTarget}
                      onChange={(e) => setCustomRuleTarget(e.target.value)}
                      sx={{ minWidth: 140 }}
                    >
                      {targetOptions.map((opt) => (
                        <MenuItem key={opt} value={opt}>
                          {opt}
                        </MenuItem>
                      ))}
                    </Select>
                    <Button
                      size="small"
                      variant="contained"
                      onClick={handleAddCustomRule}
                    >
                      {t('rules.page.appRouting.ok')}
                    </Button>
                  </Stack>
                </Box>
              </Collapse>

              {diagnostics.length > 0 && (
                <Box
                  sx={{
                    flexShrink: 0,
                    p: 1,
                    borderBottom: '1px solid',
                    borderColor: 'divider',
                  }}
                >
                  {diagnostics.map((issue) => (
                    <Alert
                      key={issue.id}
                      severity="warning"
                      icon={<WarningAmberRounded fontSize="small" />}
                      action={
                        <Button
                          size="small"
                          color="inherit"
                          startIcon={<AutoFixHighRounded />}
                          onClick={() => {
                            updateAndPersist((prev) => {
                              const fixed = issue.fix(
                                prev.prependBlocks,
                                prev.appendBlocks,
                              )
                              return { ...prev, ...fixed }
                            })
                          }}
                        >
                          {issue.fixLabel}
                        </Button>
                      }
                      sx={{ py: 0.25, mb: 0.5 }}
                    >
                      <Typography variant="caption">{issue.text}</Typography>
                    </Alert>
                  ))}
                </Box>
              )}

              <Box
                sx={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  p: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 1,
                }}
              >
                {showYamlPreview ? (
                  <Box
                    component="pre"
                    sx={{
                      m: 0,
                      p: 1.25,
                      borderRadius: '8px',
                      bgcolor: 'var(--card-background-color, background.paper)',
                      fontFamily: 'monospace',
                      fontSize: '12px',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-all',
                    }}
                  >
                    {previewYaml}
                  </Box>
                ) : routingState.prependBlocks.length === 0 ? (
                  <Box sx={{ p: 3, textAlign: 'center' }}>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      sx={{ mb: 1 }}
                    >
                      {t('rules.page.appRouting.emptyList')}
                    </Typography>
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<SportsEsportsRounded />}
                      onClick={handleApplyStarterPreset}
                    >
                      {t('rules.page.appRouting.addStarterPackButton')}
                    </Button>
                  </Box>
                ) : (
                  routingState.prependBlocks.map((block) => {
                    const expanded = Boolean(expandedBlockIds[block.id])
                    const media = resolveBlockMedia(
                      block.sourceId,
                      block.name,
                      block.rules.map((r) => r.value),
                    )
                    return (
                      <Box
                        key={block.id}
                        sx={{
                          bgcolor:
                            'var(--card-background-color, background.paper)',
                          borderRadius: '8px',
                          overflow: 'hidden',
                          flexShrink: 0,
                        }}
                      >
                        <Box
                          sx={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 1,
                            p: 1,
                          }}
                        >
                          <Box
                            onClick={() =>
                              setExpandedBlockIds((prev) => ({
                                ...prev,
                                [block.id]: !prev[block.id],
                              }))
                            }
                            sx={{
                              minWidth: 0,
                              flex: 1,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 1,
                            }}
                          >
                            {expanded ? (
                              <ExpandLessRounded fontSize="small" />
                            ) : (
                              <ExpandMoreRounded fontSize="small" />
                            )}
                            <AppAvatar
                              name={block.name}
                              category={block.category}
                              localDataUrl={lookupLocalIconForBlock(block)}
                              media={media}
                              isFolder={block.sourceId.startsWith('folder_')}
                              size={30}
                            />
                            <Box sx={{ minWidth: 0 }}>
                              <Typography variant="subtitle2" noWrap>
                                {block.name}
                              </Typography>
                              <Typography
                                variant="caption"
                                color="text.secondary"
                              >
                                {t('rules.page.appRouting.rulesCount', {
                                  count: block.rules.length,
                                })}
                              </Typography>
                            </Box>
                          </Box>

                          <Stack
                            direction="row"
                            spacing={0.5}
                            sx={{ alignItems: 'center' }}
                          >
                            <Select
                              size="small"
                              value={block.target}
                              onChange={(e) =>
                                handleChangeBlockTarget(
                                  block.id,
                                  e.target.value,
                                )
                              }
                              sx={{
                                minWidth: 115,
                                height: 30,
                                fontSize: '0.8rem',
                              }}
                            >
                              {targetOptions.map((opt) => (
                                <MenuItem key={opt} value={opt}>
                                  {opt}
                                </MenuItem>
                              ))}
                            </Select>
                            <IconButton
                              size="small"
                              color="error"
                              onClick={() => handleDeleteBlock(block.id)}
                            >
                              <DeleteOutlineRounded fontSize="small" />
                            </IconButton>
                          </Stack>
                        </Box>

                        <Collapse in={expanded}>
                          <Box
                            sx={{
                              mx: 1,
                              mb: 1,
                              p: 1,
                              borderRadius: '6px',
                              bgcolor:
                                'var(--inset-background-color, action.hover)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 0.5,
                            }}
                          >
                            {block.rules.map((rule) => (
                              <Box
                                key={rule.id}
                                sx={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 1,
                                }}
                              >
                                <Box
                                  sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 0.75,
                                    minWidth: 0,
                                  }}
                                >
                                  <Chip
                                    label={getRoleLabel(rule.role)}
                                    size="small"
                                    variant="outlined"
                                  />
                                  <Typography
                                    variant="caption"
                                    sx={{ fontFamily: 'monospace' }}
                                    noWrap
                                  >
                                    {formatRuleLine(rule)}
                                  </Typography>
                                </Box>
                                <IconButton
                                  size="small"
                                  onClick={() =>
                                    handleDeleteRule(block.id, rule.id)
                                  }
                                >
                                  <DeleteOutlineRounded fontSize="inherit" />
                                </IconButton>
                              </Box>
                            ))}
                          </Box>
                        </Collapse>
                      </Box>
                    )
                  })
                )}
              </Box>
            </Box>
          </Box>
        </DialogContent>

        <Divider
          sx={{
            borderColor: 'var(--card-divider-color, var(--divider-color))',
          }}
        />

        <DialogActions
          sx={{
            px: 3,
            py: 2,
            justifyContent: 'space-between',
            flexShrink: 0,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="caption" color="text.secondary">
              {activeLivePreview
                ? t('rules.page.appRouting.footerSummary', {
                    user: activeLivePreview.userRuleCount,
                    system: activeLivePreview.systemRuleCount,
                    total: activeLivePreview.totalRuleCount,
                  })
                : t('rules.page.appRouting.footerSummary', {
                    user: effectiveBundle.userRuleCount,
                    system: effectiveBundle.systemRuleCount,
                    total: effectiveBundle.totalRuleCount,
                  })}
            </Typography>
            {(routingState.enabled ||
              routingState.appliedPrependLines.length > 0 ||
              routingState.prependBlocks.length > 0) && (
              <Button
                size="small"
                color="warning"
                startIcon={<RestartAltRounded />}
                disabled={applying}
                onClick={handleResetProfileRules}
              >
                {t('rules.page.appRouting.resetInProfile')}
              </Button>
            )}
          </Box>

          <Stack direction="row" spacing={1}>
            <Button variant="outlined" onClick={onClose} disabled={applying}>
              {t('shared.actions.cancel')}
            </Button>
            <Button
              variant="contained"
              color="primary"
              disabled={applying || !currentProfile}
              onClick={handleApplyToClash}
            >
              {applying
                ? t('rules.page.appRouting.applying')
                : t('rules.page.appRouting.applyButton')}
            </Button>
          </Stack>
        </DialogActions>
    </>
  )

  return (
    <>
      {embedded ? (
        bodyContent
      ) : (
        <Dialog
          open={open}
          onClose={onClose}
          maxWidth="xl"
          fullWidth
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
          <DialogTitle sx={{ pb: 1.5, flexShrink: 0 }}>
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
                <AppsRounded color="primary" />
                <Box>
                  <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
                    {t('rules.page.appRouting.dialogTitle')}
                  </Typography>
                  {profileMetaLine}
                </Box>
              </Box>
              {toolbarActions}
            </Box>
          </DialogTitle>

          <Divider
            sx={{
              borderColor: 'var(--card-divider-color, var(--divider-color))',
            }}
          />

          {bodyContent}
        </Dialog>
      )}

      <FolderScannerDialog
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        targetOptions={targetOptions}
        defaultTarget={safeDefaultTarget}
        onAddBlock={(block) => {
          updateAndPersist((prev) => ({
            ...prev,
            prependBlocks: [...prev.prependBlocks, block],
          }))
          showNotice.success(
            t('rules.page.appRouting.notices.folderBlockAdded', {
              name: block.name,
              target: block.target,
            }),
          )
        }}
      />
    </>
  )
}
