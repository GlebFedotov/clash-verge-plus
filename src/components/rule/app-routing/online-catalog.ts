import { OFFLINE_CATALOG } from './offline-catalog'
import type {
  CustomOnlineSource,
  OnlineCatalogEntry,
  OnlineRuleSpec,
} from './types'

const CACHE_KEY = 'verge_app_routing_online_v2'
const INDEX_CACHE_KEY = 'verge_app_routing_index_v1'
const CUSTOM_SOURCES_KEY = 'verge_app_routing_custom_sources_v1'
const ONLINE_TTL_MS = 12 * 60 * 60 * 1000
const INDEX_TTL_MS = 24 * 60 * 60 * 1000

const SUPPORTED_RULE_TYPES = new Set([
  'PROCESS-NAME',
  'PROCESS-NAME-REGEX',
  'PROCESS-PATH-REGEX',
  'DOMAIN',
  'DOMAIN-SUFFIX',
  'DOMAIN-KEYWORD',
  'IP-CIDR',
  'IP-CIDR6',
  'GEOSITE',
  'RULE-SET',
])

const FLAT_HEADINGS =
  /^(популярные игры|добавленно вручную|добавлено вручную|лаунчеры|other|rules)$/i

export const BUILTIN_ONLINE_SOURCES = [
  {
    id: 'legiz_games',
    name: 'legiz-ru · games-direct.yaml',
    sourceType: 'legiz_games',
    tagLabel: 'legiz · games',
    urls: [
      'https://cdn.jsdelivr.net/gh/legiz-ru/mihomo-rule-sets@main/other/games-direct.yaml',
      'https://raw.githubusercontent.com/legiz-ru/mihomo-rule-sets/main/other/games-direct.yaml',
    ],
  },
  {
    id: 'roscom_games',
    name: 'roscomvpn · games.yaml',
    sourceType: 'roscom',
    tagLabel: 'RoscomVPN',
    urls: [
      'https://cdn.jsdelivr.net/gh/roscomvpn/custom-category@release/mihomo/games.yaml',
      'https://raw.githubusercontent.com/roscomvpn/custom-category/release/mihomo/games.yaml',
    ],
  },
  {
    id: 'legiz_torrents',
    name: 'legiz-ru · torrent-clients.yaml',
    sourceType: 'torrent',
    tagLabel: 'Torrents',
    urls: [
      'https://cdn.jsdelivr.net/gh/legiz-ru/mihomo-rule-sets@main/other/torrent-clients.yaml',
      'https://raw.githubusercontent.com/legiz-ru/mihomo-rule-sets/main/other/torrent-clients.yaml',
    ],
  },
  {
    id: 'loyalsoldier_apps',
    name: 'Loyalsoldier · applications.txt',
    sourceType: 'loyalsoldier_apps',
    tagLabel: 'Loyalsoldier',
    urls: [
      'https://cdn.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/applications.txt',
      'https://raw.githubusercontent.com/Loyalsoldier/clash-rules/release/applications.txt',
    ],
  },
] as const

const ONLINE_INDEX_CATALOGS = [
  {
    id: 'idx_blackmatrix7',
    owner: 'blackmatrix7',
    repo: 'ios_rule_script',
    branch: 'master',
    kind: 'blackmatrix7' as const,
    tagLabel: 'blackmatrix7',
  },
  {
    id: 'idx_metacubex',
    owner: 'MetaCubeX',
    repo: 'meta-rules-dat',
    branch: 'meta',
    kind: 'metacubex_geosite' as const,
    tagLabel: 'GeoSite',
  },
  {
    id: 'idx_roscom_geosite',
    owner: 'hydraponique',
    repo: 'roscomvpn-geosite',
    branch: 'master',
    kind: 'roscom_geosite' as const,
    tagLabel: 'Roscom GeoSite',
  },
] as const

const INDEX_BY_ID = Object.fromEntries(
  ONLINE_INDEX_CATALOGS.map((def) => [def.id, def]),
)

export type FetchTextFn = (urls: readonly string[]) => Promise<string>

async function browserFetchWithMirrors(
  urls: readonly string[],
): Promise<string> {
  let lastError: unknown = null
  for (const url of urls) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(12000) })
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }
      return await response.text()
    } catch (err) {
      lastError = err
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Network error')
}

