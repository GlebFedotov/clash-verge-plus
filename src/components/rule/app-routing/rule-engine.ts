import type {
  AppRoutingBlock,
  AppRoutingRule,
  AppRoutingSettings,
  AppRoutingState,
  DetectedExecutable,
  DetectedGameInstall,
} from '@/services/cmds'

import { BROWSER_EXES, OFFLINE_BY_ID, OFFLINE_CATALOG } from './offline-catalog'
import type {
  DiagnosticIssue,
  EffectiveRulesBundle,
  OfflineCatalogItem,
  OnlineCatalogEntry,
} from './types'

let localUidCounter = 0

function makeLocalId(prefix: string): string {
  localUidCounter += 1
  return `${prefix}_${Date.now().toString(36)}_${localUidCounter.toString(36)}`
}

export const LEGACY_MODE_GROUPS = new Set([
  '🔀 Режим общего VPN',
  '🎮 Режим игр',
])

export const GAMES_SYNTHETIC_GROUP = '__games__'

export type ListAction = 'ignore' | 'direct' | 'proxy'
export type RestMode = 'profile' | 'all_direct' | 'groups_direct'

export interface RouteBlockSection {
  key: string
  effectiveTarget: string
  blocks: AppRoutingBlock[]
  allPaused: boolean
  hasInherited: boolean
  hasExplicit: boolean
}

export function normalizeListAction(raw?: string | null): ListAction {
  if (raw === 'ignore' || raw === 'direct' || raw === 'proxy') return raw
  return 'proxy'
}

export function normalizeRestMode(
  raw?: string | null,
  listAction: ListAction = 'proxy',
  groups: readonly string[] = [],
): RestMode {
  if (raw === 'all_direct') {
    return listAction === 'direct' ? 'profile' : 'all_direct'
  }
  if (raw === 'groups_direct') {
    return groups.length > 0 ? 'groups_direct' : 'profile'
  }
  return 'profile'
}

export function looksLikeGamesGroupName(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.includes('игр') || lower.includes('game') || name.includes('🎮')
}

export function resolveGlobalTarget(
  settings: Pick<AppRoutingSettings, 'listAction' | 'defaultTarget'>,
  fallbackProxyGroup = 'PROXY',
): string {
  const action = normalizeListAction(settings.listAction)
  if (action === 'direct') return 'DIRECT'
  const dt = settings.defaultTarget?.trim() ?? ''
  if (dt && dt.toUpperCase() !== 'DIRECT' && dt.toUpperCase() !== 'PROXY') {
    return dt
  }
  return fallbackProxyGroup.trim() || 'PROXY'
}

export function resolveBlockEffectiveTarget(
  block: Pick<AppRoutingBlock, 'target'>,
  settings: Pick<AppRoutingSettings, 'listAction' | 'defaultTarget'>,
  fallbackProxyGroup = 'PROXY',
): string {
  const explicit = block.target?.trim() ?? ''
  if (explicit && !LEGACY_MODE_GROUPS.has(explicit)) {
    return explicit
  }
  return resolveGlobalTarget(settings, fallbackProxyGroup)
}

export function isGamesBypassActive(
  settings: Pick<
    AppRoutingSettings,
    'listAction' | 'restMode' | 'restDirectGroups'
  >,
  gamesGroup?: string,
  hasDedicatedGamesGroup?: boolean,
): boolean {
  const action = normalizeListAction(settings.listAction)
  if (action === 'ignore') return false
  const groups = settings.restDirectGroups ?? []
  const restMode = normalizeRestMode(settings.restMode, action, groups)
  if (restMode !== 'groups_direct') return false
  return groups.some(
    (g) =>
      g === GAMES_SYNTHETIC_GROUP ||
      looksLikeGamesGroupName(g) ||
      Boolean(hasDedicatedGamesGroup && gamesGroup && g === gamesGroup),
  )
}

export function resolveNewCardTarget(params: {
  cardCategory: string
  settings: Pick<
    AppRoutingSettings,
    'listAction' | 'defaultTarget' | 'restMode' | 'restDirectGroups'
  >
  gamesGroup?: string
  hasDedicatedGamesGroup?: boolean
  fallbackProxyGroup: string
}): string {
  const action = normalizeListAction(params.settings.listAction)
  const groups = params.settings.restDirectGroups ?? []
  const restMode = normalizeRestMode(params.settings.restMode, action, groups)
  if (
    action === 'proxy' &&
    params.cardCategory === 'game' &&
    params.hasDedicatedGamesGroup &&
    params.gamesGroup &&
    restMode === 'groups_direct' &&
    groups.includes(params.gamesGroup)
  ) {
    const globalTarget = resolveGlobalTarget(
      params.settings,
      params.fallbackProxyGroup,
    )
    if (params.gamesGroup !== globalTarget) {
      return params.gamesGroup
    }
  }
  return ''
}

