import {
  EXTRA_MEDIA_HINTS,
  OFFLINE_BY_ID,
  OFFLINE_CATALOG,
} from './offline-catalog'
import type { MediaHintSpec, MediaUrlsResult } from './types'

export function buildMediaUrls(
  spec: MediaHintSpec | undefined | null,
): MediaUrlsResult | null {
  if (!spec) return null
  const urls: string[] = []
  let isCover = false

  if (spec.steamAppId) {
    isCover = true
    urls.push(
      `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${spec.steamAppId}/library_600x900.jpg`,
      `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${spec.steamAppId}/capsule_231x87.jpg`,
    )
  }
  if (spec.simpleIcon) {
    const hex = spec.simpleIcon.color ? `/${spec.simpleIcon.color}` : ''
    urls.push(
      `https://cdn.simpleicons.org/${encodeURIComponent(spec.simpleIcon.slug)}${hex}`,
    )
  }
  if (spec.ddgDomain) {
    urls.push(
      `https://icons.duckduckgo.com/ip3/${encodeURIComponent(spec.ddgDomain)}.ico`,
    )
  }
  if (spec.domain) {
    urls.push(
      `https://www.google.com/s2/favicons?domain=${encodeURIComponent(spec.domain)}&sz=64`,
      `https://icons.duckduckgo.com/ip3/${encodeURIComponent(spec.domain)}.ico`,
    )
  }

  return urls.length > 0 ? { urls, isCover } : null
}

export function resolveMediaForHint(
  name: string,
  extraTokens: readonly string[] = [],
  steamAppId?: number,
): MediaUrlsResult | null {
  if (steamAppId) {
    const bySteam = OFFLINE_CATALOG.find((it) => it.steamAppId === steamAppId)
    if (bySteam) {
      return buildMediaUrls(bySteam)
    }
    return buildMediaUrls({ steamAppId })
  }

  const cleanName = name.trim().toLowerCase()
  const combined = [name, ...extraTokens]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  if (cleanName) {
    const offDirect = OFFLINE_CATALOG.find(
      (it) => it.name.toLowerCase() === cleanName,
    )
    if (offDirect) {
      const m = buildMediaUrls(offDirect)
      if (m) return m
    }
  }

  for (const rawToken of extraTokens) {
    const token = rawToken.trim().toLowerCase()
    if (!token) continue
    const byProc = OFFLINE_CATALOG.find(
      (it) =>
        (it.processes ?? []).some((p) => p.toLowerCase() === token) ||
        (it.rules ?? []).some((r) => r.value.toLowerCase() === token),
    )
    if (byProc) {
      const m = buildMediaUrls(byProc)
      if (m) return m
    }
  }

  if (cleanName && cleanName.length >= 3) {
    for (const it of OFFLINE_CATALOG) {
      const itLower = it.name.toLowerCase()
      if (itLower.includes(cleanName) || cleanName.includes(itLower)) {
        const m = buildMediaUrls(it)
        if (m) return m
      }
    }
  }

  for (const hint of EXTRA_MEDIA_HINTS) {
    if (hint.rx.test(combined)) {
      const m = buildMediaUrls(hint)
      if (m) return m
    }
  }

  const domainToken = extraTokens.find((token) => {
    const t = token.trim()
    return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(t) && !/\.exe$/i.test(t)
  })
  if (domainToken) {
    return buildMediaUrls({ domain: domainToken.trim() })
  }

  return null
}

export function resolveBlockMedia(
  sourceId: string,
  name: string,
  ruleValues: readonly string[],
): MediaUrlsResult | null {
  if (sourceId && OFFLINE_BY_ID[sourceId]) {
    const direct = buildMediaUrls(OFFLINE_BY_ID[sourceId])
    if (direct) return direct
  }
  const steamMatch = /^steam_(\d+)$/i.exec(sourceId)
  const steamAppId = steamMatch ? Number(steamMatch[1]) : undefined
  return resolveMediaForHint(name, ruleValues, steamAppId)
}