export function normalizeGithubRawUrl(inputUrl: string): string {
  const raw = inputUrl.trim()
  if (!raw) return ''
  try {
    const u = new URL(raw)
    if (u.hostname === 'github.com') {
      const parts = u.pathname.split('/').filter(Boolean)
      if (parts.length >= 5 && parts[2] === 'blob') {
        const [owner, repo, , branch, ...rest] = parts
        return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${rest.join('/')}`
      }
    }
  } catch {
    // preserve raw input when invalid URL
  }
  return raw
}

export function buildMirrorUrls(primaryUrl: string): string[] {
  const normalized = normalizeGithubRawUrl(primaryUrl)
  const urls: string[] = []
  if (!normalized) return urls

  try {
    const u = new URL(normalized)
    if (u.hostname === 'raw.githubusercontent.com') {
      const parts = u.pathname.split('/').filter(Boolean)
      if (parts.length >= 4) {
        const [owner, repo, branch, ...rest] = parts
        urls.push(
          `https://cdn.jsdelivr.net/gh/${owner}/${repo}@${branch}/${rest.join('/')}`,
        )
      }
    }
  } catch {
    // ignore URL parse error
  }
  if (!urls.includes(normalized)) {
    urls.push(normalized)
  }
  return urls
}

function stripInlineComment(line: string): { body: string; note: string } {
  let inSingle = false
  let inDouble = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === "'" && !inDouble) inSingle = !inSingle
    else if (ch === '"' && !inSingle) inDouble = !inDouble
    else if (
      ch === '#' &&
      !inSingle &&
      !inDouble &&
      (i === 0 || /\s/.test(line[i - 1]))
    ) {
      return {
        body: line.slice(0, i).trim(),
        note: line.slice(i + 1).trim(),
      }
    }
  }
  return { body: line.trim(), note: '' }
}

function inferOnlineRole(
  ruleType: string,
  value: string,
  groupName: string | null,
  note: string,
  sourceType: string,
): string {
  const combined = `${groupName ?? ''} ${note} ${value}`.toLowerCase()
  if (
    /anticheat|anti-?cheat|античит|battleye|vanguard|faceit|sguard|ace-service|easyanticheat|start_protected_game/i.test(
      combined,
    )
  ) {
    return 'anticheat'
  }
  if (
    /launcher|лаунчер|bsglauncher|battle\.net|riotclient|socialclub|rockstar|hyp\.exe|hyupdater|hyphelper|apexlauncher|execpubg/i.test(
      combined,
    )
  ) {
    return 'launcher'
  }
  if (
    [
      'DOMAIN',
      'DOMAIN-SUFFIX',
      'DOMAIN-KEYWORD',
      'GEOSITE',
      'RULE-SET',
    ].includes(ruleType)
  ) {
    return 'domain'
  }
  if (sourceType === 'torrent' || sourceType === 'loyalsoldier_apps') {
    return 'app'
  }
  return 'game'
}

export function buildFolderRegex(folderName: string): string {
  const escaped = folderName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return `(?i)[\\\\/]${escaped}[\\\\/]`
}