export function groupBlocksByEffectiveRoute(
  blocks: readonly AppRoutingBlock[],
  settings: Pick<AppRoutingSettings, 'listAction' | 'defaultTarget'>,
  fallbackProxyGroup = 'PROXY',
): RouteBlockSection[] {
  const byTarget = new Map<string, RouteBlockSection>()
  for (const blk of blocks) {
    const effectiveTarget = resolveBlockEffectiveTarget(
      blk,
      settings,
      fallbackProxyGroup,
    )
    const inherited = !blk.target.trim()
    let section = byTarget.get(effectiveTarget)
    if (!section) {
      section = {
        key: effectiveTarget,
        effectiveTarget,
        blocks: [],
        allPaused: true,
        hasInherited: false,
        hasExplicit: false,
      }
      byTarget.set(effectiveTarget, section)
    }
    section.blocks.push(blk)
    if (!blk.paused) section.allPaused = false
    if (inherited) section.hasInherited = true
    else section.hasExplicit = true
  }
  return Array.from(byTarget.values())
}

export function createDefaultAppRoutingState(): AppRoutingState {
  return {
    enabled: false,
    settings: {
      schemaVersion: 4,
      listAction: 'proxy',
      restMode: 'profile',
      restDirectGroups: [],
      whitelistMode: 'unified',
      generalMode: 'all',
      gamesMode: 'off',
      defaultTarget: 'PROXY',
      matchMode: 'process',
      addLauncher: false,
      addAnticheat: false,
      mainGroup: '',
      gamesGroup: '',
      keepServices: [],
      keepServicesCustom: false,
      strictGeneralWhitelist: false,
      steamDownloadsDirect: true,
      useOnlineGamesProvider: true,
      customGameFolders: [],
      gameDnsHygiene: true,
    },
    prependBlocks: [],
    appendBlocks: [],
    detectedGameDirs: [],
    appliedPrependLines: [],
    appliedAppendLines: [],
    lastProfileUid: null,
    lastAppliedAt: null,
  }
}

export function formatRuleLine(
  rule: AppRoutingRule,
  targetOverride?: string,
): string {
  const ruleType = rule.ruleType.trim().toUpperCase()
  const target = (targetOverride ?? rule.target).trim() || 'PROXY'
  if (ruleType === 'MATCH') {
    return `MATCH,${target}`
  }
  const value = rule.value.trim()
  let line = `${ruleType},${value},${target}`
  if (
    rule.noResolve &&
    ['IP-CIDR', 'IP-CIDR6', 'RULE-SET', 'GEOIP', 'IP-ASN'].includes(ruleType)
  ) {
    line += ',no-resolve'
  }
  return line
}

export function buildOfflineAppBlock(
  item: OfflineCatalogItem,
  target: string,
  settings: AppRoutingSettings,
  availableRuleSets: ReadonlySet<string>,
): AppRoutingBlock {
  const rules: AppRoutingRule[] = []
  const mainRole =
    item.category === 'game'
      ? 'game'
      : item.category === 'launcher'
        ? 'launcher'
        : item.category === 'anticheat'
          ? 'anticheat'
          : 'app'

  if (item.rules?.length) {
    for (const spec of item.rules) {
      const useFallback =
        spec.ruleType === 'RULE-SET' &&
        !availableRuleSets.has(spec.value) &&
        spec.fallbackRuleType &&
        spec.fallbackValue
      rules.push({
        id: makeLocalId('r'),
        ruleType: useFallback ? spec.fallbackRuleType! : spec.ruleType,
        value: useFallback ? spec.fallbackValue! : spec.value,
        target,
        role: spec.role,
        noResolve: useFallback ? false : Boolean(spec.noResolve),
      })
    }
  }

  const hasProcs = Boolean(item.processes?.length)
  if (settings.matchMode === 'path' && item.pathRegex) {
    rules.push({
      id: makeLocalId('r'),
      ruleType: 'PROCESS-PATH-REGEX',
      value: item.pathRegex,
      target,
      role: mainRole,
      noResolve: false,
    })
  } else if (hasProcs) {
    for (const proc of item.processes!) {
      rules.push({
        id: makeLocalId('r'),
        ruleType: 'PROCESS-NAME',
        value: proc,
        target,
        role: mainRole,
        noResolve: false,
      })
    }
  } else if (item.pathRegex) {
    rules.push({
      id: makeLocalId('r'),
      ruleType: 'PROCESS-PATH-REGEX',
      value: item.pathRegex,
      target,
      role: mainRole,
      noResolve: false,
    })
  }

  if (
    item.category === 'game' &&
    settings.addLauncher &&
    item.launcherId &&
    OFFLINE_BY_ID[item.launcherId]
  ) {
    const launcher = OFFLINE_BY_ID[item.launcherId]
    for (const proc of launcher.processes ?? []) {
      rules.push({
        id: makeLocalId('r'),
        ruleType: 'PROCESS-NAME',
        value: proc,
        target,
        role: 'launcher',
        noResolve: false,
      })
    }
  }

  if (
    item.category === 'game' &&
    settings.addAnticheat &&
    item.anticheatId &&
    OFFLINE_BY_ID[item.anticheatId]
  ) {
    const anticheat = OFFLINE_BY_ID[item.anticheatId]
    for (const proc of anticheat.processes ?? []) {
      rules.push({
        id: makeLocalId('r'),
        ruleType: 'PROCESS-NAME',
        value: proc,
        target,
        role: 'anticheat',
        noResolve: false,
      })
    }
  }

  return {
    id: makeLocalId('blk'),
    sourceId: item.id,
    name: item.name,
    category: item.category,
    target,
    kind: 'app',
    paused: false,
    rules,
  }
}

