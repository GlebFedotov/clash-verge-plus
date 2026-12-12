import type {
  AppIconRequest,
  AppRoutingBlock,
  AppScanResult,
  DetectedExecutable,
  DetectedGameInstall,
} from '@/services/cmds'

import { resolveMediaForHint } from './media-resolver'
import { OFFLINE_BY_ID, OFFLINE_CATALOG } from './offline-catalog'
import { isBlockInState, scoreCatalogQuery } from './rule-engine'
import type {
  CatalogCategory,
  MediaUrlsResult,
  OfflineCatalogItem,
  OnlineCatalogEntry,
} from './types'

export type UnifiedCatalogCard =
  | {
      key: string
      kind: 'offline'
      name: string
      category: string
      subtitle: string
      installed: boolean
      running: boolean
      added: boolean
      score: number
      media: MediaUrlsResult | null
      iconRequest: AppIconRequest | null
      item: OfflineCatalogItem
    }
  | {
      key: string
      kind: 'detected_game'
      name: string
      category: 'game'
      subtitle: string
      installed: true
      running: boolean
      added: boolean
      score: number
      media: MediaUrlsResult | null
      iconRequest: AppIconRequest | null
      game: DetectedGameInstall
    }
  | {
      key: string
      kind: 'detected_exe'
      name: string
      category: 'app'
      subtitle: string
      installed: true
      running: boolean
      added: boolean
      score: number
      media: MediaUrlsResult | null
      iconRequest: AppIconRequest | null
      exe: DetectedExecutable
    }
  | {
      key: string
      kind: 'online'
      name: string
      category: string
      subtitle: string
      installed: false
      running: false
      added: boolean
      score: number
      media: MediaUrlsResult | null
      iconRequest: null
      entry: OnlineCatalogEntry
    }

export interface CatalogLabelStrings {
  categories: Record<string, string>
  byInstallFolder: string
  runningNow: string
  rulesShort: (count: number) => string
  serviceDomains: string
  loadsOnAdd: string
}

const DEFAULT_CATALOG_LABELS: CatalogLabelStrings = {
  categories: {
    game: 'Game',
    launcher: 'Launcher',
    anticheat: 'Anti-cheat',
    ai: 'AI',
    geosite: 'GeoSite',
    app: 'App',
    rule: 'Rule',
  },
  byInstallFolder: 'by install folder',
  runningNow: 'running now',
  rulesShort: (count) => `${count} rules`,
  serviceDomains: 'service domains',
  loadsOnAdd: 'loads on add',
}

function getCategoryLabel(
  category: string,
  labels: CatalogLabelStrings,
): string {
  return labels.categories[category] ?? labels.categories.rule ?? 'Rule'
}

