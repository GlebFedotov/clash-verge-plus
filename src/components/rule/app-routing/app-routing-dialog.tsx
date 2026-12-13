import {
  AddRounded,
  AppsRounded,
  AutoFixHighRounded,
  CheckBoxOutlined,
  CheckCircleOutlineRounded,
  CheckRounded,
  ChevronRightRounded,
  CloseRounded,
  CloudSyncRounded,
  CodeRounded,
  DeleteOutlineRounded,
  ExpandLessRounded,
  ExpandMoreRounded,
  FolderOpenRounded,
  KeyboardArrowDownRounded,
  LinkRounded,
  PauseRounded,
  PlayArrowRounded,
  RefreshRounded,
  RestartAltRounded,
  SearchRounded,
  SportsEsportsRounded,
  SwapHorizRounded,
  TuneRounded,
  WarningAmberRounded,
} from '@mui/icons-material'
import {
  Alert,
  alpha,
  Box,
  Button,
  Checkbox,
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
  Menu,
  MenuItem,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { useLockFn } from 'ahooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Switch } from '@/components/base'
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
  GAMES_SYNTHETIC_GROUP,
  LEGACY_MODE_GROUPS,
  type ListAction,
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
  groupBlocksByEffectiveRoute,
  isBlockInState,
  isGamesBypassActive,
  normalizeListAction,
  normalizeRestMode,
  resolveBlockEffectiveTarget,
  resolveGlobalTarget,
  resolveNewCardTarget,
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
  const [restMenuAnchor, setRestMenuAnchor] = useState<HTMLElement | null>(null)
  const [selectMode, setSelectMode] = useState(false)
  const [selectedBlockIds, setSelectedBlockIds] = useState<string[]>([])
  const [collapsedSections, setCollapsedSections] = useState<
    Record<string, boolean>
  >({})
  const [moveMenuState, setMoveMenuState] = useState<{
    anchor: HTMLElement
    blockIds: string[]
  } | null>(null)

  const [customRuleType, setCustomRuleType] = useState('PROCESS-NAME')
  const [customRuleValue, setCustomRuleValue] = useState('')
  const [customRuleName, setCustomRuleName] = useState('')
  const [customRuleTarget, setCustomRuleTarget] = useState('')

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

  const proxyTargetOptions = useMemo(() => {
    const groups = (proxyView?.groups ?? [])
      .map((g) => g.name)
      .filter(
        (name) =>
          Boolean(name) && name !== 'GLOBAL' && !LEGACY_MODE_GROUPS.has(name),
      )
    const topoGroups = topology?.selectableGroups ?? []
    const merged: string[] = []
    const addUnique = (name?: string) => {
      if (
        name &&
        !merged.includes(name) &&
        !LEGACY_MODE_GROUPS.has(name) &&
        !BUILTIN_POLICIES.includes(name)
      ) {
        merged.push(name)
      }
    }
    for (const g of groups) addUnique(g)
    for (const g of topoGroups) addUnique(g)
    if (
      merged.length === 0 ||
      routingState.settings.defaultTarget === 'PROXY'
    ) {
      addUnique('PROXY')
    }
    return merged
  }, [
    proxyView,
    routingState.settings.defaultTarget,
    topology?.selectableGroups,
  ])

  const targetOptions = useMemo(() => {
    const merged: string[] = [...proxyTargetOptions]
    const addUnique = (name?: string) => {
      if (name && !merged.includes(name) && !LEGACY_MODE_GROUPS.has(name)) {
        merged.push(name)
      }
    }
    for (const policy of BUILTIN_POLICIES) addUnique(policy)
    for (const blk of routingState.prependBlocks) {
      if (blk.target) addUnique(blk.target)
    }
    return merged
  }, [proxyTargetOptions, routingState.prependBlocks])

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

        // Prefer the real visible main VPN group over generic "PROXY"
        const resolvedDefaultTarget =
          (!savedState.settings.defaultTarget ||
            savedState.settings.defaultTarget === 'PROXY' ||
            savedState.settings.defaultTarget === 'DIRECT') &&
          topo?.mainGroup &&
          topo.mainGroup !== 'DIRECT' &&
          topo.selectableGroups.includes(topo.mainGroup)
            ? topo.mainGroup
            : savedState.settings.defaultTarget || topo?.mainGroup || 'PROXY'

        // Resolve synthetic __games__ marker to the profile's dedicated games group if present
        const rawRestGroups = savedState.settings.restDirectGroups ?? []
        const resolvedRestGroups =
          topo?.hasDedicatedGamesGroup &&
          topo.gamesGroup &&
          rawRestGroups.includes(GAMES_SYNTHETIC_GROUP)
            ? Array.from(
                new Set(
                  rawRestGroups.map((g) =>
                    g === GAMES_SYNTHETIC_GROUP ? topo.gamesGroup : g,
                  ),
                ),
              )
            : rawRestGroups

        const syncedState: AppRoutingState = {
          ...savedState,
          settings: {
            ...savedState.settings,
            defaultTarget: resolvedDefaultTarget,
            restDirectGroups: resolvedRestGroups,
          },
        }
        setRoutingState(syncedState)
        setTopology(topo)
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

  const effectiveMainGroup =
    routingState.settings.mainGroup || topology?.mainGroup || 'VPN'
  const hasDedicatedGamesGroup = Boolean(topology?.hasDedicatedGamesGroup)
  const effectiveGamesGroup =
    routingState.settings.gamesGroup || topology?.gamesGroup || ''

  const listAction: ListAction = normalizeListAction(
    routingState.settings.listAction,
  )
  const isIgnored = listAction === 'ignore'
  const restDirectGroups = useMemo(
    () => routingState.settings.restDirectGroups ?? [],
    [routingState.settings.restDirectGroups],
  )
  const restMode = normalizeRestMode(
    routingState.settings.restMode,
    listAction,
    restDirectGroups,
  )
  const gamesBypassActive = isGamesBypassActive(
    routingState.settings,
    effectiveGamesGroup,
    hasDedicatedGamesGroup,
  )

  const safeProxyTarget = useMemo(() => {
    const dt = routingState.settings.defaultTarget
    if (dt && proxyTargetOptions.includes(dt)) return dt
    if (
      topology?.mainGroup &&
      proxyTargetOptions.includes(topology.mainGroup)
    ) {
      return topology.mainGroup
    }
    return proxyTargetOptions[0] ?? 'PROXY'
  }, [
    proxyTargetOptions,
    routingState.settings.defaultTarget,
    topology?.mainGroup,
  ])

  const effectiveSettingsView = useMemo(
    () => ({
      ...routingState.settings,
      listAction,
      defaultTarget: safeProxyTarget,
      restMode,
      restDirectGroups,
    }),
    [
      listAction,
      restDirectGroups,
      restMode,
      routingState.settings,
      safeProxyTarget,
    ],
  )

  const globalTargetLabel = resolveGlobalTarget(
    effectiveSettingsView,
    effectiveMainGroup,
  )

  const safeCustomRuleTarget =
    customRuleTarget === ''
      ? ''
      : targetOptions.includes(customRuleTarget)
        ? customRuleTarget
        : ''

  const effectiveBundle = useMemo(
    () =>
      buildEffectiveRuleLines(
        routingState,
        availableRuleSets,
        scanResult?.games,
        topology
          ? {
              mainGroup: topology.mainGroup,
              profileMatchTarget: topology.profileMatchTarget,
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
        {
          settings: effectiveSettingsView,
          fallbackProxyGroup: effectiveMainGroup,
        },
      ),
    [
      effectiveMainGroup,
      effectiveSettingsView,
      routingState.appendBlocks,
      routingState.prependBlocks,
      t,
    ],
  )

  const bypassableGroups = useMemo(() => {
    const groups = [...(topology?.ruleGroups ?? [])]
    if (!hasDedicatedGamesGroup && !groups.includes(GAMES_SYNTHETIC_GROUP)) {
      groups.push(GAMES_SYNTHETIC_GROUP)
    }
    return groups
  }, [hasDedicatedGamesGroup, topology?.ruleGroups])

  const menuGroupOptions = useMemo(() => {
    const merged = [...bypassableGroups]
    for (const grp of restDirectGroups) {
      if (!merged.includes(grp)) merged.push(grp)
    }
    return merged
  }, [bypassableGroups, restDirectGroups])

  const bypassableGroupSet = useMemo(
    () => new Set(bypassableGroups),
    [bypassableGroups],
  )

  const liveDirectGroupSet = useMemo(
    () => new Set(topology?.liveDirectGroups ?? []),
    [topology?.liveDirectGroups],
  )

  const conflictingDirectGroups = useMemo(() => {
    if (isIgnored || liveDirectGroupSet.size === 0) return []
    const found: string[] = []
    for (const blk of [
      ...routingState.prependBlocks,
      ...routingState.appendBlocks,
    ]) {
      if (blk.paused) continue
      const eff = resolveBlockEffectiveTarget(
        blk,
        effectiveSettingsView,
        effectiveMainGroup,
      )
      if (
        eff.toUpperCase() !== 'DIRECT' &&
        liveDirectGroupSet.has(eff) &&
        !found.includes(eff)
      ) {
        found.push(eff)
      }
    }
    return found
  }, [
    effectiveMainGroup,
    effectiveSettingsView,
    isIgnored,
    liveDirectGroupSet,
    routingState.appendBlocks,
    routingState.prependBlocks,
  ])

  const routeSections = useMemo(
    () =>
      groupBlocksByEffectiveRoute(
        routingState.prependBlocks,
        effectiveSettingsView,
        effectiveMainGroup,
      ),
    [effectiveMainGroup, effectiveSettingsView, routingState.prependBlocks],
  )

  const showGroupedSections = routeSections.length > 1

  const validBlockIdSet = useMemo(
    () => new Set(routingState.prependBlocks.map((b) => b.id)),
    [routingState.prependBlocks],
  )
  const activeSelectedIds = useMemo(
    () => selectedBlockIds.filter((id) => validBlockIdSet.has(id)),
    [selectedBlockIds, validBlockIdSet],
  )
  const activeSelectedSet = useMemo(
    () => new Set(activeSelectedIds),
    [activeSelectedIds],
  )
  const allSelectedPaused = useMemo(() => {
    if (activeSelectedIds.length === 0) return false
    return routingState.prependBlocks
      .filter((b) => activeSelectedSet.has(b.id))
      .every((b) => b.paused)
  }, [activeSelectedIds.length, activeSelectedSet, routingState.prependBlocks])

  const formatRestGroupLabel = useCallback(
    (grp: string) =>
      grp === GAMES_SYNTHETIC_GROUP
        ? t('rules.page.appRouting.restMenu.allPcGames')
        : grp,
    [t],
  )

  const handleSetListAction = (nextAction: ListAction) => {
    updateAndPersist((prev) => {
      const prevGroups = prev.settings.restDirectGroups ?? []
      let nextRestMode = normalizeRestMode(
        prev.settings.restMode,
        nextAction,
        prevGroups,
      )
      let nextRestGroups = prevGroups
      if (nextAction === 'direct' && nextRestMode === 'all_direct') {
        nextRestMode = 'profile'
        nextRestGroups = []
      }
      return {
        ...prev,
        settings: {
          ...prev.settings,
          listAction: nextAction,
          restMode: nextRestMode,
          restDirectGroups: nextRestGroups,
          defaultTarget:
            nextAction === 'proxy'
              ? safeProxyTarget
              : prev.settings.defaultTarget,
        },
      }
    })
  }

  const handleSetRestMode = (nextMode: 'profile' | 'all_direct') => {
    setRestMenuAnchor(null)
    updateAndPersist((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        restMode: nextMode,
        restDirectGroups: [],
      },
    }))
  }

  const handleToggleRestDirectGroup = (groupName: string) => {
    updateAndPersist((prev) => {
      const current = prev.settings.restDirectGroups ?? []
      const exists = current.includes(groupName)
      const nextGroups = exists
        ? current.filter((g) => g !== groupName)
        : [...current, groupName]
      return {
        ...prev,
        settings: {
          ...prev.settings,
          restMode: nextGroups.length > 0 ? 'groups_direct' : 'profile',
          restDirectGroups: nextGroups,
        },
      }
    })
  }

  const handleAddCard = async (card: UnifiedCatalogCard) => {
    if (card.added) {
      showNotice.info(
        t('rules.page.appRouting.notices.alreadyAdded', { name: card.name }),
      )
      return
    }
    const target = resolveNewCardTarget({
      cardCategory: card.category,
      settings: effectiveSettingsView,
      gamesGroup: effectiveGamesGroup,
      hasDedicatedGamesGroup,
      fallbackProxyGroup: effectiveMainGroup,
    })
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
        target: target || globalTargetLabel,
      }),
    )
  }

  const handleApplyStarterPreset = () => {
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
            buildOfflineAppBlock(item, '', prev.settings, availableRuleSets),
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
          target: globalTargetLabel,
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

  const handleToggleBlockPaused = (blockId: string) => {
    updateAndPersist((prev) => ({
      ...prev,
      prependBlocks: prev.prependBlocks.map((b) =>
        b.id === blockId ? { ...b, paused: !b.paused } : b,
      ),
    }))
  }

  const handleBulkMoveBlocks = (
    blockIds: readonly string[],
    nextTarget: string,
  ) => {
    if (blockIds.length === 0) return
    const idSet = new Set(blockIds)
    updateAndPersist((prev) => ({
      ...prev,
      prependBlocks: prev.prependBlocks.map((b) =>
        idSet.has(b.id)
          ? {
              ...b,
              target: nextTarget,
              rules: b.rules.map((r) => ({ ...r, target: nextTarget })),
            }
          : b,
      ),
    }))
    setMoveMenuState(null)
    showNotice.success(
      t('rules.page.appRouting.bulk.movedNotice', {
        count: blockIds.length,
        target: nextTarget || globalTargetLabel,
      }),
    )
  }

  const handleBulkSetPaused = (
    blockIds: readonly string[],
    paused: boolean,
  ) => {
    if (blockIds.length === 0) return
    const idSet = new Set(blockIds)
    updateAndPersist((prev) => ({
      ...prev,
      prependBlocks: prev.prependBlocks.map((b) =>
        idSet.has(b.id) ? { ...b, paused } : b,
      ),
    }))
  }

  const handleBulkDeleteBlocks = (blockIds: readonly string[]) => {
    if (blockIds.length === 0) return
    const idSet = new Set(blockIds)
    const remainingCount = routingState.prependBlocks.filter(
      (b) => !idSet.has(b.id),
    ).length
    updateAndPersist((prev) => ({
      ...prev,
      prependBlocks: prev.prependBlocks.filter((b) => !idSet.has(b.id)),
    }))
    setSelectedBlockIds((prev) => prev.filter((id) => !idSet.has(id)))
    if (remainingCount === 0) {
      setSelectMode(false)
    }
    showNotice.success(
      t('rules.page.appRouting.bulk.deletedNotice', { count: blockIds.length }),
    )
  }

  const handleToggleSelectBlock = (blockId: string) => {
    setSelectedBlockIds((prev) =>
      prev.includes(blockId)
        ? prev.filter((id) => id !== blockId)
        : [...prev, blockId],
    )
  }

  const handleDeleteBlock = (blockId: string) => {
    const remainingCount = routingState.prependBlocks.filter(
      (b) => b.id !== blockId,
    ).length
    updateAndPersist((prev) => ({
      ...prev,
      prependBlocks: prev.prependBlocks.filter((b) => b.id !== blockId),
    }))
    setSelectedBlockIds((prev) => prev.filter((id) => id !== blockId))
    if (remainingCount === 0) {
      setSelectMode(false)
    }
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
      if (isIgnored) {
        showNotice.success(
          t('rules.page.appRouting.notices.appliedIgnoredSuccess', {
            profile: cleanProfileDisplayName(outcome.profileName),
          }),
        )
      } else {
        showNotice.success(
          t('rules.page.appRouting.notices.appliedSuccess', {
            count: outcome.appliedCount,
            profile: cleanProfileDisplayName(outcome.profileName),
          }),
        )
      }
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
      setSelectMode(false)
      setSelectedBlockIds([])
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

  const renderBlockCard = (block: AppRoutingBlock) => {
    const expanded = Boolean(expandedBlockIds[block.id])
    const effectiveTarget = resolveBlockEffectiveTarget(
      block,
      effectiveSettingsView,
      effectiveMainGroup,
    )
    const isInherited = !block.target.trim()
    const media = resolveBlockMedia(
      block.sourceId,
      block.name,
      block.rules.map((r) => r.value),
    )
    const isSelected = activeSelectedSet.has(block.id)

    return (
      <Box
        key={block.id}
        sx={(theme) => ({
          bgcolor: isSelected
            ? alpha(theme.palette.primary.main, 0.14)
            : 'var(--card-background-color, background.paper)',
          borderRadius: '10px',
          overflow: 'hidden',
          flexShrink: 0,
          opacity: block.paused ? 0.54 : 1,
        })}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 0.75,
            px: 1.15,
            py: 0.85,
          }}
        >
          <Box
            sx={{
              minWidth: 0,
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
            }}
          >
            {selectMode && (
              <Checkbox
                size="small"
                checked={isSelected}
                onChange={() => handleToggleSelectBlock(block.id)}
                sx={{ p: 0.25, flexShrink: 0 }}
              />
            )}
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
                gap: 0.85,
              }}
            >
              {expanded ? (
                <ExpandLessRounded
                  fontSize="small"
                  sx={{ color: 'text.secondary', flexShrink: 0 }}
                />
              ) : (
                <ExpandMoreRounded
                  fontSize="small"
                  sx={{ color: 'text.secondary', flexShrink: 0 }}
                />
              )}
              <AppAvatar
                name={block.name}
                category={block.category}
                localDataUrl={lookupLocalIconForBlock(block)}
                media={media}
                isFolder={block.sourceId.startsWith('folder_')}
                size={30}
              />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.65,
                    minWidth: 0,
                  }}
                >
                  <Typography
                    variant="subtitle2"
                    noWrap
                    sx={{ lineHeight: 1.3 }}
                  >
                    {block.name}
                  </Typography>
                  {block.paused && (
                    <Box
                      component="span"
                      sx={(theme) => ({
                        px: 0.65,
                        py: 0.1,
                        borderRadius: '6px',
                        fontSize: '0.68rem',
                        fontWeight: 600,
                        lineHeight: 1.35,
                        bgcolor: alpha(theme.palette.text.primary, 0.1),
                        color: 'text.secondary',
                        flexShrink: 0,
                      })}
                    >
                      {t('rules.page.appRouting.pausedBadge')}
                    </Box>
                  )}
                </Box>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: 'block', lineHeight: 1.25 }}
                >
                  {t('rules.page.appRouting.rulesCount', {
                    count: block.rules.length,
                  })}
                </Typography>
              </Box>
            </Box>
          </Box>

          <Stack
            direction="row"
            spacing={0.35}
            sx={{ alignItems: 'center', flexShrink: 0 }}
          >
            <Select
              size="small"
              displayEmpty
              value={isInherited ? '' : block.target}
              onChange={(e) =>
                handleChangeBlockTarget(block.id, e.target.value)
              }
              renderValue={(val) => (val ? val : `↳ ${globalTargetLabel}`)}
              sx={(theme) => ({
                minWidth: 118,
                maxWidth: 156,
                height: 30,
                borderRadius: '8px',
                fontSize: '0.78rem',
                fontWeight: isInherited ? 500 : 600,
                color: isInherited ? 'text.secondary' : 'text.primary',
                bgcolor: 'var(--input-background-color, action.hover)',
                '& .MuiSelect-select': {
                  py: 0.35,
                  pl: 1,
                  pr: '26px !important',
                },
                '& .MuiOutlinedInput-notchedOutline': {
                  border: 'none',
                },
                '&:hover': {
                  boxShadow: `inset 0 0 0 1px ${alpha(theme.palette.text.primary, 0.14)}`,
                },
              })}
            >
              <MenuItem value="">
                {t('rules.page.appRouting.inheritOption', {
                  target: globalTargetLabel,
                })}
              </MenuItem>
              <Divider sx={{ my: 0.5 }} />
              {targetOptions.map((opt) => (
                <MenuItem key={opt} value={opt}>
                  {opt}
                </MenuItem>
              ))}
            </Select>
            <Tooltip
              title={
                block.paused
                  ? t('rules.page.appRouting.resumeBlockTooltip')
                  : t('rules.page.appRouting.pauseBlockTooltip')
              }
            >
              <IconButton
                size="small"
                color={block.paused ? 'primary' : 'default'}
                onClick={() => handleToggleBlockPaused(block.id)}
                sx={{
                  color: block.paused ? 'primary.main' : 'text.secondary',
                  '&:hover': { color: 'primary.main' },
                }}
              >
                {block.paused ? (
                  <PlayArrowRounded fontSize="small" />
                ) : (
                  <PauseRounded fontSize="small" />
                )}
              </IconButton>
            </Tooltip>
            <IconButton
              size="small"
              onClick={() => handleDeleteBlock(block.id)}
              sx={{
                color: 'text.secondary',
                '&:hover': { color: 'error.main' },
              }}
            >
              <DeleteOutlineRounded fontSize="small" />
            </IconButton>
          </Stack>
        </Box>

        <Collapse in={expanded}>
          <Box
            sx={{
              mx: 1.15,
              mb: 1,
              p: 1,
              borderRadius: '8px',
              bgcolor: 'var(--inset-background-color, action.hover)',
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
                    {formatRuleLine(rule, effectiveTarget)}
                  </Typography>
                </Box>
                <IconButton
                  size="small"
                  onClick={() => handleDeleteRule(block.id, rule.id)}
                >
                  <DeleteOutlineRounded fontSize="inherit" />
                </IconButton>
              </Box>
            ))}
          </Box>
        </Collapse>
      </Box>
    )
  }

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

        {/* Unified natural-sentence routing controls */}
        <Box
          sx={{
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 1.15,
            px: 2,
            py: 1.4,
            borderRadius: '14px',
            bgcolor: 'var(--inset-background-color, action.hover)',
          }}
        >
          {/* Row 1: Natural sentence */}
          <Box
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              rowGap: 0.85,
              columnGap: 0.75,
            }}
          >
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ fontWeight: 500, whiteSpace: 'nowrap' }}
            >
              {t('rules.page.appRouting.sentenceListed')}
            </Typography>

            <Select
              size="small"
              value={listAction}
              onChange={(e) =>
                handleSetListAction(e.target.value as ListAction)
              }
              renderValue={(val) => {
                const act = val as ListAction
                const dotColor =
                  act === 'ignore'
                    ? 'text.disabled'
                    : act === 'direct'
                      ? 'success.main'
                      : 'primary.main'
                return (
                  <Box
                    sx={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 0.75,
                    }}
                  >
                    <Box
                      component="span"
                      sx={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        bgcolor: dotColor,
                        flexShrink: 0,
                      }}
                    />
                    <Box
                      component="span"
                      sx={{
                        color:
                          act === 'ignore' ? 'text.secondary' : 'text.primary',
                      }}
                    >
                      {t(`rules.page.appRouting.actionClosed.${act}`)}
                    </Box>
                  </Box>
                )
              }}
              sx={(theme) => ({
                height: 34,
                borderRadius: '10px',
                bgcolor:
                  theme.palette.mode === 'light'
                    ? 'var(--card-background-color, #ffffff)'
                    : 'var(--input-background-color, background.paper)',
                boxShadow:
                  theme.palette.mode === 'light'
                    ? '0 1px 2px rgba(15, 23, 42, 0.06)'
                    : 'none',
                fontSize: '0.84rem',
                fontWeight: 600,
                '& .MuiSelect-select': {
                  py: 0.45,
                  pl: 1.25,
                  pr: '30px !important',
                  display: 'flex',
                  alignItems: 'center',
                  lineHeight: 1.3,
                },
                '& .MuiOutlinedInput-notchedOutline': {
                  border: 'none',
                },
                '&:hover': {
                  boxShadow: `inset 0 0 0 1px ${alpha(theme.palette.text.primary, 0.14)}`,
                },
                '&.Mui-focused': {
                  boxShadow: `0 0 0 2px ${alpha(theme.palette.primary.main, 0.35)}`,
                },
              })}
            >
              <MenuItem value="ignore">
                {t('rules.page.appRouting.actionOption.ignore')}
              </MenuItem>
              <MenuItem value="direct">
                {t('rules.page.appRouting.actionOption.direct')}
              </MenuItem>
              <MenuItem value="proxy">
                {t('rules.page.appRouting.actionOption.proxy')}
              </MenuItem>
            </Select>

            {listAction === 'proxy' && (
              <Select
                size="small"
                value={safeProxyTarget}
                onChange={(e) => {
                  const target = e.target.value
                  updateAndPersist((prev) => ({
                    ...prev,
                    settings: { ...prev.settings, defaultTarget: target },
                  }))
                }}
                sx={(theme) => ({
                  height: 34,
                  minWidth: 128,
                  borderRadius: '10px',
                  bgcolor:
                    theme.palette.mode === 'light'
                      ? 'var(--card-background-color, #ffffff)'
                      : 'var(--input-background-color, background.paper)',
                  boxShadow:
                    theme.palette.mode === 'light'
                      ? '0 1px 2px rgba(15, 23, 42, 0.06)'
                      : 'none',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  '& .MuiSelect-select': {
                    py: 0.45,
                    pl: 1.25,
                    pr: '30px !important',
                    display: 'flex',
                    alignItems: 'center',
                    lineHeight: 1.3,
                  },
                  '& .MuiOutlinedInput-notchedOutline': {
                    border: 'none',
                  },
                  '&:hover': {
                    boxShadow: `inset 0 0 0 1px ${alpha(theme.palette.text.primary, 0.14)}`,
                  },
                  '&.Mui-focused': {
                    boxShadow: `0 0 0 2px ${alpha(theme.palette.primary.main, 0.35)}`,
                  },
                })}
              >
                {proxyTargetOptions.map((opt) => (
                  <MenuItem key={opt} value={opt}>
                    {opt}
                  </MenuItem>
                ))}
              </Select>
            )}

            {!isIgnored && (
              <Box
                sx={{
                  display: 'inline-flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  rowGap: 0.75,
                  columnGap: 0.75,
                }}
              >
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ fontWeight: 500, whiteSpace: 'nowrap' }}
                >
                  {restMode === 'profile'
                    ? t('rules.page.appRouting.restPrefixProfile')
                    : restMode === 'all_direct'
                      ? t('rules.page.appRouting.restPrefixAllDirect')
                      : t('rules.page.appRouting.restPrefixGroupsDirect')}
                </Typography>

                <Box
                  role="button"
                  tabIndex={0}
                  aria-haspopup="menu"
                  aria-expanded={Boolean(restMenuAnchor)}
                  onClick={(e) => setRestMenuAnchor(e.currentTarget)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setRestMenuAnchor(e.currentTarget)
                    }
                  }}
                  sx={(theme) => ({
                    minHeight: 34,
                    pl: restMode === 'groups_direct' ? 0.75 : 1.25,
                    pr: 0.85,
                    py: 0.4,
                    borderRadius: '10px',
                    bgcolor:
                      theme.palette.mode === 'light'
                        ? 'var(--card-background-color, #ffffff)'
                        : 'var(--input-background-color, background.paper)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 0.5,
                    cursor: 'pointer',
                    userSelect: 'none',
                    outline: 'none',
                    fontSize: '0.84rem',
                    fontWeight: restMode === 'profile' ? 500 : 600,
                    color:
                      restMode === 'profile'
                        ? 'text.secondary'
                        : 'text.primary',
                    boxShadow: restMenuAnchor
                      ? `0 0 0 2px ${alpha(theme.palette.primary.main, 0.35)}`
                      : theme.palette.mode === 'light'
                        ? '0 1px 2px rgba(15, 23, 42, 0.06)'
                        : 'none',
                    '&:hover': {
                      boxShadow: restMenuAnchor
                        ? `0 0 0 2px ${alpha(theme.palette.primary.main, 0.35)}`
                        : `inset 0 0 0 1px ${alpha(theme.palette.text.primary, 0.14)}`,
                    },
                    '&:focus-visible': {
                      boxShadow: `0 0 0 2px ${alpha(theme.palette.primary.main, 0.35)}`,
                    },
                  })}
                >
                  {restMode === 'profile' ? (
                    <span>{t('rules.page.appRouting.restClosedProfile')}</span>
                  ) : restMode === 'all_direct' ? (
                    <span>
                      {t('rules.page.appRouting.restClosedAllDirect')}
                    </span>
                  ) : (
                    restDirectGroups.map((grp) => (
                      <Box
                        key={grp}
                        component="span"
                        sx={(theme) => ({
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 0.35,
                          height: 24,
                          pl: 0.85,
                          pr: 0.45,
                          borderRadius: '7px',
                          bgcolor: alpha(theme.palette.primary.main, 0.16),
                          color: 'text.primary',
                          fontSize: '0.8rem',
                          fontWeight: 600,
                          lineHeight: 1,
                        })}
                      >
                        <span>{formatRestGroupLabel(grp)}</span>
                        <Box
                          component="span"
                          role="button"
                          tabIndex={-1}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation()
                            handleToggleRestDirectGroup(grp)
                          }}
                          sx={(theme) => ({
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: 16,
                            height: 16,
                            borderRadius: '50%',
                            color: 'text.secondary',
                            '&:hover': {
                              bgcolor: alpha(theme.palette.text.primary, 0.14),
                              color: 'text.primary',
                            },
                          })}
                        >
                          <CloseRounded sx={{ fontSize: 12 }} />
                        </Box>
                      </Box>
                    ))
                  )}
                  <KeyboardArrowDownRounded
                    sx={{
                      fontSize: 18,
                      color: 'text.secondary',
                      ml: 0.15,
                      flexShrink: 0,
                    }}
                  />
                </Box>

                {restMode !== 'profile' && (
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ fontWeight: 500, whiteSpace: 'nowrap' }}
                  >
                    {restMode === 'all_direct'
                      ? t('rules.page.appRouting.restSuffixSingular')
                      : t('rules.page.appRouting.restSuffixPlural')}
                  </Typography>
                )}
              </Box>
            )}
          </Box>

          {/* Subtle warning ONLY when an active block targets a selector currently pointing to DIRECT */}
          {conflictingDirectGroups.length > 0 && (
            <Box
              sx={(theme) => ({
                display: 'flex',
                alignItems: 'center',
                gap: 0.85,
                px: 1.25,
                py: 0.65,
                borderRadius: '10px',
                bgcolor: alpha(theme.palette.warning.main, 0.12),
                color: 'warning.main',
              })}
            >
              <WarningAmberRounded sx={{ fontSize: 17, flexShrink: 0 }} />
              <Typography
                variant="caption"
                sx={{ color: 'text.primary', lineHeight: 1.35 }}
              >
                {t('rules.page.appRouting.liveDirectConflict', {
                  groups: conflictingDirectGroups
                    .map((g) => `«${g}»`)
                    .join(', '),
                })}
              </Typography>
            </Box>
          )}

          {/* Row 2: +Launcher, +Anti-cheat, Advanced toggle */}
          <Box
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 2,
            }}
          >
            <Tooltip title={t('rules.page.appRouting.addLauncherHint')}>
              <FormControlLabel
                disabled={isIgnored}
                sx={{ m: 0, gap: 1, opacity: isIgnored ? 0.5 : 1 }}
                control={
                  <Switch
                    size="small"
                    disabled={isIgnored}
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
                disabled={isIgnored}
                sx={{ m: 0, gap: 1, opacity: isIgnored ? 0.5 : 1 }}
                control={
                  <Switch
                    size="small"
                    disabled={isIgnored}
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

            <Button
              size="small"
              variant={showAdvancedSettings ? 'contained' : 'text'}
              color={showAdvancedSettings ? 'primary' : 'inherit'}
              startIcon={<TuneRounded />}
              onClick={() => setShowAdvancedSettings((v) => !v)}
              sx={(theme) => ({
                ml: 'auto',
                height: 30,
                px: 1.25,
                borderRadius: '9px',
                ...(showAdvancedSettings
                  ? {}
                  : {
                      bgcolor: alpha(theme.palette.text.primary, 0.06),
                      '&:hover': {
                        bgcolor: alpha(theme.palette.text.primary, 0.11),
                      },
                    }),
              })}
            >
              {t('rules.page.appRouting.advancedSettings')}
            </Button>
          </Box>

          <Collapse in={showAdvancedSettings}>
            <Divider
              sx={{
                my: 0.5,
                borderColor: 'var(--card-divider-color, var(--divider-color))',
              }}
            />
            <Box
              sx={{
                display: 'flex',
                flexDirection: 'column',
                gap: 1.1,
                pt: 0.65,
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 1.75,
                }}
              >
                <FormControlLabel
                  sx={{ m: 0, gap: 1 }}
                  control={
                    <Switch
                      size="small"
                      checked={routingState.settings.matchMode === 'path'}
                      onChange={(e) => {
                        const matchMode = e.target.checked ? 'path' : 'process'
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

                {restMode === 'all_direct' && !isIgnored && (
                  <FormControlLabel
                    sx={{ m: 0, gap: 1 }}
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
                  sx={{ m: 0, gap: 1 }}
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
                      {t('rules.page.appRouting.advanced.steamDownloadsDirect')}
                    </Typography>
                  }
                />

                {gamesBypassActive && (
                  <FormControlLabel
                    sx={{ m: 0, gap: 1 }}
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
                )}

                <FormControlLabel
                  sx={{ m: 0, gap: 1 }}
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
                      sx={{ minWidth: 155, height: 32 }}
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

                  {restMode === 'all_direct' &&
                    !isIgnored &&
                    topology.ruleGroups.length > 0 && (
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
                        {topology.ruleGroups.map((svc) => {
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
                                  const base = prev.settings.keepServicesCustom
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

              {(gamesBypassActive ||
                (routingState.settings.customGameFolders?.length ?? 0) > 0) && (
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
              )}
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
                px: 1.5,
                py: 1.25,
                borderBottom:
                  '1px solid var(--card-divider-color, var(--divider-color))',
              }}
            >
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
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

              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1 }}>
                {CATEGORY_IDS.map((catId) => (
                  <Chip
                    key={catId}
                    label={t(`rules.page.appRouting.categories.${catId}`)}
                    size="small"
                    clickable
                    color={activeCategory === catId ? 'primary' : 'default'}
                    variant={activeCategory === catId ? 'filled' : 'outlined'}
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
                p: 1.25,
                display: 'flex',
                flexDirection: 'column',
                gap: 0.85,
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
                        px: 1.25,
                        py: 1,
                        borderRadius: '10px',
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
                px: 1.5,
                py: 1.25,
                borderBottom:
                  '1px solid var(--card-divider-color, var(--divider-color))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 0.75,
              }}
            >
              <Typography variant="subtitle2">
                {t('rules.page.appRouting.configuredApps', {
                  count: routingState.prependBlocks.length,
                })}
              </Typography>
              <Stack
                direction="row"
                spacing={0.65}
                sx={{ alignItems: 'center' }}
              >
                {routingState.prependBlocks.length > 0 && !showYamlPreview && (
                  <Button
                    size="small"
                    variant={selectMode ? 'contained' : 'outlined'}
                    color={selectMode ? 'primary' : 'inherit'}
                    startIcon={<CheckBoxOutlined />}
                    onClick={() => {
                      setSelectMode((prev) => {
                        if (prev) setSelectedBlockIds([])
                        return !prev
                      })
                    }}
                  >
                    {selectMode
                      ? t('rules.page.appRouting.bulk.doneBtn')
                      : t('rules.page.appRouting.bulk.selectBtn')}
                  </Button>
                )}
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

            <Collapse
              in={
                selectMode &&
                !showYamlPreview &&
                routingState.prependBlocks.length > 0
              }
              sx={{ flexShrink: 0 }}
            >
              <Box
                sx={(theme) => ({
                  px: 1.5,
                  py: 0.75,
                  borderBottom:
                    '1px solid var(--card-divider-color, var(--divider-color))',
                  bgcolor: alpha(theme.palette.primary.main, 0.1),
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 0.75,
                })}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <Checkbox
                    size="small"
                    checked={
                      routingState.prependBlocks.length > 0 &&
                      activeSelectedIds.length ===
                        routingState.prependBlocks.length
                    }
                    indeterminate={
                      activeSelectedIds.length > 0 &&
                      activeSelectedIds.length <
                        routingState.prependBlocks.length
                    }
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedBlockIds(
                          routingState.prependBlocks.map((b) => b.id),
                        )
                      } else {
                        setSelectedBlockIds([])
                      }
                    }}
                    sx={{ p: 0.25 }}
                  />
                  <Typography variant="caption" sx={{ fontWeight: 600 }}>
                    {t('rules.page.appRouting.bulk.selectedCount', {
                      count: activeSelectedIds.length,
                    })}
                  </Typography>
                </Box>

                <Stack
                  direction="row"
                  spacing={0.5}
                  sx={{ alignItems: 'center' }}
                >
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={activeSelectedIds.length === 0}
                    startIcon={<SwapHorizRounded />}
                    onClick={(e) =>
                      setMoveMenuState({
                        anchor: e.currentTarget,
                        blockIds: activeSelectedIds,
                      })
                    }
                  >
                    {t('rules.page.appRouting.bulk.moveTo')}
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={activeSelectedIds.length === 0}
                    startIcon={
                      allSelectedPaused ? (
                        <PlayArrowRounded />
                      ) : (
                        <PauseRounded />
                      )
                    }
                    onClick={() =>
                      handleBulkSetPaused(activeSelectedIds, !allSelectedPaused)
                    }
                  >
                    {allSelectedPaused
                      ? t('rules.page.appRouting.bulk.resume')
                      : t('rules.page.appRouting.bulk.pause')}
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    color="error"
                    disabled={activeSelectedIds.length === 0}
                    startIcon={<DeleteOutlineRounded />}
                    onClick={() => handleBulkDeleteBlocks(activeSelectedIds)}
                  >
                    {t('rules.page.appRouting.bulk.delete')}
                  </Button>
                </Stack>
              </Box>
            </Collapse>

            <Collapse in={showCustomForm} sx={{ flexShrink: 0 }}>
              <Box
                sx={{
                  p: 1.25,
                  borderBottom:
                    '1px solid var(--card-divider-color, var(--divider-color))',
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
                    displayEmpty
                    value={safeCustomRuleTarget}
                    onChange={(e) => setCustomRuleTarget(e.target.value)}
                    renderValue={(val) =>
                      val ? val : `↳ ${globalTargetLabel}`
                    }
                    sx={{ minWidth: 150 }}
                  >
                    <MenuItem value="">
                      {t('rules.page.appRouting.inheritOption', {
                        target: globalTargetLabel,
                      })}
                    </MenuItem>
                    <Divider sx={{ my: 0.5 }} />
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
                  borderBottom:
                    '1px solid var(--card-divider-color, var(--divider-color))',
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
                p: 1.25,
                display: 'flex',
                flexDirection: 'column',
                gap: 0.85,
              }}
            >
              {showYamlPreview ? (
                <Box
                  component="pre"
                  sx={{
                    m: 0,
                    p: 1.25,
                    borderRadius: '10px',
                    bgcolor: 'var(--card-background-color, background.paper)',
                    fontFamily: 'monospace',
                    fontSize: '12px',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-all',
                  }}
                >
                  {previewYaml}
                </Box>
              ) : (
                <>
                  {isIgnored && (
                    <Box
                      sx={(theme) => ({
                        px: 1.35,
                        py: 0.9,
                        borderRadius: '10px',
                        bgcolor: alpha(theme.palette.text.primary, 0.06),
                        flexShrink: 0,
                      })}
                    >
                      <Typography variant="caption" color="text.secondary">
                        {t('rules.page.appRouting.ignoredBanner')}
                      </Typography>
                    </Box>
                  )}

                  {routingState.prependBlocks.length === 0 ? (
                    <Box sx={{ p: 3, textAlign: 'center' }}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mb: 1.25 }}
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
                    <Box
                      sx={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: showGroupedSections ? 1.15 : 0.85,
                        opacity: isIgnored ? 0.48 : 1,
                      }}
                    >
                      {showGroupedSections
                        ? routeSections.map((section) => {
                            const sectionCollapsed = Boolean(
                              collapsedSections[section.key],
                            )
                            const sectionBlockIds = section.blocks.map(
                              (b) => b.id,
                            )
                            const canToggleBypass =
                              !isIgnored &&
                              restMode !== 'all_direct' &&
                              bypassableGroupSet.has(section.effectiveTarget)
                            const isSectionBypassed =
                              restMode === 'groups_direct' &&
                              restDirectGroups.includes(section.effectiveTarget)

                            return (
                              <Box
                                key={section.key}
                                sx={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 0.75,
                                }}
                              >
                                <Box
                                  sx={(theme) => ({
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 0.75,
                                    px: 1,
                                    py: 0.55,
                                    borderRadius: '9px',
                                    bgcolor: alpha(
                                      theme.palette.text.primary,
                                      0.045,
                                    ),
                                  })}
                                >
                                  <Box
                                    onClick={() =>
                                      setCollapsedSections((prev) => ({
                                        ...prev,
                                        [section.key]: !prev[section.key],
                                      }))
                                    }
                                    sx={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 0.5,
                                      minWidth: 0,
                                      flex: 1,
                                      cursor: 'pointer',
                                      userSelect: 'none',
                                    }}
                                  >
                                    {sectionCollapsed ? (
                                      <ChevronRightRounded
                                        sx={{
                                          fontSize: 18,
                                          color: 'text.secondary',
                                        }}
                                      />
                                    ) : (
                                      <ExpandMoreRounded
                                        sx={{
                                          fontSize: 18,
                                          color: 'text.secondary',
                                        }}
                                      />
                                    )}
                                    <Typography
                                      variant="caption"
                                      noWrap
                                      sx={{
                                        fontWeight: 700,
                                        color: 'text.primary',
                                        fontSize: '0.78rem',
                                      }}
                                    >
                                      {section.effectiveTarget}
                                    </Typography>
                                    <Box
                                      component="span"
                                      sx={(theme) => ({
                                        px: 0.65,
                                        py: 0.05,
                                        borderRadius: '999px',
                                        fontSize: '0.7rem',
                                        fontWeight: 600,
                                        bgcolor: alpha(
                                          theme.palette.text.primary,
                                          0.08,
                                        ),
                                        color: 'text.secondary',
                                      })}
                                    >
                                      {section.blocks.length}
                                    </Box>
                                    {section.allPaused && (
                                      <Typography
                                        variant="caption"
                                        color="text.secondary"
                                        sx={{ fontSize: '0.7rem', ml: 0.25 }}
                                      >
                                        ·{' '}
                                        {t('rules.page.appRouting.pausedBadge')}
                                      </Typography>
                                    )}
                                  </Box>

                                  <Stack
                                    direction="row"
                                    spacing={0.4}
                                    sx={{ alignItems: 'center', flexShrink: 0 }}
                                  >
                                    {canToggleBypass && (
                                      <Tooltip
                                        title={t(
                                          'rules.page.appRouting.bulk.sectionBypassRestTooltip',
                                        )}
                                      >
                                        <Chip
                                          size="small"
                                          clickable
                                          label={t(
                                            'rules.page.appRouting.bulk.sectionBypassRest',
                                          )}
                                          color={
                                            isSectionBypassed
                                              ? 'primary'
                                              : 'default'
                                          }
                                          variant={
                                            isSectionBypassed
                                              ? 'filled'
                                              : 'outlined'
                                          }
                                          onClick={() =>
                                            handleToggleRestDirectGroup(
                                              section.effectiveTarget,
                                            )
                                          }
                                          sx={{
                                            height: 22,
                                            fontSize: '0.7rem',
                                            fontWeight: 600,
                                          }}
                                        />
                                      </Tooltip>
                                    )}
                                    <Tooltip
                                      title={t(
                                        'rules.page.appRouting.bulk.sectionMoveTooltip',
                                      )}
                                    >
                                      <IconButton
                                        size="small"
                                        onClick={(e) =>
                                          setMoveMenuState({
                                            anchor: e.currentTarget,
                                            blockIds: sectionBlockIds,
                                          })
                                        }
                                        sx={{
                                          p: 0.35,
                                          color: 'text.secondary',
                                          '&:hover': { color: 'text.primary' },
                                        }}
                                      >
                                        <SwapHorizRounded
                                          sx={{ fontSize: 17 }}
                                        />
                                      </IconButton>
                                    </Tooltip>
                                    <Tooltip
                                      title={
                                        section.allPaused
                                          ? t(
                                              'rules.page.appRouting.bulk.sectionResumeTooltip',
                                            )
                                          : t(
                                              'rules.page.appRouting.bulk.sectionPauseTooltip',
                                            )
                                      }
                                    >
                                      <IconButton
                                        size="small"
                                        color={
                                          section.allPaused
                                            ? 'primary'
                                            : 'default'
                                        }
                                        onClick={() =>
                                          handleBulkSetPaused(
                                            sectionBlockIds,
                                            !section.allPaused,
                                          )
                                        }
                                        sx={{
                                          p: 0.35,
                                          color: section.allPaused
                                            ? 'primary.main'
                                            : 'text.secondary',
                                          '&:hover': { color: 'primary.main' },
                                        }}
                                      >
                                        {section.allPaused ? (
                                          <PlayArrowRounded
                                            sx={{ fontSize: 17 }}
                                          />
                                        ) : (
                                          <PauseRounded sx={{ fontSize: 17 }} />
                                        )}
                                      </IconButton>
                                    </Tooltip>
                                  </Stack>
                                </Box>

                                <Collapse in={!sectionCollapsed}>
                                  <Box
                                    sx={{
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: 0.75,
                                    }}
                                  >
                                    {section.blocks.map(renderBlockCard)}
                                  </Box>
                                </Collapse>
                              </Box>
                            )
                          })
                        : routingState.prependBlocks.map(renderBlockCard)}
                    </Box>
                  )}
                </>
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
            {isIgnored
              ? t('rules.page.appRouting.footerSummaryIgnored', {
                  total: activeLivePreview?.totalRuleCount ?? 0,
                })
              : activeLivePreview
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

      {/* Multi-select rest-mode menu */}
      <Menu
        anchorEl={restMenuAnchor}
        open={Boolean(restMenuAnchor)}
        onClose={() => setRestMenuAnchor(null)}
        slotProps={{
          paper: {
            sx: { minWidth: 295, maxWidth: 380 },
          },
        }}
      >
        <MenuItem
          selected={restMode === 'profile'}
          onClick={() => handleSetRestMode('profile')}
          sx={{ py: 0.9, gap: 1.25 }}
        >
          <Box sx={{ width: 18, display: 'flex', justifyContent: 'center' }}>
            {restMode === 'profile' && (
              <CheckRounded fontSize="small" color="primary" />
            )}
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {t('rules.page.appRouting.restMenu.profileTitle')}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {t('rules.page.appRouting.restMenu.profileHint')}
            </Typography>
          </Box>
        </MenuItem>

        {listAction === 'proxy' && (
          <MenuItem
            selected={restMode === 'all_direct'}
            onClick={() => handleSetRestMode('all_direct')}
            sx={{ py: 0.9, gap: 1.25 }}
          >
            <Box sx={{ width: 18, display: 'flex', justifyContent: 'center' }}>
              {restMode === 'all_direct' && (
                <CheckRounded fontSize="small" color="primary" />
              )}
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {t('rules.page.appRouting.restMenu.allDirectTitle')}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {t('rules.page.appRouting.restMenu.allDirectHint')}
              </Typography>
            </Box>
          </MenuItem>
        )}

        <Divider sx={{ my: 0.6 }} />

        <Typography
          variant="caption"
          color="text.secondary"
          sx={{
            display: 'block',
            px: 2,
            pt: 0.35,
            pb: 0.6,
            fontWeight: 600,
            fontSize: '0.72rem',
          }}
        >
          {t('rules.page.appRouting.restMenu.groupsHeader')}
        </Typography>

        {menuGroupOptions.map((grp) => {
          const checked =
            restMode === 'groups_direct' && restDirectGroups.includes(grp)
          const isGamesOption =
            grp === GAMES_SYNTHETIC_GROUP ||
            (hasDedicatedGamesGroup && grp === effectiveGamesGroup)
          const isCurrentlyDirect = liveDirectGroupSet.has(grp)

          return (
            <MenuItem
              key={grp}
              onClick={() => handleToggleRestDirectGroup(grp)}
              sx={{ py: 0.65, px: 1.5, gap: 1 }}
            >
              <Checkbox
                size="small"
                checked={checked}
                sx={{ p: 0.25 }}
                tabIndex={-1}
              />
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 1,
                  flex: 1,
                  minWidth: 0,
                }}
              >
                <Typography
                  variant="body2"
                  noWrap
                  sx={{ fontWeight: checked ? 600 : 500 }}
                >
                  {formatRestGroupLabel(grp)}
                </Typography>
                <Stack direction="row" spacing={0.5} sx={{ flexShrink: 0 }}>
                  {isGamesOption && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ fontSize: '0.7rem' }}
                    >
                      {t('rules.page.appRouting.restMenu.autoDetectGamesHint')}
                    </Typography>
                  )}
                  {isCurrentlyDirect && (
                    <Box
                      component="span"
                      sx={(theme) => ({
                        px: 0.65,
                        py: 0.1,
                        borderRadius: '6px',
                        fontSize: '0.68rem',
                        bgcolor: alpha(theme.palette.text.primary, 0.08),
                        color: 'text.secondary',
                      })}
                    >
                      {t('rules.page.appRouting.restMenu.currentlyDirect')}
                    </Box>
                  )}
                </Stack>
              </Box>
            </MenuItem>
          )
        })}
      </Menu>

      {/* Bulk / Section Move Target Menu */}
      <Menu
        anchorEl={moveMenuState?.anchor ?? null}
        open={Boolean(moveMenuState)}
        onClose={() => setMoveMenuState(null)}
        slotProps={{
          paper: { sx: { minWidth: 210 } },
        }}
      >
        <MenuItem
          onClick={() =>
            moveMenuState && handleBulkMoveBlocks(moveMenuState.blockIds, '')
          }
        >
          {t('rules.page.appRouting.inheritOption', {
            target: globalTargetLabel,
          })}
        </MenuItem>
        <Divider sx={{ my: 0.5 }} />
        {targetOptions.map((opt) => (
          <MenuItem
            key={opt}
            onClick={() =>
              moveMenuState && handleBulkMoveBlocks(moveMenuState.blockIds, opt)
            }
          >
            {opt}
          </MenuItem>
        ))}
      </Menu>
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
        defaultTarget={resolveNewCardTarget({
          cardCategory: 'game',
          settings: effectiveSettingsView,
          gamesGroup: effectiveGamesGroup,
          hasDedicatedGamesGroup,
          fallbackProxyGroup: effectiveMainGroup,
        })}
        globalTargetLabel={globalTargetLabel}
        onAddBlock={(block) => {
          updateAndPersist((prev) => ({
            ...prev,
            prependBlocks: [...prev.prependBlocks, block],
          }))
          showNotice.success(
            t('rules.page.appRouting.notices.folderBlockAdded', {
              name: block.name,
              target: block.target || globalTargetLabel,
            }),
          )
        }}
      />
    </>
  )
}