export function buildDetectedGameBlock(
  game: DetectedGameInstall,
  target: string,
  matchMode: string,
): AppRoutingBlock {
  const rules: AppRoutingRule[] = []
  const dirFolder =
    game.installDir.split(/[\\/]/).filter(Boolean).pop() ?? game.name
  const escapedFolder = dirFolder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  if (matchMode === 'path' || game.executables.length === 0) {
    rules.push({
      id: makeLocalId('r'),
      ruleType: 'PROCESS-PATH-REGEX',
      value: `(?i)[\\\\/]${escapedFolder}[\\\\/]`,
      target,
      role: 'game',
      noResolve: false,
    })
  } else {
    for (const exe of game.executables) {
      rules.push({
        id: makeLocalId('r'),
        ruleType: 'PROCESS-NAME',
        value: exe,
        target,
        role: 'game',
        noResolve: false,
      })
    }
  }

  return {
    id: makeLocalId('blk'),
    sourceId: game.id,
    name: game.name,
    category: 'game',
    target,
    kind: 'app',
    paused: false,
    rules,
  }
}

export function buildDetectedExeBlock(
  exe: DetectedExecutable,
  target: string,
): AppRoutingBlock {
  const displayName = exe.name.replace(/\.exe$/i, '')
  return {
    id: makeLocalId('blk'),
    sourceId: `exe_${exe.name.toLowerCase()}`,
    name: displayName,
    category: 'app',
    target,
    kind: 'app',
    paused: false,
    rules: [
      {
        id: makeLocalId('r'),
        ruleType: 'PROCESS-NAME',
        value: exe.name,
        target,
        role: 'app',
        noResolve: false,
      },
    ],
  }
}

export function buildOnlineEntryBlock(
  entry: OnlineCatalogEntry,
  target: string,
  availableRuleSets: ReadonlySet<string>,
): AppRoutingBlock {
  const rules: AppRoutingRule[] = entry.rules.map((r) => {
    if (r.ruleType === 'RULE-SET' && !availableRuleSets.has(r.value)) {
      return {
        id: makeLocalId('r'),
        ruleType: 'GEOSITE',
        value: r.value,
        target,
        role: r.role,
        noResolve: false,
      }
    }
    return {
      id: makeLocalId('r'),
      ruleType: r.ruleType,
      value: r.value,
      target,
      role: r.role,
      noResolve: r.noResolve,
    }
  })

  return {
    id: makeLocalId('blk'),
    sourceId: entry.id,
    name: entry.name,
    category: entry.category,
    target,
    kind: 'online',
    paused: false,
    rules,
  }
}

export function scoreCatalogQuery(
  haystackLc: string,
  labelLc: string,
  query: string,
): number {
  const q = query.trim().toLowerCase()
  if (!q) return 1
  if (labelLc === q) return 100
  if (labelLc.startsWith(q)) return 88
  const tokens = q.split(/\s+/).filter(Boolean)
  if (tokens.every((t) => haystackLc.includes(t))) {
    return labelLc.includes(q) ? 74 : 62
  }
  // Subsequence match on word tokens for short abbreviations like `r6s`, `cs2`, `bf4`
  if (tokens.length === 1 && q.length >= 2 && q.length <= 5) {
    const words = labelLc.split(/[\s,()/:._-]+/).filter(Boolean)
    for (const w of words) {
      if (w.length < q.length) continue
      let j = 0
      for (let i = 0; i < w.length && j < q.length; i++) {
        if (w[i] === q[j]) j += 1
      }
      if (j === q.length) return 26
    }
  }
  return 0
}

export function cleanProfileDisplayName(name?: string | null): string {
  if (!name) return ''
  return name.replace(/^\\?"|\\?"$/g, '').trim()
}