export function buildScanIndexes(scanResult: AppScanResult | null) {
  const installedNames = new Set<string>()
  const runningNames = new Set<string>()
  const installedSteamIds = new Set<string>()
  const exePathByLowerName = new Map<string, string>()
  const gameBySteamId = new Map<string, DetectedGameInstall>()
  const gameByLowerName = new Map<string, DetectedGameInstall>()
  const uniqueGames: DetectedGameInstall[] = []
  const seenGameKeys = new Set<string>()
  const seenGameDirs = new Set<string>()

  if (scanResult) {
    for (const exe of scanResult.executables) {
      const lower = exe.name.toLowerCase()
      installedNames.add(lower)
      if (exe.path && !exePathByLowerName.has(lower)) {
        exePathByLowerName.set(lower, exe.path)
      }
      if (exe.running) runningNames.add(lower)
    }
    for (const r of scanResult.runningNames) {
      runningNames.add(r.toLowerCase())
    }
    for (const game of scanResult.games) {
      const idKey = game.id.toLowerCase()
      const dirKey = game.installDir
        .replace(/\//g, '\\')
        .replace(/\\+$/, '')
        .toLowerCase()
      if (seenGameKeys.has(idKey)) continue
      if (dirKey && seenGameDirs.has(dirKey)) continue
      seenGameKeys.add(idKey)
      if (dirKey) seenGameDirs.add(dirKey)
      uniqueGames.push(game)

      if (game.steamAppId) {
        installedSteamIds.add(game.steamAppId)
        if (!gameBySteamId.has(game.steamAppId)) {
          gameBySteamId.set(game.steamAppId, game)
        }
      }
      const gNameKey = game.name.trim().toLowerCase()
      if (!gameByLowerName.has(gNameKey)) {
        gameByLowerName.set(gNameKey, game)
      }
      for (const exe of game.executables) {
        installedNames.add(exe.toLowerCase())
      }
    }
  }

  return {
    installedNames,
    runningNames,
    installedSteamIds,
    exePathByLowerName,
    gameBySteamId,
    gameByLowerName,
    uniqueGames,
  }
}

export function buildCatalogCards(params: {
  scanResult: AppScanResult | null
  onlineItems: readonly OnlineCatalogEntry[]
  indexItems: readonly OnlineCatalogEntry[]
  prependBlocks: readonly AppRoutingBlock[]
  searchText: string
  activeCategory: CatalogCategory
  labels?: CatalogLabelStrings
}): UnifiedCatalogCard[] {
  const {
    scanResult,
    onlineItems,
    indexItems,
    prependBlocks,
    searchText,
    activeCategory,
    labels = DEFAULT_CATALOG_LABELS,
  } = params

  const q = searchText.trim().toLowerCase()
  const scanIndexes = buildScanIndexes(scanResult)

  const cards: UnifiedCatalogCard[] = []
  const seenCardKeys = new Set<string>()
  const coveredExeLower = new Set<string>()
  const coveredSteamIds = new Set<string>()
  const coveredGameNames = new Set<string>()

  const pushUniqueCard = (card: UnifiedCatalogCard) => {
    if (seenCardKeys.has(card.key)) return
    seenCardKeys.add(card.key)
    cards.push(card)
  }

  for (const item of OFFLINE_CATALOG) {
    for (const proc of item.processes ?? []) {
      coveredExeLower.add(proc.toLowerCase())
    }
    if (item.steamAppId) {
      coveredSteamIds.add(String(item.steamAppId))
    }
    coveredGameNames.add(item.name.trim().toLowerCase())

    const matchedSteamGame = item.steamAppId
      ? scanIndexes.gameBySteamId.get(String(item.steamAppId))
      : scanIndexes.gameByLowerName.get(item.name.trim().toLowerCase())

    const installed =
      Boolean(matchedSteamGame) ||
      (item.steamAppId !== undefined &&
        scanIndexes.installedSteamIds.has(String(item.steamAppId))) ||
      (item.processes ?? []).some((p) =>
        scanIndexes.installedNames.has(p.toLowerCase()),
      )
    const running = (item.processes ?? []).some((p) =>
      scanIndexes.runningNames.has(p.toLowerCase()),
    )

    if (activeCategory === 'online' || activeCategory === 'geosite') continue
    if (activeCategory === 'installed' && !installed && !running) continue
    if (
      activeCategory !== 'all' &&
      activeCategory !== 'installed' &&
      item.category !== activeCategory
    ) {
      continue
    }

    const labelLc = [item.name, ...item.aliases].join(' ').toLowerCase()
    const hayLc = [
      labelLc,
      ...(item.processes ?? []),
      item.pathRegex ?? '',
      ...(item.rules ?? []).map((r) => r.value),
    ]
      .join(' ')
      .toLowerCase()

    const queryScore = scoreCatalogQuery(hayLc, labelLc, q)
    if (queryScore <= 0) continue

    const parts: string[] = [getCategoryLabel(item.category, labels)]
    if (item.processes?.length) {
      parts.push(item.processes.slice(0, 2).join(', '))
    } else if (item.rules?.length) {
      parts.push(
        item.rules
          .map((r) => r.value)
          .slice(0, 2)
          .join(', '),
      )
    }
    if (item.launcherId && OFFLINE_BY_ID[item.launcherId]) {
      parts.push(`+ ${OFFLINE_BY_ID[item.launcherId].name}`)
    }
    if (item.anticheatId && OFFLINE_BY_ID[item.anticheatId]) {
      parts.push(`+ ${OFFLINE_BY_ID[item.anticheatId].name}`)
    }

    const cardKey = `off_${item.id}`
    const firstExePath = (item.processes ?? [])
      .map((p) => scanIndexes.exePathByLowerName.get(p.toLowerCase()))
      .find(Boolean)

    pushUniqueCard({
      key: cardKey,
      kind: 'offline',
      name: item.name,
      category: item.category,
      subtitle: parts.join(' · '),
      installed,
      running,
      added: isBlockInState(
        prependBlocks,
        item.id,
        item.processes?.[0] ?? item.rules?.[0]?.value,
      ),
      score: queryScore + 200 + (running ? 45 : 0) + (installed ? 25 : 0),
      media: resolveMediaForHint(
        item.name,
        [...(item.processes ?? []), ...(item.rules ?? []).map((r) => r.value)],
        item.steamAppId,
      ),
      iconRequest:
        firstExePath || matchedSteamGame
          ? {
              key: cardKey,
              exePath: firstExePath ?? null,
              installDir: matchedSteamGame?.installDir ?? null,
              exeNames: item.processes ?? matchedSteamGame?.executables ?? [],
            }
          : null,
      item,
    })
  }

  if (scanResult && ['all', 'installed', 'game'].includes(activeCategory)) {
    for (const game of scanIndexes.uniqueGames) {
      if (game.steamAppId && coveredSteamIds.has(game.steamAppId)) continue
      if (coveredGameNames.has(game.name.trim().toLowerCase())) continue

      const labelLc = game.name.toLowerCase()
      const hayLc =
        `${game.name} ${game.source} ${game.executables.join(' ')}`.toLowerCase()
      const queryScore = scoreCatalogQuery(hayLc, labelLc, q)
      if (queryScore <= 0) continue

      const running = game.executables.some((e) =>
        scanIndexes.runningNames.has(e.toLowerCase()),
      )
      const cardKey = `det_game_${game.id.toLowerCase()}`
      const firstExePath = game.executables
        .map((e) => scanIndexes.exePathByLowerName.get(e.toLowerCase()))
        .find(Boolean)
      const steamIdNum = game.steamAppId ? Number(game.steamAppId) : undefined

      pushUniqueCard({
        key: cardKey,
        kind: 'detected_game',
        name: game.name,
        category: 'game',
        subtitle: `${game.source.toUpperCase()} · ${
          game.executables.length
            ? game.executables.slice(0, 3).join(', ')
            : labels.byInstallFolder
        }`,
        installed: true,
        running,
        added: isBlockInState(prependBlocks, game.id, game.executables[0]),
        score: queryScore + 185 + (running ? 45 : 0),
        media: resolveMediaForHint(
          game.name,
          game.executables,
          Number.isFinite(steamIdNum) ? steamIdNum : undefined,
        ),
        iconRequest: {
          key: cardKey,
          exePath: firstExePath ?? null,
          installDir: game.installDir || null,
          exeNames: game.executables,
        },
        game,
      })
    }
  }

  if (scanResult && ['all', 'installed', 'app'].includes(activeCategory)) {
    const seenDetExe = new Set<string>()
    for (const exe of scanResult.executables) {
      const lower = exe.name.toLowerCase()
      if (coveredExeLower.has(lower) || seenDetExe.has(lower)) continue
      if (!exe.running && !q) continue
      seenDetExe.add(lower)

      const displayName = exe.name.replace(/\.exe$/i, '')
      const labelLc = displayName.toLowerCase()
      const hayLc = `${exe.name} ${exe.path} ${exe.source}`.toLowerCase()
      const queryScore = scoreCatalogQuery(hayLc, labelLc, q)
      if (queryScore <= 0) continue

      const cardKey = `det_exe_${lower}`
      pushUniqueCard({
        key: cardKey,
        kind: 'detected_exe',
        name: displayName,
        category: 'app',
        subtitle: `${exe.name}${exe.running ? ` · ${labels.runningNow}` : ''}`,
        installed: true,
        running: exe.running,
        added: isBlockInState(prependBlocks, `exe_${lower}`, exe.name),
        score: queryScore + 150 + (exe.running ? 40 : 0),
        media: resolveMediaForHint(displayName, [exe.name]),
        iconRequest: exe.path
          ? {
              key: cardKey,
              exePath: exe.path,
              installDir: null,
              exeNames: [exe.name],
            }
          : null,
        exe,
      })
    }
  }

  const allowOnline =
    onlineItems.length > 0 &&
    (activeCategory === 'online' ||
      (q.length >= 1 && ['all', 'game', 'app'].includes(activeCategory)))

  if (allowOnline) {
    for (const entry of onlineItems) {
      if (
        activeCategory === 'game' &&
        (entry.sourceType === 'torrent' ||
          entry.sourceType === 'loyalsoldier_apps')
      ) {
        continue
      }
      if (
        activeCategory === 'app' &&
        !['torrent', 'loyalsoldier_apps', 'custom_url'].includes(
          entry.sourceType,
        )
      ) {
        continue
      }

      const labelLc = entry.name.toLowerCase()
      const hayLc = [
        labelLc,
        entry.tagLabel,
        entry.sourceType,
        ...entry.rules.map((r) => `${r.value} ${r.note ?? ''}`),
      ]
        .join(' ')
        .toLowerCase()

      const queryScore = scoreCatalogQuery(hayLc, labelLc, q)
      if (queryScore <= 0) continue

      const bonus =
        (entry.sourceType === 'legiz_games'
          ? 95
          : entry.sourceType === 'custom_url'
            ? 92
            : entry.sourceType === 'roscom'
              ? 82
              : 68) + (entry.isGroup ? 12 : 0)

      pushUniqueCard({
        key: `onl_${entry.id}`,
        kind: 'online',
        name: entry.name,
        category: entry.category,
        subtitle: `${entry.tagLabel} · ${labels.rulesShort(entry.rules.length)}`,
        installed: false,
        running: false,
        added: isBlockInState(prependBlocks, entry.id, entry.rules[0]?.value),
        score: queryScore + bonus,
        media: resolveMediaForHint(
          entry.name,
          entry.rules.map((r) => r.value),
        ),
        iconRequest: null,
        entry,
      })
    }
  }

  const allowIndex =
    indexItems.length > 0 &&
    (activeCategory === 'geosite' ||
      activeCategory === 'online' ||
      (q.length >= 1 && ['all', 'game', 'app', 'ai'].includes(activeCategory)))

  if (allowIndex) {
    for (const entry of indexItems) {
      if (activeCategory === 'geosite' && entry.category !== 'geosite') continue
      if (activeCategory === 'ai' && entry.category !== 'ai') continue
      if (activeCategory === 'game' && entry.category !== 'game') continue
      if (activeCategory === 'app' && entry.category !== 'app') continue

      const labelLc = entry.name.toLowerCase()
      const hayLc = `${labelLc} ${entry.tagLabel}`.toLowerCase()
      const queryScore = scoreCatalogQuery(hayLc, labelLc, q)
      if (queryScore <= 0) continue

      const bonus =
        entry.lazyKind === 'blackmatrix7'
          ? 78
          : entry.lazyKind === 'roscom_geosite'
            ? 72
            : 64
      const subText =
        entry.lazyKind === 'metacubex_geosite'
          ? `GEOSITE,${entry.geositeName || entry.name} · ${labels.serviceDomains}`
          : entry.lazyKind === 'roscom_geosite'
            ? `RoscomVPN GeoSite · ${labels.loadsOnAdd}`
            : `blackmatrix7 Clash · ${labels.loadsOnAdd}`

      pushUniqueCard({
        key: `idx_${entry.id}`,
        kind: 'online',
        name: entry.name,
        category: entry.category,
        subtitle: subText,
        installed: false,
        running: false,
        added: isBlockInState(
          prependBlocks,
          entry.id,
          entry.geositeName ?? entry.rules[0]?.value,
        ),
        score: queryScore + bonus,
        media: resolveMediaForHint(entry.name, [
          entry.geositeName ?? entry.name,
          `${entry.name.toLowerCase()}.com`,
        ]),
        iconRequest: null,
        entry,
      })
    }
  }

  cards.sort((a, b) => {
    if (q) {
      if (b.score !== a.score) return b.score - a.score
    }
    if (a.running !== b.running) return a.running ? -1 : 1
    if (a.installed !== b.installed) return a.installed ? -1 : 1
    if (b.score !== a.score) return b.score - a.score
    return a.name.localeCompare(b.name)
  })

  return cards
}
