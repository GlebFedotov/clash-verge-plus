import { describe, expect, it } from 'vitest'

import { buildCatalogCards } from './catalog-search'
import { OFFLINE_BY_ID } from './offline-catalog'
import { parseOnlineRuleFile } from './online-catalog'
import {
  GAMES_SYNTHETIC_GROUP,
  buildEffectiveRuleLines,
  buildFolderScanBlock,
  buildOfflineAppBlock,
  cleanProfileDisplayName,
  computeDiagnostics,
  createDefaultAppRoutingState,
  groupBlocksByEffectiveRoute,
  resolveBlockEffectiveTarget,
  resolveNewCardTarget,
  scoreCatalogQuery,
} from './rule-engine'

describe('app-routing rule engine', () => {
  it('keeps launcher and anticheat disabled by default and attaches them when enabled', () => {
    const state = createDefaultAppRoutingState()
    expect(state.settings.addLauncher).toBe(false)
    expect(state.settings.addAnticheat).toBe(false)

    const defaultBlock = buildOfflineAppBlock(
      OFFLINE_BY_ID.r6siege,
      'PROXY',
      state.settings,
      new Set(),
    )
    const defaultVals = defaultBlock.rules.map((r) => r.value)
    expect(defaultVals).toContain('RainbowSix.exe')
    expect(defaultVals).not.toContain('UbisoftConnect.exe')
    expect(defaultVals).not.toContain('BEService.exe')

    state.settings.addLauncher = true
    state.settings.addAnticheat = true
    const withShared = buildOfflineAppBlock(
      OFFLINE_BY_ID.r6siege,
      'PROXY',
      state.settings,
      new Set(),
    )

    const values = withShared.rules.map((r) => r.value)
    expect(values).toContain('RainbowSix.exe')
    expect(values).toContain('UbisoftConnect.exe')
    expect(values).toContain('BEService.exe')

    const issues = computeDiagnostics([withShared], [])
    expect(issues.some((i) => i.id === 'shared-launcher-or-anticheat')).toBe(
      true,
    )
  })

  it('uses GEOSITE fallback when profile lacks matching rule-provider', () => {
    const state = createDefaultAppRoutingState()
    const discordBlock = buildOfflineAppBlock(
      OFFLINE_BY_ID.discord_app,
      'PROXY',
      state.settings,
      new Set(),
    )
    state.prependBlocks = [discordBlock]

    const bundle = buildEffectiveRuleLines(state, new Set())
    expect(bundle.prependLines).toContain('GEOSITE,discord,PROXY')
    expect(bundle.prependLines).toContain('PROCESS-NAME,Discord.exe,PROXY')
    expect(
      bundle.prependLines.some((l) => l.startsWith('IP-CIDR,192.168.0.0/16')),
    ).toBe(true)
  })

  it('uses RULE-SET when profile defines matching rule-provider', () => {
    const state = createDefaultAppRoutingState()
    const discordBlock = buildOfflineAppBlock(
      OFFLINE_BY_ID.discord_app,
      'PROXY',
      state.settings,
      new Set(['discord', 'private-ips']),
    )
    state.prependBlocks = [discordBlock]

    const bundle = buildEffectiveRuleLines(
      state,
      new Set(['discord', 'private-ips']),
    )
    expect(bundle.prependLines).toContain('RULE-SET,discord,PROXY')
    expect(bundle.prependLines[0]).toBe(
      'RULE-SET,private-ips,DIRECT,no-resolve',
    )
  })

  it('detects and fixes domain rule placed below browser process', () => {
    const state = createDefaultAppRoutingState()
    const chrome = buildOfflineAppBlock(
      OFFLINE_BY_ID.chrome,
      'PROXY',
      state.settings,
      new Set(),
    )
    const youtube = buildOfflineAppBlock(
      OFFLINE_BY_ID.youtube_svc,
      'PROXY',
      state.settings,
      new Set(),
    )

    const issues = computeDiagnostics([chrome, youtube], [])
    expect(issues.some((i) => i.id === 'domain-below-browser')).toBe(true)

    const fixed = issues[0].fix([chrome, youtube], [])
    expect(fixed.prependBlocks[0].sourceId).toBe('youtube_svc')
  })

  it('parses grouped online YAML rules and plain TXT rules cleanly', () => {
    const yaml = `
payload:
  # Counter-Strike 2
  - PROCESS-NAME,cs2.exe
  # Discord
  - DOMAIN-SUFFIX,discord.com
`
    const parsed = parseOnlineRuleFile(yaml, {
      id: 'legiz_games',
      sourceType: 'legiz_games',
      tagLabel: 'legiz',
    })
    expect(parsed).toHaveLength(2)
    expect(parsed[0].name).toBe('Counter-Strike 2')
    expect(parsed[0].rules[0].value).toBe('cs2.exe')
    expect(parsed[1].name).toBe('Discord')

    const plainTxt = `
PROCESS-NAME,Code.exe
# Editors
PROCESS-NAME,sublime_text.exe
`
    const parsedTxt = parseOnlineRuleFile(plainTxt, {
      id: 'loyalsoldier_apps',
      sourceType: 'loyalsoldier_apps',
      tagLabel: 'Loyalsoldier',
    })
    expect(
      parsedTxt.some((e) => e.rules.some((r) => r.value === 'Code.exe')),
    ).toBe(true)
  })

  it('deduplicates Steam games and returns empty results for non-matching queries', () => {
    const scanResult = {
      platform: 'windows',
      executables: [],
      runningNames: [],
      games: [
        {
          id: 'steam_365670',
          name: 'Blender',
          source: 'steam',
          steamAppId: '365670',
          installDir:
            'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Blender',
          executables: ['python.exe', 'blender-launcher.exe', 'blender.exe'],
        },
        {
          id: 'steam_365670',
          name: 'Blender',
          source: 'steam',
          steamAppId: '365670',
          installDir:
            'c:\\program files (x86)\\steam\\steamapps\\common\\Blender',
          executables: ['python.exe', 'blender-launcher.exe', 'blender.exe'],
        },
        {
          id: 'steam_753640',
          name: 'Outer Wilds',
          source: 'steam',
          steamAppId: '753640',
          installDir: 'D:\\SteamLibrary\\steamapps\\common\\Outer Wilds',
          executables: ['OuterWilds.exe'],
        },
      ],
    }

    const allCards = buildCatalogCards({
      scanResult,
      onlineItems: [],
      indexItems: [],
      prependBlocks: [],
      searchText: '',
      activeCategory: 'all',
    })

    const blenderCards = allCards.filter((c) => c.name === 'Blender')
    expect(blenderCards).toHaveLength(1)
    expect(blenderCards[0].installed).toBe(true)

    const junkSearch = buildCatalogCards({
      scanResult,
      onlineItems: [],
      indexItems: [],
      prependBlocks: [],
      searchText: 'wadwadwad',
      activeCategory: 'all',
    })
    expect(junkSearch).toHaveLength(0)
  })

  it('searches past 200 online entries and includes index catalog entries', () => {
    const onlineItems = Array.from({ length: 260 }, (_, idx) => ({
      id: `online_${idx}`,
      name: idx === 255 ? 'Peak Game' : `FillerGame ${idx}`,
      category: 'game' as const,
      sourceType: 'legiz_games',
      tagLabel: 'legiz',
      isGroup: true,
      rules: [
        {
          ruleType: 'PROCESS-NAME',
          value: idx === 255 ? 'Peak.exe' : `filler${idx}.exe`,
          role: 'game',
          noResolve: false,
        },
      ],
    }))

    const found = buildCatalogCards({
      scanResult: null,
      onlineItems,
      indexItems: [],
      prependBlocks: [],
      searchText: 'Peak',
      activeCategory: 'all',
    })

    expect(found.some((c) => c.name === 'Peak Game')).toBe(true)
  })

  it('builds folder scan blocks with anticheat processes and cleans profile display names', () => {
    const blk = buildFolderScanBlock({
      blockName: 'Test Game',
      folderRegex: '(?i)[\\\\/]Test Game[\\\\/]',
      mode: 'path',
      selectedExes: ['TestGame.exe'],
      selectedAnticheats: ['battleye'],
      target: 'PROXY',
    })

    expect(blk.rules.map((r) => r.ruleType)).toContain('PROCESS-PATH-REGEX')
    expect(blk.rules.map((r) => r.value)).toContain('BEService.exe')
    expect(cleanProfileDisplayName('\\"Glebowski\\"')).toBe('Glebowski')
    expect(
      scoreCatalogQuery('counter-strike 2 cs2', 'counter-strike 2', 'cs2'),
    ).toBeGreaterThan(0)
  })

  it('routes custom-folder and catalog games to DIRECT only when games bypass is active', () => {
    const state = createDefaultAppRoutingState()
    state.settings.listAction = 'proxy'
    state.settings.defaultTarget = '🛡️ VPN'
    state.settings.restMode = 'groups_direct'
    state.settings.restDirectGroups = ['🎮 Игры']
    state.settings.customGameFolders = ['D:\\Repacks']
    state.prependBlocks = [
      buildOfflineAppBlock(
        OFFLINE_BY_ID.r6siege,
        '🎮 Игры',
        state.settings,
        new Set(),
      ),
    ]

    const bundle = buildEffectiveRuleLines(
      state,
      new Set(),
      [
        {
          id: 'reg_tarkov',
          name: 'Escape from Tarkov',
          source: 'registry',
          steamAppId: null,
          installDir: 'D:\\Custom\\EscapeFromTarkov',
          executables: ['EscapeFromTarkov.exe'],
        },
        {
          id: 'ubisoft_r6',
          name: 'Rainbow Six Siege',
          source: 'ubisoft',
          steamAppId: null,
          installDir: 'D:\\Custom\\R6Siege',
          executables: ['RainbowSix.exe'],
        },
        {
          id: 'steam_730',
          name: 'Counter-Strike 2',
          source: 'steam',
          steamAppId: '730',
          installDir: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\cs2',
          executables: ['cs2.exe'],
        },
      ],
      {
        mainGroup: '🛡️ VPN',
        profileMatchTarget: '🛡️ VPN',
        gamesGroup: '🎮 Игры',
        hasDedicatedGamesGroup: true,
      },
    )

    expect(
      bundle.prependLines.some(
        (l) =>
          l.startsWith('PROCESS-PATH-REGEX,') &&
          l.includes('EscapeFromTarkov') &&
          l.endsWith(',DIRECT'),
      ),
    ).toBe(true)

    expect(
      bundle.prependLines.some(
        (l) =>
          l.startsWith('PROCESS-PATH-REGEX,') &&
          l.includes('Repacks') &&
          l.endsWith(',DIRECT'),
      ),
    ).toBe(true)

    // Already covered by explicit override block (RainbowSix.exe) -> must not be duplicated in catch-all tail
    expect(
      bundle.prependLines.some(
        (l) => l.includes('R6Siege') && l.endsWith(',DIRECT'),
      ),
    ).toBe(false)

    // Standard steamapps\common path shouldn't be duplicated as a custom path rule
    expect(
      bundle.prependLines.some(
        (l) =>
          l.includes('steamapps[\\\\/]common[\\\\/]cs2') &&
          l.endsWith(',DIRECT'),
      ),
    ).toBe(false)

    expect(bundle.prependLines).toContain(
      'DOMAIN-SUFFIX,steamcontent.com,DIRECT',
    )
    expect(bundle.appendLines).toContain('MATCH,🛡️ VPN')

    const tailProcRule = bundle.prependLines.find(
      (l) => l.startsWith('PROCESS-NAME-REGEX,') && l.endsWith(',DIRECT'),
    )
    expect(tailProcRule).toBeDefined()
    expect(tailProcRule).toContain('GenshinImpact\\.exe')
    expect(tailProcRule).toContain('.*-Win64-Shipping\\.exe')
    expect(tailProcRule).not.toContain('javaw\\.exe')
    expect(tailProcRule).not.toMatch(/[|^(]Launcher\\\.exe[|$)]/)
    expect(tailProcRule).not.toContain('RainbowSix\\.exe')

    // General whitelist mode ends with MATCH,DIRECT and skips redundant game folder catch-all
    state.settings.restMode = 'all_direct'
    state.settings.restDirectGroups = []
    const wlBundle = buildEffectiveRuleLines(state, new Set(), [], {
      mainGroup: '🛡️ VPN',
      profileMatchTarget: '🛡️ VPN',
      gamesGroup: '🎮 Игры',
      hasDedicatedGamesGroup: true,
    })
    expect(wlBundle.appendLines).toContain('MATCH,DIRECT')
    expect(
      wlBundle.prependLines.some((l) =>
        l.startsWith('RULE-SET,wls-games-direct,'),
      ),
    ).toBe(false)
  })

  it('handles ignore mode, paused blocks, inheritance, smart game target and route grouping', () => {
    const state = createDefaultAppRoutingState()
    state.settings.listAction = 'proxy'
    state.settings.defaultTarget = '🛡️ VPN'
    state.settings.restMode = 'groups_direct'
    state.settings.restDirectGroups = ['🎮 Игры', '🤖 Нейронки']

    // Smart target for newly added game -> 🎮 Игры, for app -> '' (inherit)
    expect(
      resolveNewCardTarget({
        cardCategory: 'game',
        settings: state.settings,
        gamesGroup: '🎮 Игры',
        hasDedicatedGamesGroup: true,
        fallbackProxyGroup: '🛡️ VPN',
      }),
    ).toBe('🎮 Игры')
    expect(
      resolveNewCardTarget({
        cardCategory: 'app',
        settings: state.settings,
        gamesGroup: '🎮 Игры',
        hasDedicatedGamesGroup: true,
        fallbackProxyGroup: '🛡️ VPN',
      }),
    ).toBe('')

    const tg = buildOfflineAppBlock(
      OFFLINE_BY_ID.telegram_app,
      '',
      state.settings,
      new Set(),
    )
    const r6 = buildOfflineAppBlock(
      OFFLINE_BY_ID.r6siege,
      '🎮 Игры',
      state.settings,
      new Set(),
    )
    const pausedBlock = {
      ...buildOfflineAppBlock(
        OFFLINE_BY_ID.cs2,
        '🎮 Игры',
        state.settings,
        new Set(),
      ),
      paused: true,
    }
    state.prependBlocks = [tg, r6, pausedBlock]

    // Inheriting block resolves dynamically when listAction switches between proxy and direct
    expect(resolveBlockEffectiveTarget(tg, state.settings, '🛡️ VPN')).toBe(
      '🛡️ VPN',
    )
    const sections = groupBlocksByEffectiveRoute(
      state.prependBlocks,
      state.settings,
      '🛡️ VPN',
    )
    expect(sections).toHaveLength(2)
    expect(sections[0].effectiveTarget).toBe('🛡️ VPN')
    expect(sections[1].effectiveTarget).toBe('🎮 Игры')
    expect(sections[1].blocks).toHaveLength(2)
    expect(sections[1].allPaused).toBe(false)

    // Paused block is skipped in effective rules
    const activeBundle = buildEffectiveRuleLines(state, new Set(), [], {
      mainGroup: '🛡️ VPN',
      gamesGroup: '🎮 Игры',
      hasDedicatedGamesGroup: true,
    })
    expect(
      activeBundle.prependLines.some((l) =>
        l.includes('RainbowSix.exe,🎮 Игры'),
      ),
    ).toBe(true)
    expect(
      activeBundle.prependLines.some((l) => l.includes('cs2.exe,🎮 Игры')),
    ).toBe(false)

    // Switching listAction to 'direct' flips inheriting Telegram to DIRECT automatically
    state.settings.listAction = 'direct'
    state.settings.restDirectGroups = [GAMES_SYNTHETIC_GROUP]
    expect(resolveBlockEffectiveTarget(tg, state.settings, '🛡️ VPN')).toBe(
      'DIRECT',
    )

    // Ignore mode emits zero rules and zero diagnostics
    state.settings.listAction = 'ignore'
    const ignored = buildEffectiveRuleLines(state, new Set())
    expect(ignored.totalRuleCount).toBe(0)
    expect(
      computeDiagnostics(state.prependBlocks, [], undefined, {
        settings: state.settings,
        fallbackProxyGroup: '🛡️ VPN',
      }),
    ).toHaveLength(0)
  })
})