export function buildFolderScanBlock(params: {
  blockName: string
  folderRegex: string
  mode: 'path' | 'process'
  selectedExes: string[]
  selectedAnticheats: string[]
  target: string
}): AppRoutingBlock {
  const name = params.blockName.trim() || 'CustomApp'
  const rules: AppRoutingRule[] = []
  const target = params.target.trim()

  if (params.mode === 'path' || params.selectedExes.length === 0) {
    rules.push({
      id: makeLocalId('r'),
      ruleType: 'PROCESS-PATH-REGEX',
      value: params.folderRegex.trim(),
      target,
      role: 'game',
      noResolve: false,
    })
  } else {
    for (const exe of params.selectedExes) {
      rules.push({
        id: makeLocalId('r'),
        ruleType: 'PROCESS-NAME',
        value: exe,
        target,
        role: 'game',
        noResolve: false,
      })
    }
  }

  for (const acId of params.selectedAnticheats) {
    const ac = OFFLINE_BY_ID[acId]
    if (!ac) continue
    for (const proc of ac.processes ?? []) {
      rules.push({
        id: makeLocalId('r'),
        ruleType: 'PROCESS-NAME',
        value: proc,
        target,
        role: 'anticheat',
        noResolve: false,
      })
    }
  }

  return {
    id: makeLocalId('blk'),
    sourceId: `folder_${name.toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '_')}_${Date.now().toString(36)}`,
    name,
    category: 'game',
    target,
    kind: 'app',
    paused: false,
    rules,
  }
}

export function buildCustomRuleBlock(
  name: string,
  ruleType: string,
  value: string,
  target: string,
  noResolve: boolean,
): AppRoutingBlock {
  return {
    id: makeLocalId('blk'),
    sourceId: `custom_${Date.now().toString(36)}`,
    name: name.trim() || value.trim(),
    category: 'custom',
    target,
    kind: 'custom',
    paused: false,
    rules: [
      {
        id: makeLocalId('r'),
        ruleType: ruleType.trim().toUpperCase(),
        value: value.trim(),
        target,
        role: 'custom',
        noResolve,
      },
    ],
  }
}

export function isBlockInState(
  blocks: readonly AppRoutingBlock[],
  sourceId: string,
  primaryValue?: string,
): boolean {
  const lowerVal = primaryValue?.toLowerCase()
  return blocks.some(
    (blk) =>
      blk.sourceId === sourceId ||
      (lowerVal !== undefined &&
        blk.rules.some((r) => r.value.toLowerCase() === lowerVal)),
  )
}

function buildSystemLanRules(availableRuleSets: ReadonlySet<string>): string[] {
  if (availableRuleSets.has('private-ips')) {
    return ['RULE-SET,private-ips,DIRECT,no-resolve']
  }
  return [
    'IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
    'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
    'IP-CIDR,169.254.0.0/16,DIRECT,no-resolve',
    'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
    'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
    'IP-CIDR,224.0.0.0/4,DIRECT,no-resolve',
    'IP-CIDR,255.255.255.255/32,DIRECT,no-resolve',
    'IP-CIDR6,::1/128,DIRECT,no-resolve',
    'IP-CIDR6,fc00::/7,DIRECT,no-resolve',
    'IP-CIDR6,fe80::/10,DIRECT,no-resolve',
  ]
}

const ROOT_GAME_PATH_DIRS =
  '(?i)^[A-Z]:[\\\\/](Games|Игры|Game|My Games|MyGames|Repacks|GOG Games|XboxGames|Riot Games|Battlestate Games|SteamLibrary)[\\\\/]'

const STANDARD_GAME_PATH_SEGMENTS =
  '(?i)[\\\\/](steamapps[\\\\/]common|Epic Games|Ubisoft|Ubisoft Game Launcher[\\\\/]games|EA Games|Electronic Arts|Origin Games|Riot Games|Battle\\.net|Blizzard|XboxGames|ModifiableWindowsApps|GOG Galaxy[\\\\/]Games|GOG Games|Rockstar Games|Battlestate Games|Zenimax Online|Guild Wars 2|HoYoPlay|Lesta|Wargaming\\.net|VKPlay|VK Play|GamesMailRu|Roblox|WarThunder|PrismLauncher|Modrinth|CurseForge|\\.minecraft|Minecraft Launcher|Games|Игры|My Games|MyGames|Repacks)[\\\\/]'

const STANDARD_GAME_PATH_RE =
  /[\\/](steamapps[\\/]common|Epic Games|Ubisoft|Ubisoft Game Launcher[\\/]games|EA Games|Electronic Arts|Origin Games|Riot Games|Battle\.net|Blizzard|XboxGames|ModifiableWindowsApps|GOG Galaxy[\\/]Games|GOG Games|Rockstar Games|Battlestate Games|Zenimax Online|Guild Wars 2|HoYoPlay|Lesta|Wargaming\.net|VKPlay|VK Play|GamesMailRu|Roblox|WarThunder|PrismLauncher|Modrinth|CurseForge|\.minecraft|Minecraft Launcher|Games|Игры|My Games|MyGames|Repacks)([\\/]|$)/i