export function parseOnlineRuleFile(
  text: string,
  sourceMeta: {
    id: string
    name?: string
    sourceType: string
    tagLabel: string
  },
): OnlineCatalogEntry[] {
  const lines = String(text || '').split(/\r?\n/u)
  const hasYamlStructure = lines.some((l) =>
    /^\s*(payload|rules|prepend|append)\s*:|^\s*-\s+/i.test(l),
  )

  const parsedRules: Array<{
    ruleType: string
    value: string
    noResolve: boolean
    note: string
    groupHeading: string | null
  }> = []
  const seenRules = new Set<string>()
  let inPayload = false
  let hasTargetColumn = false
  let currentHeading: string | null = null

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue

    if (
      trimmed.startsWith('#') ||
      (trimmed.startsWith('//') && !hasYamlStructure) ||
      trimmed.startsWith(';')
    ) {
      const cleaned = trimmed
        .replace(/^[#/;]+\s*/, '')
        .replace(/^[-–—\s]+|[-–—\s]+$/g, '')
        .trim()
      if (
        cleaned &&
        cleaned.length <= 72 &&
        !/^(---+|===+)$/.test(cleaned) &&
        !cleaned.startsWith('http')
      ) {
        currentHeading = FLAT_HEADINGS.test(cleaned) ? null : cleaned
      }
      continue
    }

    if (/^payload\s*:/i.test(trimmed)) {
      inPayload = true
      hasTargetColumn = false
      continue
    }
    if (/^(rules|prepend|append)\s*:/i.test(trimmed)) {
      inPayload = false
      hasTargetColumn = true
      continue
    }

    if (hasYamlStructure && trimmed.startsWith('-')) {
      const { body: rawBody, note } = stripInlineComment(
        trimmed.replace(/^-\s*/, ''),
      )
      let body = rawBody
      if (
        (body.startsWith("'") && body.endsWith("'")) ||
        (body.startsWith('"') && body.endsWith('"'))
      ) {
        const quote = body[0]
        body = body.slice(1, -1)
        body =
          quote === "'"
            ? body.replace(/''/g, "'")
            : body.replace(/\\"/g, '"').replace(/\\\\/g, '\\')
      }
      const km = /^\d+\s*,\s*(.+)$/.exec(body)
      if (km) body = km[1].trim()

      const parts = body.split(',').map((p) => p.trim())
      let ruleType = ''
      let value = ''
      let noResolve = false

      if (parts.length === 1 && body.startsWith('+.')) {
        ruleType = 'DOMAIN-SUFFIX'
        value = body.slice(2)
      } else if (parts.length >= 2) {
        ruleType = parts[0].toUpperCase()
        if (!SUPPORTED_RULE_TYPES.has(ruleType)) continue
        if (parts[parts.length - 1].toLowerCase() === 'no-resolve') {
          noResolve = true
          parts.pop()
        }
        if (
          parts.length >= 3 &&
          (hasTargetColumn ||
            (!inPayload &&
              /^(DIRECT|PROXY|REJECT|REJECT-DROP)$/i.test(
                parts[parts.length - 1],
              )))
        ) {
          parts.pop()
        }
        value = parts.slice(1).join(',').trim()
      }

      if (!ruleType || !value) continue
      const sig = `${ruleType}:${value.toLowerCase()}`
      if (seenRules.has(sig)) continue
      seenRules.add(sig)
      parsedRules.push({
        ruleType,
        value,
        noResolve,
        note,
        groupHeading: currentHeading,
      })
      continue
    }

    if (!hasYamlStructure) {
      const { body: line, note } = stripInlineComment(trimmed)
      if (!line) continue
      let ruleType = ''
      let value = ''
      let noResolve = false

      const commaParts = line.split(',').map((p) => p.trim())
      if (
        commaParts.length >= 2 &&
        SUPPORTED_RULE_TYPES.has(commaParts[0].toUpperCase())
      ) {
        ruleType = commaParts[0].toUpperCase()
        if (commaParts[commaParts.length - 1].toLowerCase() === 'no-resolve') {
          noResolve = true
          commaParts.pop()
        }
        if (
          commaParts.length >= 3 &&
          /^(DIRECT|PROXY|REJECT|REJECT-DROP)$/i.test(
            commaParts[commaParts.length - 1],
          )
        ) {
          commaParts.pop()
        }
        value = commaParts.slice(1).join(',').trim()
      } else if (/\.exe$/i.test(line)) {
        ruleType = 'PROCESS-NAME'
        value = line.split(/[\\/]/).pop() ?? line
      } else if (/^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/.test(line)) {
        ruleType = 'IP-CIDR'
        value = line.includes('/') ? line : `${line}/32`
        noResolve = true
      } else if (/^(\+\.|\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(line)) {
        ruleType =
          line.startsWith('+') || line.startsWith('.')
            ? 'DOMAIN-SUFFIX'
            : 'DOMAIN'
        value = line.replace(/^\+?\.+/, '')
      } else if (
        (line.includes('\\') || line.includes('/')) &&
        !/^https?:/i.test(line)
      ) {
        const dir = line.replace(/^[\\/]+|[\\/]+$/g, '')
        if (dir.length >= 2) {
          ruleType = 'PROCESS-PATH-REGEX'
          value = buildFolderRegex(dir)
        }
      }

      if (!ruleType || !value) continue
      const sig = `${ruleType}:${value.toLowerCase()}`
      if (seenRules.has(sig)) continue
      seenRules.add(sig)
      parsedRules.push({
        ruleType,
        value,
        noResolve,
        note,
        groupHeading: currentHeading,
      })
    }
  }

  const entries: OnlineCatalogEntry[] = []
  const groupMap = new Map<string, OnlineCatalogEntry>()
  const entryCat: OnlineCatalogEntry['category'] =
    sourceMeta.sourceType === 'torrent' ||
    sourceMeta.sourceType === 'loyalsoldier_apps'
      ? 'app'
      : 'game'

  for (const rule of parsedRules) {
    const role = inferOnlineRole(
      rule.ruleType,
      rule.value,
      rule.groupHeading,
      rule.note,
      sourceMeta.sourceType,
    )
    const spec: OnlineRuleSpec = {
      ruleType: rule.ruleType,
      value: rule.value,
      noResolve: rule.noResolve,
      role,
      note: rule.note || undefined,
    }

    if (rule.groupHeading) {
      const gKey = rule.groupHeading.toLowerCase()
      const existing = groupMap.get(gKey)
      if (existing) {
        existing.rules.push(spec)
      } else {
        const entry: OnlineCatalogEntry = {
          id: `${sourceMeta.id}_grp_${gKey.replace(/[^a-z0-9а-яё]+/gi, '_')}_${entries.length}`,
          name: rule.groupHeading,
          category: entryCat,
          sourceType: sourceMeta.sourceType,
          tagLabel: sourceMeta.tagLabel || sourceMeta.name || sourceMeta.id,
          isGroup: true,
          rules: [spec],
        }
        groupMap.set(gKey, entry)
        entries.push(entry)
      }
    } else {
      const cleanTitle =
        rule.note && !/^(launcher|game)$/i.test(rule.note)
          ? `${rule.value.replace(/\.exe$/i, '')} (${rule.note})`
          : rule.value
      entries.push({
        id: `${sourceMeta.id}_${rule.ruleType}_${rule.value.toLowerCase()}`,
        name: cleanTitle,
        category: entryCat,
        sourceType: sourceMeta.sourceType,
        tagLabel: sourceMeta.tagLabel || sourceMeta.name || sourceMeta.id,
        isGroup: false,
        rules: [spec],
      })
    }
  }

  return entries
}

function parseV2flyDomainList(text: string): OnlineRuleSpec[] {
  const lines = String(text || '').split(/\r?\n/u)
  const seen = new Set<string>()
  const rules: OnlineRuleSpec[] = []

  for (const raw of lines) {
    const line = raw.split('#')[0].trim()
    if (!line) continue
    const mainToken = line.split(/\s+/)[0]
    if (
      !mainToken ||
      mainToken.startsWith('include:') ||
      mainToken.startsWith('regexp:')
    ) {
      continue
    }
    let ruleType = 'DOMAIN-SUFFIX'
    let value = mainToken
    if (mainToken.startsWith('full:')) {
      ruleType = 'DOMAIN'
      value = mainToken.slice(5)
    } else if (mainToken.startsWith('domain:')) {
      ruleType = 'DOMAIN-SUFFIX'
      value = mainToken.slice(7)
    } else if (mainToken.startsWith('keyword:')) {
      ruleType = 'DOMAIN-KEYWORD'
      value = mainToken.slice(8)
    }
    value = value.replace(/^\.+/, '').trim()
    if (!value || /\s/.test(value)) continue
    const sig = `${ruleType}:${value.toLowerCase()}`
    if (seen.has(sig)) continue
    seen.add(sig)
    rules.push({ ruleType, value, role: 'domain', noResolve: false })
    if (rules.length >= 250) break
  }
  return rules
}

function inferIndexCategory(
  name: string,
  kind: 'blackmatrix7' | 'metacubex_geosite' | 'roscom_geosite',
): OnlineCatalogEntry['category'] {
  if (kind === 'metacubex_geosite' || kind === 'roscom_geosite') {
    if (/openai|claude|gemini|anthropic|perplexity|bard|ai/i.test(name)) {
      return 'ai'
    }
    return 'geosite'
  }
  if (
    /openai|claude|gemini|bard|anthropic|copilot|midjourney|perplexity|deepseek/i.test(
      name,
    )
  ) {
    return 'ai'
  }
  if (
    /steam|epic|ea|blizzard|ubisoft|riot|nintendo|playstation|xbox|mihoyo|genshin|minecraft|roblox|game|twitch/i.test(
      name,
    )
  ) {
    return 'game'
  }
  return 'app'
}

function parseFlatTreeToIndexEntries(
  def: (typeof ONLINE_INDEX_CATALOGS)[number],
  paths: readonly string[],
): OnlineCatalogEntry[] {
  const out: OnlineCatalogEntry[] = []
  const seen = new Set<string>()

  for (const rawPath of paths) {
    const clean = String(rawPath || '').replace(/^\/+/, '')
    if (def.kind === 'blackmatrix7') {
      const m = /^rule\/Clash\/([^/]+)\/\1\.ya?ml$/i.exec(clean)
      if (!m) continue
      const svc = m[1]
      const key = svc.toLowerCase()
      if (!seen.add(key)) continue
      out.push({
        id: `idx_bm7_${key}`,
        name: svc,
        category: inferIndexCategory(svc, def.kind),
        sourceType: 'blackmatrix7',
        tagLabel: def.tagLabel,
        isGroup: true,
        rules: [],
        lazyCatalogId: def.id,
        lazyKind: 'blackmatrix7',
      })
    } else if (def.kind === 'metacubex_geosite') {
      const m = /^(?:geo\/geosite\/)?([^/]+)\.ya?ml$/i.exec(clean)
      if (!m) continue
      const svc = m[1]
      const key = svc.toLowerCase()
      if (/@/.test(svc) || key.startsWith('category-ads') || !seen.add(key)) {
        continue
      }
      out.push({
        id: `idx_mcx_${key}`,
        name: svc,
        geositeName: svc,
        category: inferIndexCategory(svc, def.kind),
        sourceType: 'metacubex_geosite',
        tagLabel: def.tagLabel,
        isGroup: false,
        rules: [
          {
            ruleType: 'GEOSITE',
            value: svc,
            role: 'domain',
            noResolve: false,
          },
        ],
        lazyCatalogId: def.id,
        lazyKind: 'metacubex_geosite',
      })
    } else {
      const m = /^data\/([^/]+)$/i.exec(clean)
      if (!m) continue
      const svc = m[1]
      if (svc.startsWith('.') || /\.(md|json|txt)$/i.test(svc)) continue
      const key = svc.toLowerCase()
      if (!seen.add(key)) continue
      out.push({
        id: `idx_rcg_${key}`,
        name: svc,
        category: inferIndexCategory(svc, def.kind),
        sourceType: 'roscom_geosite',
        tagLabel: def.tagLabel,
        isGroup: true,
        rules: [],
        lazyCatalogId: def.id,
        lazyKind: 'roscom_geosite',
      })
    }
  }

  return out
}

async function fetchIndexPaths(
  def: (typeof ONLINE_INDEX_CATALOGS)[number],
  fetcher: FetchTextFn,
): Promise<string[]> {
  if (def.kind === 'metacubex_geosite') {
    const geoJson = await fetcher([
      `https://api.github.com/repos/${def.owner}/${def.repo}/contents/geo?ref=${def.branch}`,
    ])
    const items = JSON.parse(geoJson) as Array<{
      name?: string
      git_url?: string
    }>
    const gsDir = Array.isArray(items)
      ? items.find((x) => x.name === 'geosite' && x.git_url)
      : undefined
    if (gsDir?.git_url) {
      const treeJson = await fetcher([gsDir.git_url])
      const treeData = JSON.parse(treeJson) as {
        tree?: Array<{ path?: string }>
      }
      if (Array.isArray(treeData.tree) && treeData.tree.length > 0) {
        return treeData.tree
          .map((t) => `geo/geosite/${t.path ?? ''}`)
          .filter((s) => s.length > 12)
      }
    }
    throw new Error('Failed to load GeoSite catalog')
  }

  try {
    const jsdText = await fetcher([
      `https://data.jsdelivr.com/v1/packages/gh/${def.owner}/${def.repo}@${def.branch}?structure=flat`,
    ])
    const parsed = JSON.parse(jsdText) as { files?: Array<{ name?: string }> }
    if (Array.isArray(parsed.files) && parsed.files.length > 0) {
      return parsed.files.map((f) => f.name ?? '').filter(Boolean)
    }
  } catch {
    // fallback to GitHub API
  }

  const dir = def.kind === 'blackmatrix7' ? 'rule/Clash' : 'data'
  const ghText = await fetcher([
    `https://api.github.com/repos/${def.owner}/${def.repo}/contents/${dir}?ref=${def.branch}`,
  ])
  const arr = JSON.parse(ghText) as Array<{ name?: string }>
  if (Array.isArray(arr) && arr.length > 0) {
    return arr
      .map((item) => item.name ?? '')
      .filter(Boolean)
      .map((name) =>
        def.kind === 'blackmatrix7'
          ? `rule/Clash/${name}/${name}.yaml`
          : `data/${name}`,
      )
  }
  throw new Error(`Failed to load catalog ${def.tagLabel}`)
}

export async function resolveOnlineEntryRules(
  entry: OnlineCatalogEntry,
  fetcher: FetchTextFn = browserFetchWithMirrors,
): Promise<OnlineCatalogEntry> {
  if (entry.rules.length > 0) return entry
  if (!entry.lazyCatalogId || !entry.lazyKind) return entry

  if (entry.lazyKind === 'metacubex_geosite') {
    const val = entry.geositeName || entry.name
    return {
      ...entry,
      rules: [
        { ruleType: 'GEOSITE', value: val, role: 'domain', noResolve: false },
      ],
    }
  }

  const def = INDEX_BY_ID[entry.lazyCatalogId]
  if (!def) {
    throw new Error('Unknown catalog')
  }

  const relPath =
    entry.lazyKind === 'blackmatrix7'
      ? `rule/Clash/${entry.name}/${entry.name}.yaml`
      : `data/${entry.name}`
  const urls = [
    `https://cdn.jsdelivr.net/gh/${def.owner}/${def.repo}@${def.branch}/${relPath}`,
    `https://raw.githubusercontent.com/${def.owner}/${def.repo}/${def.branch}/${relPath}`,
  ]
  const text = await fetcher(urls)

  if (entry.lazyKind === 'roscom_geosite') {
    const rules = parseV2flyDomainList(text)
    if (!rules.length) {
      throw new Error(`No rules found in list ${entry.name}`)
    }
    return { ...entry, rules }
  }

  const parsedEntries = parseOnlineRuleFile(text, {
    id: def.id,
    name: entry.name,
    sourceType: 'blackmatrix7',
    tagLabel: entry.tagLabel,
  })
  const rules = parsedEntries.flatMap((e) => e.rules).slice(0, 300)
  if (!rules.length) {
    throw new Error(`No entries found in rule ${entry.name}`)
  }
  return { ...entry, rules }
}

export function loadCustomSources(): CustomOnlineSource[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_SOURCES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as CustomOnlineSource[]) : []
  } catch {
    return []
  }
}

export function saveCustomSources(sources: CustomOnlineSource[]) {
  try {
    window.localStorage.setItem(CUSTOM_SOURCES_KEY, JSON.stringify(sources))
  } catch {
    // ignore storage failures
  }
}

export function loadCachedOnlineCatalog(): {
  items: OnlineCatalogEntry[]
  indexItems: OnlineCatalogEntry[]
  loadedAt: number | null
  isFresh: boolean
} {
  let items: OnlineCatalogEntry[] = []
  let indexItems: OnlineCatalogEntry[] = []
  let loadedAt: number | null = null
  let isFresh = false

  try {
    const raw = window.localStorage.getItem(CACHE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as {
        items?: OnlineCatalogEntry[]
        loadedAt?: number
      }
      if (Array.isArray(parsed.items)) {
        items = parsed.items
      }
      if (
        typeof parsed.loadedAt === 'number' &&
        Date.now() - parsed.loadedAt < ONLINE_TTL_MS
      ) {
        loadedAt = parsed.loadedAt
        isFresh = items.length > 0
      }
    }
  } catch {
    // ignore
  }

  try {
    const rawIdx = window.localStorage.getItem(INDEX_CACHE_KEY)
    if (rawIdx) {
      const parsedIdx = JSON.parse(rawIdx) as {
        items?: OnlineCatalogEntry[]
        loadedAt?: number
      }
      if (Array.isArray(parsedIdx.items)) {
        indexItems = parsedIdx.items
      }
      if (
        typeof parsedIdx.loadedAt === 'number' &&
        Date.now() - parsedIdx.loadedAt >= INDEX_TTL_MS
      ) {
        isFresh = false
      }
    }
  } catch {
    // ignore
  }

  return { items, indexItems, loadedAt, isFresh }
}

export async function syncOnlineCatalogs(
  fetcher: FetchTextFn = browserFetchWithMirrors,
): Promise<{
  items: OnlineCatalogEntry[]
  indexItems: OnlineCatalogEntry[]
  loadedAt: number
  okSources: number
  okCatalogs: number
}> {
  const customSources = loadCustomSources()
    .filter((s) => s.enabled && s.url.trim())
    .map((s) => ({
      id: s.id,
      name: s.name,
      sourceType: 'custom_url',
      tagLabel: s.name || 'Свой URL',
      urls: buildMirrorUrls(s.url),
    }))

  const allSources = [...BUILTIN_ONLINE_SOURCES, ...customSources]

  const [sourceResults, indexResults] = await Promise.all([
    Promise.all(
      allSources.map(async (src) => {
        try {
          const text = await fetcher(src.urls)
          return {
            ok: true as const,
            entries: parseOnlineRuleFile(text, src),
          }
        } catch {
          return { ok: false as const, entries: [] as OnlineCatalogEntry[] }
        }
      }),
    ),
    Promise.all(
      ONLINE_INDEX_CATALOGS.map(async (def) => {
        try {
          const paths = await fetchIndexPaths(def, fetcher)
          const entries = parseFlatTreeToIndexEntries(def, paths)
          return { ok: entries.length > 0, entries }
        } catch {
          return { ok: false, entries: [] as OnlineCatalogEntry[] }
        }
      }),
    ),
  ])

  const mergedItems: OnlineCatalogEntry[] = []
  const seenIds = new Set<string>()
  const groupByName = new Map<string, OnlineCatalogEntry>()
  let okSources = 0

  for (const res of sourceResults) {
    if (!res.ok) continue
    okSources += 1
    for (const entry of res.entries) {
      if (entry.isGroup) {
        const gKey = entry.name.toLowerCase()
        const existingGroup = groupByName.get(gKey)
        if (existingGroup) {
          const existingRuleSigs = new Set(
            existingGroup.rules.map(
              (r) => `${r.ruleType}:${r.value.toLowerCase()}`,
            ),
          )
          for (const rule of entry.rules) {
            const sig = `${rule.ruleType}:${rule.value.toLowerCase()}`
            if (!existingRuleSigs.has(sig)) {
              existingRuleSigs.add(sig)
              existingGroup.rules.push(rule)
            }
          }
          continue
        }
        const clone: OnlineCatalogEntry = {
          ...entry,
          rules: [...entry.rules],
        }
        groupByName.set(gKey, clone)
        if (seenIds.has(clone.id)) {
          clone.id = `${clone.id}_${mergedItems.length}`
        }
        seenIds.add(clone.id)
        mergedItems.push(clone)
      } else if (!seenIds.has(entry.id)) {
        seenIds.add(entry.id)
        mergedItems.push(entry)
      }
    }
  }

  const indexItems: OnlineCatalogEntry[] = []
  const seenIndexIds = new Set<string>()
  let okCatalogs = 0
  for (const res of indexResults) {
    if (!res.ok) continue
    okCatalogs += 1
    for (const entry of res.entries) {
      if (!seenIndexIds.has(entry.id)) {
        seenIndexIds.add(entry.id)
        indexItems.push(entry)
      }
    }
  }

  if (okSources === 0 && okCatalogs === 0) {
    throw new Error('Онлайн-источники недоступны')
  }

  const loadedAt = Date.now()
  try {
    if (mergedItems.length > 0) {
      window.localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ items: mergedItems, loadedAt }),
      )
    }
    if (indexItems.length > 0) {
      window.localStorage.setItem(
        INDEX_CACHE_KEY,
        JSON.stringify({ items: indexItems, loadedAt }),
      )
    }
  } catch {
    // ignore storage quota errors
  }

  return {
    items: mergedItems,
    indexItems,
    loadedAt,
    okSources,
    okCatalogs,
  }
}

export const OFFLINE_CATALOG_COUNT = OFFLINE_CATALOG.length
