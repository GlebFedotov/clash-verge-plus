import type { AppRoutingBlock } from '@/services/cmds'

export type CatalogCategory =
  | 'all'
  | 'installed'
  | 'game'
  | 'launcher'
  | 'anticheat'
  | 'app'
  | 'ai'
  | 'geosite'
  | 'online'

export type SimpleIconSpec = {
  slug: string
  color?: string
}

export type MediaHintSpec = {
  steamAppId?: number
  simpleIcon?: SimpleIconSpec
  domain?: string
  ddgDomain?: string
}

export type MediaUrlsResult = {
  urls: string[]
  isCover: boolean
}

type OfflineRuleSpec = {
  ruleType: string
  value: string
  role: string
  noResolve?: boolean
  fallbackRuleType?: string
  fallbackValue?: string
}

export type OfflineCatalogItem = MediaHintSpec & {
  id: string
  category: 'game' | 'launcher' | 'anticheat' | 'app' | 'ai'
  name: string
  aliases: string[]
  processes?: string[]
  pathRegex?: string
  launcherId?: string
  anticheatId?: string
  rules?: OfflineRuleSpec[]
}

export type OnlineRuleSpec = {
  ruleType: string
  value: string
  role: string
  noResolve: boolean
  note?: string
}

export type OnlineCatalogEntry = {
  id: string
  name: string
  category: 'game' | 'app' | 'ai' | 'geosite'
  sourceType: string
  tagLabel: string
  isGroup: boolean
  rules: OnlineRuleSpec[]
  lazyCatalogId?: string
  lazyKind?: 'blackmatrix7' | 'metacubex_geosite' | 'roscom_geosite'
  geositeName?: string
  sourceUrl?: string
}

export type CustomOnlineSource = {
  id: string
  name: string
  url: string
  enabled: boolean
}

export type DiagnosticIssue = {
  id: string
  text: string
  fixLabel: string
  fix: (
    prependBlocks: AppRoutingBlock[],
    appendBlocks: AppRoutingBlock[],
  ) => {
    prependBlocks: AppRoutingBlock[]
    appendBlocks: AppRoutingBlock[]
  }
}

export type EffectiveRulesBundle = {
  prependLines: string[]
  appendLines: string[]
  systemRuleCount: number
  userRuleCount: number
  totalRuleCount: number
}