const GENERIC_RUNTIME_EXES = new Set([
  'java.exe',
  'javaw.exe',
  'cefhost.exe',
  'crs-handler.exe',
  'python.exe',
  'node.exe',
  'launcher.exe',
  'update.exe',
])

const SHARED_LAUNCHER_AND_ANTICHEAT_EXES = new Set([
  'steam.exe',
  'steamwebhelper.exe',
  'steamservice.exe',
  'epicgameslauncher.exe',
  'epicwebhelper.exe',
  'ubisoftgamelauncher.exe',
  'ubisoftconnect.exe',
  'uplaywebcore.exe',
  'upc.exe',
  'eadesktop.exe',
  'eabackgroundservice.exe',
  'ealaunchhelper.exe',
  'battle.net.exe',
  'agent.exe',
  'galaxyclient.exe',
  'galaxyclientservice.exe',
  'riotclientservices.exe',
  'riotclientux.exe',
  'easyanticheat.exe',
  'easyanticheat_eos.exe',
  'beservice.exe',
  'beservice_x64.exe',
  'vgc.exe',
  'vgtray.exe',
  'vgm.exe',
  'faceitclient.exe',
  'faceitservice.exe',
  'eaanticheat.gameservice.exe',
  'eaanticheat.gameservicelauncher.exe',
])

function escapeInstallDirRegex(dir: string): string {
  const trimmed = dir.trim().replace(/[\\/]+$/, '')
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return escaped.replace(/\\\\|\//g, '[\\\\/]')
}

function customFolderToRegex(raw: string): string | null {
  const trimmed = raw.trim().replace(/[\\/]+$/, '')
  if (!trimmed) return null
  const normalized = trimmed.replace(/\//g, '\\')
  const hasDriveOrSep =
    /^[a-zA-Z]:\\/.test(normalized) || normalized.includes('\\')
  const escaped = escapeInstallDirRegex(normalized)
  if (hasDriveOrSep) {
    const prefix = /^[a-zA-Z]:/.test(normalized) ? '(?i)^' : '(?i)[\\\\/]'
    return `${prefix}${escaped}([\\\\/]|$)`
  }
  return `(?i)[\\\\/](${escaped})[\\\\/]`
}

function buildGamesBypassTailRules(
  detectedGames: readonly DetectedGameInstall[] = [],
  overrideBlocks: readonly AppRoutingBlock[] = [],
  targetGroup = 'DIRECT',
  customGameFolders: readonly string[] = [],
): string[] {
  const overrideSourceIds = new Set(overrideBlocks.map((b) => b.sourceId))
  const overrideExes = new Set<string>()
  const overridePathValues = new Set<string>()

  for (const blk of overrideBlocks) {
    for (const r of blk.rules) {
      const type = r.ruleType.toUpperCase()
      if (type === 'PROCESS-NAME') {
        overrideExes.add(r.value.trim().toLowerCase())
      } else if (type === 'PROCESS-PATH-REGEX') {
        overridePathValues.add(r.value.trim().toLowerCase())
      }
    }
  }

  const rules: string[] = [
    `PROCESS-PATH-REGEX,${ROOT_GAME_PATH_DIRS},${targetGroup}`,
    `PROCESS-PATH-REGEX,${STANDARD_GAME_PATH_SEGMENTS},${targetGroup}`,
  ]

  for (const folder of customGameFolders) {
    const rx = customFolderToRegex(folder)
    if (rx && !overridePathValues.has(rx.toLowerCase())) {
      rules.push(`PROCESS-PATH-REGEX,${rx},${targetGroup}`)
    }
  }

  const seenCustomDirs = new Set<string>()

  for (const game of detectedGames) {
    const dir = game.installDir?.trim()
    if (!dir) continue
    if (STANDARD_GAME_PATH_RE.test(dir)) continue
    if (overrideSourceIds.has(game.id)) continue
    if (game.executables.some((exe) => overrideExes.has(exe.toLowerCase()))) {
      continue
    }

    const dirKey = dir.replace(/[\\/]+$/, '').toLowerCase()
    if (!dirKey || seenCustomDirs.has(dirKey)) continue
    seenCustomDirs.add(dirKey)

    const dirRegex = `(?i)^${escapeInstallDirRegex(dir)}([\\\\/]|$)`
    if (overridePathValues.has(dirRegex.toLowerCase())) continue
    rules.push(`PROCESS-PATH-REGEX,${dirRegex},${targetGroup}`)
  }

  const bypassProcs = new Set<string>([
    'BsgLauncher.exe',
    'start_protected_game.exe',
    'SocialClubHelper.exe',
  ])
  for (const item of OFFLINE_CATALOG) {
    if (!item.processes) continue
    if (
      item.category === 'launcher' ||
      item.category === 'anticheat' ||
      item.category === 'game'
    ) {
      for (const proc of item.processes) {
        const lower = proc.toLowerCase()
        if (!GENERIC_RUNTIME_EXES.has(lower) && !overrideExes.has(lower)) {
          bypassProcs.add(proc)
        }
      }
    }
  }
  const escaped = [
    '.*-Win64-Shipping\\.exe',
    '.*-WinGDK-Shipping\\.exe',
    ...Array.from(bypassProcs).map((p) => {
      if (/^EasyAntiCheat/i.test(p)) return 'EasyAntiCheat.*\\.exe'
      if (/^PnkBstr/i.test(p)) return 'PnkBstr.*\\.exe'
      if (/^BEService/i.test(p)) return 'BEService.*\\.exe'
      if (/^EAAntiCheat/i.test(p)) return 'EAAntiCheat.*\\.exe'
      return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    }),
  ]
  const uniqueTokens = Array.from(new Set(escaped))

  rules.push(
    `PROCESS-NAME-REGEX,(?i)^(${uniqueTokens.join('|')})$,${targetGroup}`,
  )
  return rules
}

export function buildEffectiveRuleLines(
  state: AppRoutingState,
  availableRuleSets: ReadonlySet<string>,
  detectedGames: readonly DetectedGameInstall[] = [],
  options?: {
    mainGroup?: string
    profileMatchTarget?: string
    gamesGroup?: string
    hasDedicatedGamesGroup?: boolean
  },
): EffectiveRulesBundle {
  const listAction = normalizeListAction(state.settings.listAction)
  if (listAction === 'ignore') {
    return {
      prependLines: [],
      appendLines: [],
      systemRuleCount: 0,
      userRuleCount: 0,
      totalRuleCount: 0,
    }
  }

  const prependLines: string[] = []
  const appendLines: string[] = []
  const seenPrepend = new Set<string>()
  const seenAppend = new Set<string>()

  const pushUnique = (target: string[], seen: Set<string>, line: string) => {
    const key = line.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      target.push(line)
    }
  }

  const mainGroup = options?.mainGroup?.trim() || 'PROXY'
  const profileMatchTarget = options?.profileMatchTarget?.trim() || mainGroup
  const restMode = normalizeRestMode(
    state.settings.restMode,
    listAction,
    state.settings.restDirectGroups ?? [],
  )
  const gamesCatchall = isGamesBypassActive(
    state.settings,
    options?.gamesGroup,
    options?.hasDedicatedGamesGroup,
  )
  const finalMatchTarget =
    restMode === 'all_direct' ? 'DIRECT' : profileMatchTarget

  let systemRuleCount = 0
  for (const lanLine of buildSystemLanRules(availableRuleSets)) {
    pushUnique(prependLines, seenPrepend, lanLine)
    systemRuleCount += 1
  }

  const activePrependBlocks = state.prependBlocks.filter((b) => !b.paused)
  const activeAppendBlocks = state.appendBlocks.filter((b) => !b.paused)

  const explicitDomains = new Set<string>()
  let hasActiveGameOrLauncher = false
  for (const blk of activePrependBlocks) {
    if (blk.category === 'game' || blk.category === 'launcher') {
      hasActiveGameOrLauncher = true
    }
    for (const r of blk.rules) {
      if (r.value.toLowerCase().includes('steam')) {
        hasActiveGameOrLauncher = true
      }
      if (['DOMAIN', 'DOMAIN-SUFFIX', 'DOMAIN-KEYWORD'].includes(r.ruleType)) {
        explicitDomains.add(r.value.trim().toLowerCase())
      }
    }
  }

  if (
    state.settings.steamDownloadsDirect &&
    (gamesCatchall || hasActiveGameOrLauncher) &&
    !explicitDomains.has('steamcontent.com')
  ) {
    pushUnique(
      prependLines,
      seenPrepend,
      'DOMAIN-SUFFIX,steamcontent.com,DIRECT',
    )
    pushUnique(
      prependLines,
      seenPrepend,
      'DOMAIN-SUFFIX,lancache.steamcontent.com,DIRECT',
    )
    systemRuleCount += 2
  }

  let userRuleCount = 0
  for (const blk of activePrependBlocks) {
    const blkTarget = resolveBlockEffectiveTarget(
      blk,
      state.settings,
      mainGroup,
    )
    for (const rule of blk.rules) {
      const line = formatRuleLine(rule, blkTarget)
      pushUnique(prependLines, seenPrepend, line)
      userRuleCount += 1
    }
  }

  if (gamesCatchall) {
    if (state.settings.useOnlineGamesProvider) {
      pushUnique(prependLines, seenPrepend, 'RULE-SET,wls-games-direct,DIRECT')
      systemRuleCount += 1
    }
    for (const tailLine of buildGamesBypassTailRules(
      detectedGames,
      activePrependBlocks,
      'DIRECT',
      state.settings.customGameFolders,
    )) {
      pushUnique(prependLines, seenPrepend, tailLine)
      systemRuleCount += 1
    }
  }

  for (const blk of activeAppendBlocks) {
    const blkTarget = resolveBlockEffectiveTarget(
      blk,
      state.settings,
      mainGroup,
    )
    for (const rule of blk.rules) {
      const line = formatRuleLine(rule, blkTarget)
      pushUnique(appendLines, seenAppend, line)
      userRuleCount += 1
    }
  }

  pushUnique(appendLines, seenAppend, `MATCH,${finalMatchTarget}`)
  systemRuleCount += 1

  return {
    prependLines,
    appendLines,
    systemRuleCount,
    userRuleCount,
    totalRuleCount: prependLines.length + appendLines.length,
  }
}

export function buildPreviewYaml(
  prependLines: readonly string[],
  appendLines: readonly string[],
): string {
  const toYamlEntry = (line: string) => {
    if (/[\\[\](){}:#?*&!|>'"%@`^]/.test(line)) {
      return `  - '${line.replace(/'/g, "''")}'`
    }
    return `  - ${line}`
  }

  const out: string[] = []
  if (prependLines.length === 0) {
    out.push('prepend: []')
  } else {
    out.push('prepend:')
    for (const line of prependLines) {
      out.push(toYamlEntry(line))
    }
  }

  if (appendLines.length === 0) {
    out.push('append: []')
  } else {
    out.push('append:')
    for (const line of appendLines) {
      out.push(toYamlEntry(line))
    }
  }
  return out.join('\n')
}

export type DiagnosticsTranslator = (
  key: string,
  params?: Record<string, string | number>,
) => string

const DEFAULT_DIAGNOSTIC_STRINGS: Record<string, string> = {
  'rules.page.appRouting.diagnostics.domainBelowBrowser':
    'Domain block «{{domain}}» is below browser «{{browser}}» — the browser may catch traffic first.',
  'rules.page.appRouting.diagnostics.domainBelowBrowserFix':
    'Move above browser',
  'rules.page.appRouting.diagnostics.duplicateRules':
    'Duplicate rules found: {{count}}',
  'rules.page.appRouting.diagnostics.duplicateRulesFix': 'Remove duplicates',
  'rules.page.appRouting.diagnostics.sharedLauncherOrAnticheat':
    'Block «{{name}}» includes a shared launcher or anti-cheat — this can send game downloads or other games through VPN.',
  'rules.page.appRouting.diagnostics.sharedLauncherOrAnticheatFix':
    'Remove shared launchers & anti-cheats',
}

function defaultDiagT(
  key: string,
  params?: Record<string, string | number>,
): string {
  let msg = DEFAULT_DIAGNOSTIC_STRINGS[key] ?? key
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      msg = msg.replaceAll(`{{${k}}}`, String(v))
    }
  }
  return msg
}

export function computeDiagnostics(
  prependBlocks: readonly AppRoutingBlock[],
  appendBlocks: readonly AppRoutingBlock[],
  translate: DiagnosticsTranslator = defaultDiagT,
  context?: {
    settings?: Pick<AppRoutingSettings, 'listAction' | 'defaultTarget'>
    fallbackProxyGroup?: string
  },
): DiagnosticIssue[] {
  if (
    context?.settings &&
    normalizeListAction(context.settings.listAction) === 'ignore'
  ) {
    return []
  }

  const issues: DiagnosticIssue[] = []
  const activePrepend = prependBlocks.filter((b) => !b.paused)
  const activeAppend = appendBlocks.filter((b) => !b.paused)

  const effectiveTargetOf = (blk: AppRoutingBlock) =>
    context?.settings
      ? resolveBlockEffectiveTarget(
          blk,
          context.settings,
          context.fallbackProxyGroup ?? 'PROXY',
        )
      : blk.target.trim() || context?.fallbackProxyGroup || 'PROXY'

  // 1. Domain rules placed after a browser PROCESS-NAME block
  const browserIdx = activePrepend.findIndex((b) =>
    b.rules.some(
      (r) =>
        r.ruleType === 'PROCESS-NAME' &&
        BROWSER_EXES.has(r.value.toLowerCase()),
    ),
  )
  if (browserIdx !== -1) {
    const trappedDomain = activePrepend
      .slice(browserIdx + 1)
      .filter((b) =>
        b.rules.some((r) =>
          ['GEOSITE', 'DOMAIN', 'DOMAIN-SUFFIX', 'DOMAIN-KEYWORD'].includes(
            r.ruleType,
          ),
        ),
      )
    if (trappedDomain.length > 0) {
      issues.push({
        id: 'domain-below-browser',
        text: translate(
          'rules.page.appRouting.diagnostics.domainBelowBrowser',
          {
            domain: trappedDomain[0].name,
            browser: activePrepend[browserIdx].name,
          },
        ),
        fixLabel: translate(
          'rules.page.appRouting.diagnostics.domainBelowBrowserFix',
        ),
        fix: (prep, app) => {
          const idx = prep.findIndex(
            (b) =>
              !b.paused &&
              b.rules.some(
                (r) =>
                  r.ruleType === 'PROCESS-NAME' &&
                  BROWSER_EXES.has(r.value.toLowerCase()),
              ),
          )
          if (idx === -1) return { prependBlocks: prep, appendBlocks: app }
          const moveUp: AppRoutingBlock[] = []
          const kept: AppRoutingBlock[] = []
          prep.forEach((b, i) => {
            if (
              i > idx &&
              !b.paused &&
              b.rules.some((r) =>
                [
                  'GEOSITE',
                  'DOMAIN',
                  'DOMAIN-SUFFIX',
                  'DOMAIN-KEYWORD',
                ].includes(r.ruleType),
              )
            ) {
              moveUp.push(b)
            } else {
              kept.push(b)
            }
          })
          const newBrowserIdx = kept.findIndex(
            (b) =>
              !b.paused &&
              b.rules.some(
                (r) =>
                  r.ruleType === 'PROCESS-NAME' &&
                  BROWSER_EXES.has(r.value.toLowerCase()),
              ),
          )
          kept.splice(Math.max(0, newBrowserIdx), 0, ...moveUp)
          return { prependBlocks: kept, appendBlocks: app }
        },
      })
    }
  }

  // 2. Duplicate rules across active blocks
  const seen = new Set<string>()
  let dupCount = 0
  for (const blk of [...activePrepend, ...activeAppend]) {
    const tgt = effectiveTargetOf(blk)
    for (const rule of blk.rules) {
      const sig = formatRuleLine(rule, tgt).toLowerCase()
      if (seen.has(sig)) dupCount += 1
      else seen.add(sig)
    }
  }
  if (dupCount > 0) {
    issues.push({
      id: 'duplicate-rules',
      text: translate('rules.page.appRouting.diagnostics.duplicateRules', {
        count: dupCount,
      }),
      fixLabel: translate(
        'rules.page.appRouting.diagnostics.duplicateRulesFix',
      ),
      fix: (prep, app) => {
        const dedupSet = new Set<string>()
        const cleanList = (list: AppRoutingBlock[]) =>
          list
            .map((blk) => {
              if (blk.paused) return blk
              const tgt = effectiveTargetOf(blk)
              return {
                ...blk,
                rules: blk.rules.filter((r) => {
                  const sig = formatRuleLine(r, tgt).toLowerCase()
                  if (dedupSet.has(sig)) return false
                  dedupSet.add(sig)
                  return true
                }),
              }
            })
            .filter((blk) => blk.rules.length > 0)
        return {
          prependBlocks: cleanList(prep),
          appendBlocks: cleanList(app),
        }
      },
    })
  }

  // 3. Shared launcher / anticheat rules inside an active non-DIRECT game block
  const blocksWithSharedProcess = activePrepend.filter(
    (blk) =>
      blk.category === 'game' &&
      effectiveTargetOf(blk).toUpperCase() !== 'DIRECT' &&
      blk.rules.some(
        (r) =>
          (r.role === 'launcher' ||
            r.role === 'anticheat' ||
            SHARED_LAUNCHER_AND_ANTICHEAT_EXES.has(r.value.toLowerCase())) &&
          r.ruleType.toUpperCase() === 'PROCESS-NAME',
      ),
  )
  if (blocksWithSharedProcess.length > 0) {
    issues.push({
      id: 'shared-launcher-or-anticheat',
      text: translate(
        'rules.page.appRouting.diagnostics.sharedLauncherOrAnticheat',
        { name: blocksWithSharedProcess[0].name },
      ),
      fixLabel: translate(
        'rules.page.appRouting.diagnostics.sharedLauncherOrAnticheatFix',
      ),
      fix: (prep, app) => ({
        prependBlocks: prep
          .map((blk) =>
            !blk.paused &&
            blk.category === 'game' &&
            effectiveTargetOf(blk).toUpperCase() !== 'DIRECT'
              ? {
                  ...blk,
                  rules: blk.rules.filter(
                    (r) =>
                      !(
                        (r.role === 'launcher' ||
                          r.role === 'anticheat' ||
                          SHARED_LAUNCHER_AND_ANTICHEAT_EXES.has(
                            r.value.toLowerCase(),
                          )) &&
                        r.ruleType.toUpperCase() === 'PROCESS-NAME'
                      ),
                  ),
                }
              : blk,
          )
          .filter((blk) => blk.rules.length > 0),
        appendBlocks: app,
      }),
    })
  }

  return issues
}
