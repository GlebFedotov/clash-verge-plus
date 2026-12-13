use std::collections::{HashMap, HashSet};

use anyhow::Result;
use serde::{Deserialize, Serialize};
use serde_yaml_ng::{Mapping, Sequence, Value};

use crate::cmd::app_routing::{
    AppRoutingBlock, AppRoutingRule, AppRoutingSettings, AppRoutingState, collect_unique_dirs, read_state_file,
    scan_game_install_dirs_fast_async,
};
use crate::config::{Config, read_profile_item_file};
use crate::core::handle::Handle;
use clash_verge_config_render::{ChainType, SeqMap};

use super::chain::load_chain_item;

const LEGACY_MODE_GROUPS: &[&str] = &["🔀 Режим общего VPN", "🎮 Режим игр"];
pub const GAMES_SYNTHETIC_GROUP: &str = "__games__";

const WLS_GAMES_PROVIDER: &str = "wls-games-direct";
const WLS_TORRENTS_PROVIDER: &str = "wls-torrents";
const WLS_GAMES_URL: &str = "https://cdn.jsdelivr.net/gh/legiz-ru/mihomo-rule-sets@main/other/games-direct.yaml";
const WLS_TORRENTS_URL: &str = "https://cdn.jsdelivr.net/gh/legiz-ru/mihomo-rule-sets@main/other/torrent-clients.yaml";

const STANDARD_GAME_PATH_SEGMENTS_REGEX: &str = r"(?i)[\\/](steamapps[\\/]common|SteamLibrary|Epic Games|Ubisoft Game Launcher[\\/]games|EA Games|Electronic Arts|Origin Games|Riot Games|Blizzard|XboxGames|ModifiableWindowsApps|GOG Galaxy[\\/]Games|GOG Games|Rockstar Games|Battlestate Games|Zenimax Online|Guild Wars 2|HoYoPlay|Lesta|Wargaming\.net|VKPlay|VK Play|GamesMailRu|Roblox|WarThunder|PrismLauncher|Modrinth|CurseForge|\.minecraft|Minecraft Launcher|Games|Game|Игры|My Games|MyGames|Repacks)[\\/]";

const BROWSER_EXES: &[&str] = &[
    "chrome.exe",
    "msedge.exe",
    "msedgewebview2.exe",
    "firefox.exe",
    "opera.exe",
    "browser.exe",
    "brave.exe",
    "vivaldi.exe",
    "arc.exe",
    "zen.exe",
    "waterfox.exe",
    "librewolf.exe",
    "floorp.exe",
    "thorium.exe",
    "chromium.exe",
];

/// Compact always-on catch-all for Unreal Engine packaged games and anti-cheats (Layer 2).
/// Used alongside the online `games-direct` rule-provider so the Rules view stays clean and concise.
const CORE_GAME_AND_ANTICHEAT_EXES: &[&str] = &[
    // Unreal Engine 4/5 packaged game shipping binaries (catches hundreds of UE games anywhere on disk)
    r".*-Win64-Shipping\.exe",
    r".*-WinGDK-Shipping\.exe",
    // Anti-cheats & protected launch wrappers
    r"start_protected_game\.exe",
    r"EasyAntiCheat.*\.exe",
    r"BEService.*\.exe",
    r"vgc\.exe",
    r"vgtray\.exe",
    r"vgm\.exe",
    r"faceitclient\.exe",
    r"FACEITService\.exe",
    r"PnkBstr.*\.exe",
    r"EAAntiCheat.*\.exe",
    r"GameMon\.des",
    r"GameMon64\.des",
    r"SGuard64\.exe",
    r"SGuardSvc64\.exe",
];

/// Extended offline zero-internet fallback for game binaries (only added when the online `games-direct`
/// rule-provider is disabled or unavailable).
const OFFLINE_EXTRA_GAME_EXES: &[&str] = &[
    // Popular games
    r"RainbowSix.*\.exe",
    r"TheDivision2\.exe",
    r"TheDivision2Launcher\.exe",
    r"Gw2-64\.exe",
    r"eso64\.exe",
    r"ZenimaxOnlineStudios\.exe",
    r"r5apex\.exe",
    r"r5apex_dx12\.exe",
    r"ApexLauncher\.exe",
    r"Overwatch\.exe",
    r"RocketLeague\.exe",
    r"helldivers2\.exe",
    r"RDR2\.exe",
    r"PlayRDR2\.exe",
    r"bf4\.exe",
    r"bf4_x86\.exe",
    r"BF2042\.exe",
    r"bf1\.exe",
    r"bfv\.exe",
    r"VALORANT\.exe",
    r"cs2\.exe",
    r"dota2\.exe",
    r"LeagueClient\.exe",
    r"LeagueClientUx\.exe",
    r"League of Legends\.exe",
    r"EscapeFromTarkov\.exe",
    r"EscapeFromTarkov_BE\.exe",
    r"EscapeFromTarkovArena\.exe",
    r"EscapeFromTarkovArena_BE\.exe",
    r"eldenring\.exe",
    r"Cyberpunk2077\.exe",
    r"REDprelauncher\.exe",
    r"bg3\.exe",
    r"bg3_dx11\.exe",
    r"LariLauncher\.exe",
    r"GTA5\.exe",
    r"GTA5_Enhanced\.exe",
    r"PlayGTAV\.exe",
    r"FiveM\.exe",
    r"altv\.exe",
    r"altv-webengine\.exe",
    r"Minecraft\.Windows\.exe",
    r"Minecraft\.exe",
    r"GenshinImpact\.exe",
    r"YuanShen\.exe",
    r"StarRail\.exe",
    r"ZenlessZoneZero\.exe",
    r"Warframe\.x64\.exe",
    r"destiny2\.exe",
    r"Borderlands3\.exe",
    r"DayZ_x64\.exe",
    r"DayZ_BE\.exe",
    r"DayZLauncher\.exe",
    r"Wow\.exe",
    r"WowClassic\.exe",
    r"RustClient\.exe",
    r"Rust\.exe",
    r"DeadByDaylight.*\.exe",
    r"Warhammer 40000 Space Marine 2 - Retail\.exe",
    r"TL\.exe",
    r"Albion-Online\.exe",
    r"Albion-Online_BE\.exe",
    r"PathOfExile\.exe",
    r"PathOfExileSteam\.exe",
    r"PathOfExile_x64\.exe",
    r"REPO\.exe",
    r"VampireSurvivors\.exe",
    r"FalloutNV\.exe",
    r"FalloutNVLauncher\.exe",
    r"TslGame\.exe",
    r"TslGame_BE\.exe",
    r"TslGame_ZK\.exe",
    r"ExecPubg\.exe",
    r"cod\.exe",
    r"cod22-cod\.exe",
    r"sp24-cod\.exe",
    r"FortniteLauncher\.exe",
    r"HuntGame\.exe",
    r"SoTGame\.exe",
    r"MonsterHunterWilds\.exe",
    r"Discovery\.exe",
    r"Discovery-e\.exe",
    r"Discovery-d\.exe",
    r"MarvelRivals_Launcher\.exe",
    r"deadlock\.exe",
    r"project8\.exe",
    r"aces\.exe",
    r"WorldOfTanks\.exe",
    r"WorldOfWarships.*\.exe",
    r"Diablo IV\.exe",
    r"RobloxPlayerBeta\.exe",
    r"RobloxStudioBeta\.exe",
    r"PioneerGame\.exe",
    r"Lethal Company\.exe",
    r"ForzaHorizon5\.exe",
    r"nightreign\.exe",
    r"Stalker2\.exe",
    r"delta_force_launcher\.exe",
    r"KingdomCome\.exe",
    r"SplitFiction\.exe",
    r"Expedition33_Steam\.exe",
    r"UAGame\.exe",
    r"ABLauncher\.exe",
    r"Phasmophobia\.exe",
    r"Among Us\.exe",
    r"tf\.exe",
    r"tf_win64\.exe",
    r"hl2\.exe",
    r"eurotrucks2\.exe",
    r"amtrucks\.exe",
    r"Wuthering Waves\.exe",
    r"KRWebView\.exe",
    r"osu!\.exe",
    r"Hearthstone\.exe",
    r"SC2_x64\.exe",
    r"HeroesOfTheStorm_x64\.exe",
    r"FC24\.exe",
    r"FC25\.exe",
    r"FC26\.exe",
    r"PEAK\.exe",
    r"PartyAnimals\.exe",
    r"Content Warning\.exe",
    r"FragPunk\.exe",
    r"BattleBit\.exe",
    r"SquadGame\.exe",
    r"HogwartsLegacy\.exe",
    r"HaloInfinite\.exe",
    r"enlisted\.exe",
    r"Crossout\.exe",
];

/// Game store launchers (Layer 4 — below independent service domains so embedded YouTube/web content works,
/// but above QUIC-drop, subscription main rules, and MATCH).
const FALLBACK_LAUNCHER_EXES: &[&str] = &[
    r"steam\.exe",
    r"steamwebhelper\.exe",
    r"steamservice\.exe",
    r"EpicGamesLauncher\.exe",
    r"EpicWebHelper\.exe",
    r"UbisoftConnect\.exe",
    r"UbisoftGameLauncher\.exe",
    r"UplayWebCore\.exe",
    r"upc\.exe",
    r"EADesktop\.exe",
    r"EABackgroundService\.exe",
    r"EALaunchHelper\.exe",
    r"Battle\.net\.exe",
    r"Agent\.exe",
    r"RiotClientServices\.exe",
    r"RiotClientUx\.exe",
    r"RiotClientCrashHandler\.exe",
    r"GalaxyClient\.exe",
    r"GalaxyClientService\.exe",
    r"RockstarService\.exe",
    r"SocialClubHelper\.exe",
    r"BsgLauncher\.exe",
    r"HYP\.exe",
    r"HYPHelper\.exe",
    r"HYUpdater\.exe",
    r"XboxApp\.exe",
    r"XboxPcApp\.exe",
    r"GamingServices\.exe",
    r"wgc\.exe",
    r"lgc\.exe",
    r"GameCenter\.exe",
];

const GAME_FAKE_IP_FILTERS: &[&str] = &[
    "+.lan",
    "+.local",
    "+.stun.*.*",
    "+.stun.*.*.*",
    "+.stun.*.*.*.*",
    "time.*.com",
    "time.*.gov",
    "time.*.apple.com",
    "ntp.*.com",
    "+.msftconnecttest.com",
    "+.msftncsi.com",
    "lancache.steamcontent.com",
    "+.steamcontent.com",
    "steam-chat.com",
    "+.xboxlive.com",
    "xbox.*.microsoft.com",
    "+.battlenet.com.cn",
    "+.battle.net",
    "+.nintendo.net",
    "+.srv.nintendo.net",
    "+.playstation.net",
    "+.stun.playstation.net",
];

const BUILTIN_POLICIES: &[&str] = &["DIRECT", "REJECT", "REJECT-DROP", "PASS", "PASS-RULE"];

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfileRoutingTopology {
    pub profile_uid: String,
    pub profile_name: String,
    pub main_group: String,
    pub profile_match_target: String,
    pub games_group: String,
    pub has_dedicated_games_group: bool,
    pub detected_services: Vec<String>,
    pub rule_groups: Vec<String>,
    pub selectable_groups: Vec<String>,
    pub has_private_ips_provider: bool,
    pub live_main_node: Option<String>,
    pub live_games_node: Option<String>,
    pub live_group_nodes: HashMap<String, String>,
    pub live_direct_groups: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct PreviewOutcome {
    pub yaml: String,
    pub rule_lines: Vec<String>,
    pub user_rule_count: usize,
    pub system_rule_count: usize,
    pub total_rule_count: usize,
    pub topology: ProfileRoutingTopology,
}

#[derive(Debug, Clone)]
struct ParsedRule<'a> {
    rule_type: String,
    value: &'a str,
    target: &'a str,
    modifiers: Vec<&'a str>,
}

fn parse_rule_str(raw: &str) -> Option<ParsedRule<'_>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return None;
    }
    let (first, rest) = trimmed.split_once(',')?;
    let rule_type = first.trim().to_ascii_uppercase();
    if rule_type == "MATCH" {
        let target = rest.split(',').next()?.trim();
        return Some(ParsedRule {
            rule_type,
            value: "",
            target,
            modifiers: Vec::new(),
        });
    }

    let mut before_mod = rest;
    let mut modifiers = Vec::new();
    while let Some((head, tail)) = before_mod.rsplit_once(',') {
        let t = tail.trim();
        if matches!(t.to_ascii_lowercase().as_str(), "no-resolve" | "src") {
            modifiers.push(t);
            before_mod = head;
        } else {
            break;
        }
    }
    modifiers.reverse();

    let (value, target) = before_mod.rsplit_once(',')?;
    Some(ParsedRule {
        rule_type,
        value: value.trim(),
        target: target.trim(),
        modifiers,
    })
}

fn rebuild_rule(rule_type: &str, value: &str, new_target: &str, modifiers: &[&str]) -> String {
    if modifiers.is_empty() {
        format!("{rule_type},{value},{new_target}")
    } else {
        format!("{rule_type},{value},{new_target},{}", modifiers.join(","))
    }
}

fn format_user_rule(rule: &AppRoutingRule, target_override: Option<&str>) -> String {
    let rule_type = rule.rule_type.trim().to_ascii_uppercase();
    let target = target_override.unwrap_or(rule.target.as_str()).trim();
    let target = if target.is_empty() { "DIRECT" } else { target };
    if rule_type == "MATCH" {
        return format!("MATCH,{target}");
    }
    let val = rule.value.trim();
    let needs_no_resolve = rule.no_resolve
        && matches!(
            rule_type.as_str(),
            "IP-CIDR" | "IP-CIDR6" | "RULE-SET" | "GEOIP" | "IP-ASN"
        );
    if needs_no_resolve {
        format!("{rule_type},{val},{target},no-resolve")
    } else {
        format!("{rule_type},{val},{target}")
    }
}

fn is_process_rule_type(rule_type: &str) -> bool {
    matches!(
        rule_type,
        "PROCESS-NAME" | "PROCESS-NAME-REGEX" | "PROCESS-PATH" | "PROCESS-PATH-REGEX"
    )
}

fn is_browser_process_rule(rule_type: &str, value: &str) -> bool {
    let val_trimmed = value.trim();
    if rule_type == "PROCESS-NAME" {
        return BROWSER_EXES.iter().any(|b| b.eq_ignore_ascii_case(val_trimmed));
    }
    if rule_type == "PROCESS-PATH" {
        let file_name = val_trimmed.rsplit(['\\', '/']).next().unwrap_or(val_trimmed);
        return BROWSER_EXES.iter().any(|b| b.eq_ignore_ascii_case(file_name));
    }
    false
}

fn is_builtin_policy(name: &str) -> bool {
    BUILTIN_POLICIES.iter().any(|p| p.eq_ignore_ascii_case(name))
}

fn is_legacy_mode_group(name: &str) -> bool {
    LEGACY_MODE_GROUPS.contains(&name)
}

fn looks_like_games_group_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.contains("игр") || lower.contains("game") || name.contains("🎮")
}

pub fn should_scan_game_dirs(state: &AppRoutingState, topo: Option<&ProfileRoutingTopology>) -> bool {
    if state.settings.list_action == "ignore" || state.settings.rest_mode != "groups_direct" {
        return false;
    }
    state.settings.rest_direct_groups.iter().any(|raw| {
        let g = raw.trim();
        g == GAMES_SYNTHETIC_GROUP
            || looks_like_games_group_name(g)
            || (!state.settings.games_group.trim().is_empty() && g == state.settings.games_group.trim())
            || topo.is_some_and(|t| t.has_dedicated_games_group && t.games_group == g)
    })
}

fn is_known_game_ruleset(val_lower: &str) -> bool {
    matches!(
        val_lower,
        "games"
            | "category-games"
            | "category-games-!cn"
            | "category-game-platforms-download"
            | "steam"
            | "epicgames"
            | "origin"
            | "ea"
            | "riot"
            | "blizzard"
            | "battlenet"
            | "ubisoft"
            | "rockstar"
            | "gog"
            | "escapefromtarkov"
            | "faceit"
            | "roblox"
            | "minecraft"
            | "mihoyo"
            | "hoyoverse"
            | "valorant"
            | "leagueoflegends"
            | "supercell"
            | "xbox"
            | "playstation"
            | "nintendo"
            | "wargaming"
    )
}

fn resolve_alias<'a>(mut name: &'a str, alias_map: &'a HashMap<String, String>) -> &'a str {
    for _ in 0..6 {
        if let Some(next) = alias_map.get(name) {
            if next == name {
                break;
            }
            name = next.as_str();
        } else {
            break;
        }
    }
    name
}

fn build_alias_map(config: &Mapping) -> HashMap<String, String> {
    let mut alias_map = HashMap::<String, String>::new();
    let Some(Value::Sequence(groups)) = config.get("proxy-groups") else {
        return alias_map;
    };
    for group in groups {
        let Some(map) = group.as_mapping() else {
            continue;
        };
        let Some(name) = map.get("name").and_then(Value::as_str).map(str::trim) else {
            continue;
        };
        let hidden = map.get("hidden").and_then(Value::as_bool).unwrap_or(false);
        let include_all = map.get("include-all").and_then(Value::as_bool).unwrap_or(false)
            || map
                .get("include-all-providers")
                .and_then(Value::as_bool)
                .unwrap_or(false);
        let has_use = map
            .get("use")
            .and_then(Value::as_sequence)
            .is_some_and(|s| !s.is_empty());
        if !include_all
            && !has_use
            && let Some(Value::Sequence(proxies)) = map.get("proxies")
            && proxies.len() == 1
            && let Some(single) = proxies[0].as_str()
        {
            let target = single.trim();
            // Treat hidden single-target wrappers, `PROXY` alias, and any pure `[DIRECT]` wrapper as aliases.
            if hidden || name.eq_ignore_ascii_case("PROXY") || target.eq_ignore_ascii_case("DIRECT") {
                alias_map.insert(name.to_owned(), target.to_owned());
            }
        }
    }
    alias_map
}

fn collect_all_valid_targets(config: &Mapping) -> HashSet<String> {
    let mut targets = HashSet::new();
    if let Some(Value::Sequence(groups)) = config.get("proxy-groups") {
        for g in groups {
            if let Some(name) = g.get("name").and_then(Value::as_str).map(str::trim)
                && !name.is_empty()
                && !is_legacy_mode_group(name)
            {
                targets.insert(name.to_owned());
            }
        }
    }
    if let Some(Value::Sequence(proxies)) = config.get("proxies") {
        for p in proxies {
            if let Some(name) = p.get("name").and_then(Value::as_str).map(str::trim)
                && !name.is_empty()
            {
                targets.insert(name.to_owned());
            }
        }
    }
    targets
}

pub fn resolve_topology(config: &Mapping, settings: &AppRoutingSettings) -> ProfileRoutingTopology {
    let mut all_groups = HashSet::<String>::new();
    let mut selectable_groups = Vec::<String>::new();
    let mut select_candidates = Vec::<String>::new();
    let alias_map = build_alias_map(config);

    if let Some(Value::Sequence(groups)) = config.get("proxy-groups") {
        for group in groups {
            let Some(map) = group.as_mapping() else {
                continue;
            };
            let Some(name) = map.get("name").and_then(Value::as_str).map(str::trim) else {
                continue;
            };
            if name.is_empty() || is_legacy_mode_group(name) {
                continue;
            }
            all_groups.insert(name.to_owned());

            let hidden = map.get("hidden").and_then(Value::as_bool).unwrap_or(false);
            let group_type = map
                .get("type")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_ascii_lowercase();

            if !hidden && name != "GLOBAL" {
                selectable_groups.push(name.to_owned());
                if group_type == "select" || group_type == "selector" {
                    select_candidates.push(name.to_owned());
                }
            }
        }
    }

    let mut match_target: Option<String> = None;
    let mut game_rule_targets: Vec<String> = Vec::new();
    let mut rule_used_groups = HashSet::<String>::new();

    if let Some(Value::Sequence(rules)) = config.get("rules") {
        for item in rules {
            let Some(raw) = item.as_str() else {
                continue;
            };
            let Some(parsed) = parse_rule_str(raw) else {
                continue;
            };
            let unwrapped = resolve_alias(parsed.target, &alias_map).to_owned();
            if parsed.rule_type == "MATCH" {
                match_target = Some(unwrapped);
                continue;
            }
            if all_groups.contains(&unwrapped) {
                rule_used_groups.insert(unwrapped.clone());
            }
            if matches!(parsed.rule_type.as_str(), "RULE-SET" | "GEOSITE")
                && is_known_game_ruleset(&parsed.value.to_ascii_lowercase())
            {
                game_rule_targets.push(unwrapped);
            }
        }
    }

    let main_group = if !settings.main_group.trim().is_empty() && all_groups.contains(settings.main_group.trim()) {
        settings.main_group.trim().to_owned()
    } else if let Some(ref mt) = match_target
        && !is_builtin_policy(mt)
        && !is_legacy_mode_group(mt)
        && all_groups.contains(mt)
    {
        mt.clone()
    } else if let Some(found) = select_candidates.iter().find(|g| {
        let l = g.to_lowercase();
        l.contains("vpn")
            || l.contains("proxy")
            || l.contains("общий")
            || g.contains("🛡")
            || g.contains("🌍")
            || g.contains("🚀")
    }) {
        found.clone()
    } else if let Some(first) = select_candidates.first() {
        first.clone()
    } else if let Some(first) = selectable_groups.first() {
        first.clone()
    } else {
        "DIRECT".to_owned()
    };

    let games_group = if !settings.games_group.trim().is_empty() && all_groups.contains(settings.games_group.trim()) {
        settings.games_group.trim().to_owned()
    } else if let Some(found) = selectable_groups.iter().find(|g| {
        let l = g.to_lowercase();
        *g != &main_group && (l.contains("игр") || l.contains("game") || g.contains("🎮"))
    }) {
        found.clone()
    } else if let Some(found) = game_rule_targets
        .iter()
        .find(|t| !is_builtin_policy(t) && *t != &main_group && !is_legacy_mode_group(t))
    {
        found.clone()
    } else {
        main_group.clone()
    };

    let has_dedicated_games_group =
        games_group != main_group && !is_builtin_policy(&games_group) && all_groups.contains(&games_group);

    let profile_match_target = match_target
        .as_deref()
        .filter(|t| !t.is_empty() && !is_legacy_mode_group(t))
        .map_or_else(|| main_group.clone(), str::to_owned);

    let mut detected_services = Vec::new();
    let mut rule_groups = Vec::new();
    for grp in &selectable_groups {
        let unwrapped = resolve_alias(grp, &alias_map);
        if is_builtin_policy(unwrapped) {
            continue;
        }
        let is_main = grp == &main_group || unwrapped == main_group;
        let is_games = has_dedicated_games_group && (grp == &games_group || unwrapped == games_group);

        if !(profile_match_target == main_group && is_main) && (rule_used_groups.contains(grp) || is_games) {
            rule_groups.push(grp.clone());
        }

        if !is_main && !is_games && rule_used_groups.contains(grp) {
            detected_services.push(grp.clone());
        }
    }

    let has_private_ips_provider = config
        .get("rule-providers")
        .and_then(Value::as_mapping)
        .is_some_and(|map| map.contains_key("private-ips"));

    ProfileRoutingTopology {
        profile_uid: String::new(),
        profile_name: String::new(),
        main_group,
        profile_match_target,
        games_group,
        has_dedicated_games_group,
        detected_services,
        rule_groups,
        selectable_groups,
        has_private_ips_provider,
        live_main_node: None,
        live_games_node: None,
        live_group_nodes: HashMap::new(),
        live_direct_groups: Vec::new(),
    }
}

fn is_standard_game_dir(dir: &str) -> bool {
    let lower = dir.replace('/', "\\").to_lowercase();
    if lower.is_empty() {
        return true;
    }
    let bytes = lower.as_bytes();
    if bytes.len() > 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\' {
        let tail = &lower[3..];
        if [
            "games\\",
            "игры\\",
            "game\\",
            "my games\\",
            "mygames\\",
            "repacks\\",
            "gog games\\",
            "xboxgames\\",
            "riot games\\",
            "battlestate games\\",
            "steamlibrary\\",
        ]
        .iter()
        .any(|p| tail.starts_with(p) || tail == p.trim_end_matches('\\'))
        {
            return true;
        }
    }
    [
        "\\steamapps\\common\\",
        "\\steamapps\\common",
        "\\steamlibrary\\",
        "\\epic games\\",
        "\\ubisoft game launcher\\games\\",
        "\\ea games\\",
        "\\electronic arts\\",
        "\\origin games\\",
        "\\riot games\\",
        "\\blizzard\\",
        "\\xboxgames\\",
        "\\modifiablewindowsapps\\",
        "\\gog galaxy\\games\\",
        "\\gog games\\",
        "\\rockstar games\\",
        "\\battlestate games\\",
        "\\zenimax online\\",
        "\\guild wars 2\\",
        "\\hoyoplay\\",
        "\\lesta\\",
        "\\wargaming.net\\",
        "\\vkplay\\",
        "\\vk play\\",
        "\\gamesmailru\\",
        "\\roblox\\",
        "\\warthunder\\",
        "\\prismlauncher\\",
        "\\modrinth\\",
        "\\curseforge\\",
        "\\.minecraft\\",
        "\\minecraft launcher\\",
        "\\games\\",
        "\\game\\",
        "\\игры\\",
        "\\my games\\",
        "\\mygames\\",
        "\\repacks\\",
    ]
    .iter()
    .any(|seg| lower.contains(seg))
}

fn is_launcher_install_dir(dir: &str) -> bool {
    let lower = dir
        .trim()
        .trim_end_matches(['/', '\\'])
        .replace('/', "\\")
        .to_lowercase();
    let leaf = lower.rsplit('\\').next().unwrap_or("");
    matches!(
        leaf,
        "steam"
            | "battle.net"
            | "ubisoft game launcher"
            | "ubisoft connect"
            | "rockstar games launcher"
            | "social club"
            | "ea desktop"
            | "origin"
            | "riot client"
            | "gog galaxy"
            | "hoyoplay"
            | "vkplay"
            | "vk play"
            | "lesta game center"
            | "wargaming.net game center"
            | "gamecenter"
            | "epic games"
            | "epic games launcher"
            | "launcher"
            | "overwolf"
            | "battleye"
            | "easyanticheat"
            | "easyanticheat_eos"
            | "riot vanguard"
    ) || lower.ends_with("\\epic games\\launcher")
        || lower.ends_with("\\rockstar games\\launcher")
        || lower.ends_with("\\electronic arts\\ea desktop")
}

fn escape_regex_literal(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 16);
    for ch in raw.chars() {
        match ch {
            '\\' | '/' => out.push_str(r"[\\/]"),
            '.' | '+' | '*' | '?' | '^' | '$' | '(' | ')' | '[' | ']' | '{' | '}' | '|' => {
                out.push('\\');
                out.push(ch);
            }
            _ => out.push(ch),
        }
    }
    out
}

fn folder_input_to_regex(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_end_matches(['/', '\\']);
    if trimmed.is_empty() {
        return None;
    }
    let normalized = trimmed.replace('/', "\\");
    let has_drive = normalized.as_bytes().get(1) == Some(&b':')
        && normalized.as_bytes().first().is_some_and(u8::is_ascii_alphabetic);
    if has_drive || normalized.contains('\\') {
        let prefix = if has_drive { "(?i)^" } else { r"(?i)[\\/]" };
        Some(format!("{prefix}{}([\\\\/]|$)", escape_regex_literal(&normalized)))
    } else {
        Some(format!(r"(?i)[\\/]({})[\\/]", escape_regex_literal(&normalized)))
    }
}

fn resolve_user_block_target<'a>(
    block: &'a AppRoutingBlock,
    rule: &'a AppRoutingRule,
    global_target: &'a str,
    topo: &'a ProfileRoutingTopology,
    all_targets: &HashSet<String>,
) -> &'a str {
    if block.target.trim().is_empty() && rule.target.trim().is_empty() {
        return global_target;
    }
    let raw = if block.target.trim().is_empty() {
        ""
    } else if !rule.target.trim().is_empty() {
        rule.target.trim()
    } else {
        block.target.trim()
    };
    if raw.is_empty() || is_legacy_mode_group(raw) {
        return global_target;
    }
    if is_builtin_policy(raw) || all_targets.contains(raw) {
        return raw;
    }
    let lower = raw.to_lowercase();
    if lower == "proxy" {
        return &topo.main_group;
    }
    if block.category == "game" || looks_like_games_group_name(raw) {
        return &topo.games_group;
    }
    &topo.main_group
}

fn is_torrent_provider(name: &str, url: Option<&str>) -> bool {
    let n = name.to_ascii_lowercase();
    let u = url.unwrap_or("").to_ascii_lowercase();
    n.contains("torrent-clients") || u.contains("torrent-clients")
}

fn is_games_direct_provider(name: &str, url: Option<&str>) -> bool {
    let n = name.to_ascii_lowercase();
    let u = url.unwrap_or("").to_ascii_lowercase();
    n == WLS_GAMES_PROVIDER || n == "games-direct" || u.contains("games-direct.yaml")
}

fn inject_rule_providers(
    config: &mut Mapping,
    settings: &AppRoutingSettings,
    need_games_provider: bool,
    need_torrents_provider: bool,
) -> (Option<String>, Option<String>) {
    let mut games_provider: Option<String> = None;
    let mut torrent_provider: Option<String> = None;

    if let Some(Value::Mapping(providers)) = config.get("rule-providers") {
        for (k, v) in providers {
            let Some(name) = k.as_str() else {
                continue;
            };
            let url = v.get("url").and_then(Value::as_str);
            if games_provider.is_none() && is_games_direct_provider(name, url) {
                games_provider = Some(name.to_owned());
            }
            if torrent_provider.is_none() && is_torrent_provider(name, url) {
                torrent_provider = Some(name.to_owned());
            }
        }
    }

    if !settings.use_online_games_provider || (!need_games_provider && !need_torrents_provider) {
        return (games_provider, torrent_provider);
    }

    let providers = match config.get_mut("rule-providers") {
        Some(Value::Mapping(m)) => m,
        _ => {
            config.insert(Value::from("rule-providers"), Value::Mapping(Mapping::new()));
            let Some(Value::Mapping(m)) = config.get_mut("rule-providers") else {
                return (games_provider, torrent_provider);
            };
            m
        }
    };

    if need_games_provider && games_provider.is_none() {
        let mut def = Mapping::new();
        def.insert(Value::from("type"), Value::from("http"));
        def.insert(Value::from("behavior"), Value::from("classical"));
        def.insert(Value::from("format"), Value::from("yaml"));
        def.insert(Value::from("url"), Value::from(WLS_GAMES_URL));
        def.insert(Value::from("path"), Value::from("./ruleset/wls-games-direct.yaml"));
        def.insert(Value::from("interval"), Value::from(86400));
        providers.insert(Value::from(WLS_GAMES_PROVIDER), Value::Mapping(def));
        games_provider = Some(WLS_GAMES_PROVIDER.to_owned());
    }

    if need_torrents_provider && torrent_provider.is_none() {
        let mut def = Mapping::new();
        def.insert(Value::from("type"), Value::from("http"));
        def.insert(Value::from("behavior"), Value::from("classical"));
        def.insert(Value::from("format"), Value::from("yaml"));
        def.insert(Value::from("url"), Value::from(WLS_TORRENTS_URL));
        def.insert(Value::from("path"), Value::from("./ruleset/wls-torrents.yaml"));
        def.insert(Value::from("interval"), Value::from(86400));
        providers.insert(Value::from(WLS_TORRENTS_PROVIDER), Value::Mapping(def));
        torrent_provider = Some(WLS_TORRENTS_PROVIDER.to_owned());
    }

    (games_provider, torrent_provider)
}

fn strip_legacy_mode_groups(config: &mut Mapping) {
    if let Some(Value::Sequence(groups)) = config.get_mut("proxy-groups") {
        groups.retain(|item| {
            let name = item.get("name").and_then(Value::as_str);
            !name.is_some_and(is_legacy_mode_group)
        });
    }
}

fn enforce_find_process_mode(config: &mut Mapping) {
    config.insert(Value::from("find-process-mode"), Value::from("always"));
}

fn apply_dns_hygiene(config: &mut Mapping) {
    let Some(Value::Mapping(dns)) = config.get_mut("dns") else {
        return;
    };
    let enabled = dns.get("enable").and_then(Value::as_bool).unwrap_or(true);
    let mode = dns.get("enhanced-mode").and_then(Value::as_str).unwrap_or("fake-ip");
    if !enabled || mode != "fake-ip" {
        return;
    }

    let missing_direct_ns = match dns.get("direct-nameserver") {
        None => true,
        Some(Value::Sequence(seq)) => seq.is_empty(),
        _ => false,
    };
    if missing_direct_ns {
        dns.insert(
            Value::from("direct-nameserver"),
            Value::Sequence(vec![Value::from("system")]),
        );
    }

    let mut seen = HashSet::new();
    let mut filters = Sequence::new();
    if let Some(Value::Sequence(existing)) = dns.get("fake-ip-filter") {
        for item in existing {
            if let Some(s) = item.as_str() {
                seen.insert(s.to_ascii_lowercase());
            }
            filters.push(item.clone());
        }
    }
    for entry in GAME_FAKE_IP_FILTERS {
        if seen.insert((*entry).to_ascii_lowercase()) {
            filters.push(Value::from(*entry));
        }
    }
    dns.insert(Value::from("fake-ip-filter"), Value::Sequence(filters));
}

fn filter_fallback_tokens(tokens: &[&'static str], explicit_exes: &HashSet<String>) -> Vec<&'static str> {
    tokens
        .iter()
        .copied()
        .filter(|tok| {
            // Keep generic Unreal Engine shipping wildcards so non-overridden UE games still match.
            if tok.starts_with(".*") {
                return true;
            }
            let plain = tok.replace("\\.", ".").replace(".*", "").to_ascii_lowercase();
            !explicit_exes.iter().any(|e| e == &plain || e.starts_with(&plain))
        })
        .collect()
}

/// Applies unified, leak-free App Routing in-place on an enhanced Clash mapping without injecting extra proxy groups.
/// Also preserves manual `prepend` / `append` rules authored in native Edit Rules at Layer 1 / Layer 7.
/// Returns `Some((user_rule_count, system_rule_count))` if active, or `None` if disabled.
#[allow(clippy::cognitive_complexity)]
pub fn apply_app_routing_to_mapping(
    config: &mut Mapping,
    state: &AppRoutingState,
    extra_detected_dirs: &[String],
    manual_prepend: &[String],
    manual_append: &[String],
) -> Option<(usize, usize)> {
    if state.enabled != Some(true) || state.settings.list_action == "ignore" {
        return None;
    }

    strip_legacy_mode_groups(config);

    let topo = resolve_topology(config, &state.settings);
    let all_targets = collect_all_valid_targets(config);
    let alias_map = build_alias_map(config);

    let active_services: HashSet<String> = if state.settings.keep_services_custom {
        state
            .settings
            .keep_services
            .iter()
            .filter(|s| all_targets.contains(s.as_str()))
            .cloned()
            .collect()
    } else {
        topo.detected_services.iter().cloned().collect()
    };

    let global_target: &str = if state.settings.list_action == "direct" {
        "DIRECT"
    } else {
        let dt = state.settings.default_target.trim();
        let is_valid_non_direct = !dt.is_empty()
            && !dt.eq_ignore_ascii_case("DIRECT")
            && ((!dt.eq_ignore_ascii_case("PROXY") && all_targets.contains(dt)) || is_builtin_policy(dt));
        if is_valid_non_direct {
            dt
        } else {
            topo.main_group.as_str()
        }
    };

    let rest_mode = state.settings.rest_mode.as_str();
    let all_direct = rest_mode == "all_direct" && state.settings.list_action != "direct";

    let mut direct_groups_set = HashSet::<String>::new();
    let mut games_catchall_direct = false;

    if rest_mode == "groups_direct" {
        for raw_grp in &state.settings.rest_direct_groups {
            let g = raw_grp.trim();
            if g.is_empty() {
                continue;
            }
            if g == GAMES_SYNTHETIC_GROUP {
                games_catchall_direct = true;
                if topo.has_dedicated_games_group {
                    direct_groups_set.insert(topo.games_group.clone());
                }
            } else if all_targets.contains(g) {
                direct_groups_set.insert(g.to_owned());
                if (topo.has_dedicated_games_group && g == topo.games_group)
                    || (!topo.has_dedicated_games_group && looks_like_games_group_name(g))
                {
                    games_catchall_direct = true;
                }
            } else if looks_like_games_group_name(g) {
                games_catchall_direct = true;
                if topo.has_dedicated_games_group {
                    direct_groups_set.insert(topo.games_group.clone());
                }
            }
        }
    }

    let games_catchall_target: Option<&str> = if games_catchall_direct { Some("DIRECT") } else { None };
    let final_match_target: &str = if all_direct {
        "DIRECT"
    } else {
        topo.profile_match_target.as_str()
    };

    // Strip any previously-managed flat lines left in profile's rules
    let legacy_managed: HashSet<String> = state
        .applied_prepend_lines
        .iter()
        .chain(state.applied_append_lines.iter())
        .map(|s| s.trim().to_ascii_lowercase())
        .collect();

    let clean_manual_prepend: Vec<String> = manual_prepend
        .iter()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty() && !legacy_managed.contains(&s.to_ascii_lowercase()))
        .collect();
    let clean_manual_append: Vec<String> = manual_append
        .iter()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty() && !legacy_managed.contains(&s.to_ascii_lowercase()))
        .collect();
    let manual_managed_set: HashSet<String> = clean_manual_prepend
        .iter()
        .chain(clean_manual_append.iter())
        .map(|s| s.to_ascii_lowercase())
        .collect();

    // 1. Classify active (non-paused) user blocks cleanly:
    // - Non-browser overrides (domains, IPs, games, apps, custom rules) -> Layer 1 (highest priority after LAN/Steam CDN)
    // - Browser process rules (chrome.exe, msedge.exe, firefox.exe...) -> Layer 5 (below service domains!)
    let mut user_explicit_domain = Vec::<String>::new();
    let mut user_explicit_process = Vec::<String>::new();
    let mut user_browser_process = Vec::<String>::new();
    let mut user_append = Vec::<String>::new();

    let mut explicit_exes = HashSet::<String>::new();
    let mut explicit_path_values = HashSet::<String>::new();
    let mut explicit_domains = HashSet::<String>::new();
    let mut has_active_game_or_launcher_block = false;

    for blk in &state.prepend_blocks {
        if blk.paused {
            continue;
        }
        if matches!(blk.category.as_str(), "game" | "launcher") {
            has_active_game_or_launcher_block = true;
        }
        for rule in &blk.rules {
            let rt = rule.rule_type.trim().to_ascii_uppercase();
            let val_lower = rule.value.trim().to_lowercase();
            if val_lower.contains("steam") {
                has_active_game_or_launcher_block = true;
            }
            match rt.as_str() {
                "PROCESS-NAME" => {
                    explicit_exes.insert(val_lower);
                }
                "PROCESS-PATH-REGEX" | "PROCESS-PATH" => {
                    explicit_path_values.insert(val_lower);
                }
                "DOMAIN" | "DOMAIN-SUFFIX" | "DOMAIN-KEYWORD" => {
                    explicit_domains.insert(val_lower);
                }
                _ => {}
            }

            let resolved_target = resolve_user_block_target(blk, rule, global_target, &topo, &all_targets);
            let line = format_user_rule(rule, Some(resolved_target));

            if is_browser_process_rule(&rt, &rule.value) {
                user_browser_process.push(line);
            } else if is_process_rule_type(&rt) {
                user_explicit_process.push(line);
            } else {
                user_explicit_domain.push(line);
            }
        }
    }

    for blk in &state.append_blocks {
        if blk.paused {
            continue;
        }
        for rule in &blk.rules {
            let resolved_target = resolve_user_block_target(blk, rule, global_target, &topo, &all_targets);
            user_append.push(format_user_rule(rule, Some(resolved_target)));
        }
    }

    let user_rule_count = clean_manual_prepend.len()
        + user_explicit_domain.len()
        + user_explicit_process.len()
        + user_browser_process.len()
        + user_append.len()
        + clean_manual_append.len();

    // 2. Partition subscription rules
    let mut sub_ipv6_drop = Vec::<String>::new();
    let mut sub_private = Vec::<String>::new();
    let mut sub_adblock = Vec::<String>::new();
    let mut sub_service_domain = Vec::<String>::new();
    let mut sub_service_process = Vec::<String>::new();
    let mut sub_games_process = Vec::<String>::new();
    let mut sub_games_domain = Vec::<String>::new();
    let mut sub_network_reject = Vec::<String>::new();
    let mut sub_main_domain = Vec::<String>::new();
    let mut sub_main_process = Vec::<String>::new();
    let mut sub_torrents = Vec::<String>::new();
    let mut sub_direct = Vec::<String>::new();

    let games_should_direct_in_all_direct =
        all_direct && (!topo.has_dedicated_games_group || !active_services.contains(&topo.games_group));

    if let Some(Value::Sequence(raw_rules)) = config.get("rules") {
        for val in raw_rules {
            let Some(raw) = val.as_str() else { continue };
            let trimmed = raw.trim();
            let trimmed_lc = trimmed.to_ascii_lowercase();
            if trimmed.is_empty() || legacy_managed.contains(&trimmed_lc) || manual_managed_set.contains(&trimmed_lc) {
                continue;
            }
            let Some(parsed) = parse_rule_str(trimmed) else {
                continue;
            };
            if parsed.rule_type == "MATCH" {
                continue;
            }

            let effective_target = resolve_alias(parsed.target, &alias_map);
            let val_lower = parsed.value.to_ascii_lowercase();
            let is_proc = is_process_rule_type(&parsed.rule_type);

            if parsed.rule_type == "IP-CIDR" && parsed.value == "::/0" && effective_target.starts_with("REJECT") {
                sub_ipv6_drop.push(trimmed.to_owned());
            } else if effective_target.eq_ignore_ascii_case("DIRECT")
                && (val_lower == "private-ips" || val_lower == "private-domains" || val_lower == "private")
            {
                sub_private.push(trimmed.to_owned());
            } else if (parsed.rule_type == "AND" || parsed.rule_type == "DST-PORT")
                && effective_target.starts_with("REJECT")
            {
                sub_network_reject.push(trimmed.to_owned());
            } else if effective_target.starts_with("REJECT") {
                sub_adblock.push(trimmed.to_owned());
            } else if effective_target.eq_ignore_ascii_case("DIRECT") {
                if val_lower.contains("torrent") {
                    sub_torrents.push(trimmed.to_owned());
                } else {
                    sub_direct.push(trimmed.to_owned());
                }
            } else if topo.has_dedicated_games_group && effective_target == topo.games_group {
                let should_direct = direct_groups_set.contains(effective_target) || games_should_direct_in_all_direct;
                let dest = if should_direct { "DIRECT" } else { parsed.target };
                let rewritten = rebuild_rule(&parsed.rule_type, parsed.value, dest, &parsed.modifiers);
                if is_proc {
                    sub_games_process.push(rewritten);
                } else {
                    sub_games_domain.push(rewritten);
                }
            } else if direct_groups_set.contains(effective_target) {
                let rewritten = rebuild_rule(&parsed.rule_type, parsed.value, "DIRECT", &parsed.modifiers);
                if is_proc {
                    sub_service_process.push(rewritten);
                } else {
                    sub_service_domain.push(rewritten);
                }
            } else if (games_catchall_direct || games_should_direct_in_all_direct)
                && effective_target == topo.main_group
                && matches!(parsed.rule_type.as_str(), "RULE-SET" | "GEOSITE")
                && is_known_game_ruleset(&val_lower)
            {
                sub_games_domain.push(rebuild_rule(
                    &parsed.rule_type,
                    parsed.value,
                    "DIRECT",
                    &parsed.modifiers,
                ));
            } else if effective_target == topo.main_group {
                if all_direct && state.settings.strict_general_whitelist {
                    continue;
                }
                if is_proc {
                    sub_main_process.push(trimmed.to_owned());
                } else {
                    sub_main_domain.push(trimmed.to_owned());
                }
            } else if all_direct {
                if active_services.contains(effective_target) {
                    if is_proc {
                        sub_service_process.push(trimmed.to_owned());
                    } else {
                        sub_service_domain.push(trimmed.to_owned());
                    }
                } else {
                    let rewritten = rebuild_rule(&parsed.rule_type, parsed.value, "DIRECT", &parsed.modifiers);
                    if is_proc {
                        sub_service_process.push(rewritten);
                    } else {
                        sub_service_domain.push(rewritten);
                    }
                }
            } else if is_proc {
                sub_service_process.push(trimmed.to_owned());
            } else {
                sub_service_domain.push(trimmed.to_owned());
            }
        }
    }

    // 3. Inject online rule providers ONLY when games catch-all bypass is actually active
    let need_torrents_provider = games_catchall_direct && sub_torrents.is_empty();
    let (games_provider, torrents_provider) =
        inject_rule_providers(config, &state.settings, games_catchall_direct, need_torrents_provider);

    // 4. Assemble strict leak-free layered rules
    let mut final_rules = Sequence::new();
    let mut seen_lines = HashSet::<String>::new();
    let mut system_rule_count = 0usize;

    let mut push_line = |line: String, is_user: bool| {
        let key = line.to_lowercase();
        if seen_lines.insert(key) {
            final_rules.push(Value::String(line));
            if !is_user {
                system_rule_count += 1;
            }
        }
    };

    // [Layer 0] LAN / IPv6 local & drop / private domains / Steam game downloads CDN
    let has_profile_geoip_private = sub_private
        .iter()
        .any(|r| r.to_ascii_lowercase().starts_with("geoip,private,"));
    if topo.has_private_ips_provider {
        push_line("RULE-SET,private-ips,DIRECT,no-resolve".to_owned(), false);
    } else if !has_profile_geoip_private {
        for cidr in [
            "127.0.0.0/8",
            "10.0.0.0/8",
            "169.254.0.0/16",
            "172.16.0.0/12",
            "192.168.0.0/16",
            "224.0.0.0/4",
            "255.255.255.255/32",
        ] {
            push_line(format!("IP-CIDR,{cidr},DIRECT,no-resolve"), false);
        }
        for cidr6 in ["::1/128", "fc00::/7", "fe80::/10"] {
            push_line(format!("IP-CIDR6,{cidr6},DIRECT,no-resolve"), false);
        }
    }
    for r in sub_ipv6_drop {
        push_line(r, false);
    }
    for r in sub_private {
        if !topo.has_private_ips_provider && r.to_ascii_lowercase().starts_with("rule-set,private-ips,") {
            continue;
        }
        push_line(r, false);
    }
    if state.settings.steam_downloads_direct
        && (games_catchall_direct || has_active_game_or_launcher_block)
        && !explicit_domains.contains("steamcontent.com")
    {
        push_line("DOMAIN-SUFFIX,steamcontent.com,DIRECT".to_owned(), false);
        push_line("DOMAIN-SUFFIX,lancache.steamcontent.com,DIRECT".to_owned(), false);
    }

    // [Layer 1] Explicit User Overrides (native Edit Rules prepend + domains/IPs + non-browser apps & games)
    // Placed ABOVE catch-all games, AdBlock, and service domains so explicit user choices ALWAYS win.
    for r in clean_manual_prepend {
        push_line(r, true);
    }
    for r in user_explicit_domain {
        push_line(r, true);
    }
    for r in user_explicit_process {
        push_line(r, true);
    }

    // [Layer 2] Catch-All Game Processes & Anti-Cheats
    // Placed ABOVE AdBlock and service domain rules so game packets can NEVER leak into VPN or AdBlock!
    if let Some(games_target) = games_catchall_target {
        for folder in &state.settings.custom_game_folders {
            if let Some(regex) = folder_input_to_regex(folder)
                && !explicit_path_values.contains(&regex.to_lowercase())
            {
                push_line(format!("PROCESS-PATH-REGEX,{regex},{games_target}"), false);
            }
        }
        push_line(
            format!("PROCESS-PATH-REGEX,{STANDARD_GAME_PATH_SEGMENTS_REGEX},{games_target}"),
            false,
        );

        let merged_detected = collect_unique_dirs(
            state
                .detected_game_dirs
                .iter()
                .map(String::as_str)
                .chain(extra_detected_dirs.iter().map(String::as_str)),
        );
        let mut extra_escaped_dirs: Vec<String> = Vec::new();
        for dir in merged_detected {
            if is_standard_game_dir(&dir) || is_launcher_install_dir(&dir) {
                continue;
            }
            let single_regex = format!("(?i)^{}([\\\\/]|$)", escape_regex_literal(&dir));
            if explicit_path_values.contains(&single_regex.to_lowercase()) {
                continue;
            }
            extra_escaped_dirs.push(escape_regex_literal(&dir));
        }
        if extra_escaped_dirs.len() == 1 {
            push_line(
                format!(
                    "PROCESS-PATH-REGEX,(?i)^{}([\\\\/]|$),{games_target}",
                    extra_escaped_dirs[0]
                ),
                false,
            );
        } else if extra_escaped_dirs.len() > 1 {
            push_line(
                format!(
                    "PROCESS-PATH-REGEX,(?i)^({})([\\\\/]|$),{games_target}",
                    extra_escaped_dirs.join("|")
                ),
                false,
            );
        }

        let online_games_active = state.settings.use_online_games_provider && games_provider.is_some();
        if online_games_active && let Some(ref gp) = games_provider {
            push_line(format!("RULE-SET,{gp},{games_target}"), false);
        }

        for r in sub_games_process {
            push_line(r, false);
        }

        let mut game_fallback = filter_fallback_tokens(CORE_GAME_AND_ANTICHEAT_EXES, &explicit_exes);
        if !online_games_active {
            game_fallback.extend(filter_fallback_tokens(OFFLINE_EXTRA_GAME_EXES, &explicit_exes));
        }
        if !game_fallback.is_empty() {
            push_line(
                format!("PROCESS-NAME-REGEX,(?i)^({})$,{games_target}", game_fallback.join("|")),
                false,
            );
        }
    } else {
        for r in sub_games_process {
            push_line(r, false);
        }
    }

    // [Layer 3] AdBlock & Independent / Rewritten Service Rules (YouTube, AI, Discord, etc.)
    // Placed ABOVE browser overrides and launchers so YouTube/AI/Discord work inside browsers & Steam store!
    for r in sub_adblock {
        push_line(r, false);
    }
    for r in sub_service_domain {
        push_line(r, false);
    }
    for r in sub_service_process {
        push_line(r, false);
    }

    // [Layer 4] Game Launchers & Subscription Domain Game Rules
    if let Some(games_target) = games_catchall_target {
        let launcher_fallback = filter_fallback_tokens(FALLBACK_LAUNCHER_EXES, &explicit_exes);
        if !launcher_fallback.is_empty() {
            push_line(
                format!(
                    "PROCESS-NAME-REGEX,(?i)^({})$,{games_target}",
                    launcher_fallback.join("|")
                ),
                false,
            );
        }
    }
    for r in sub_games_domain {
        push_line(r, false);
    }

    // [Layer 5] QUIC/Network Reject + User Browser Overrides + Subscription General VPN Rules
    // QUIC reject sits BELOW games (Layer 2) & launchers (Layer 4) so UDP 443 in games is never dropped!
    for r in sub_network_reject {
        push_line(r, false);
    }
    for r in user_browser_process {
        push_line(r, true);
    }
    for r in sub_main_domain {
        push_line(r, false);
    }
    for r in sub_main_process {
        push_line(r, false);
    }

    // [Layer 6] Torrents & Subscription DIRECT Rules (e.g. RU sites)
    for r in sub_torrents {
        push_line(r, false);
    }
    if need_torrents_provider
        && state.settings.use_online_games_provider
        && let Some(ref tp) = torrents_provider
    {
        push_line(format!("RULE-SET,{tp},DIRECT"), false);
    }
    for r in sub_direct {
        push_line(r, false);
    }

    // [Layer 7] User Append Rules (Apps & Games + native Edit Rules append) & Final MATCH
    for r in user_append {
        push_line(r, true);
    }
    for r in clean_manual_append {
        push_line(r, true);
    }
    push_line(format!("MATCH,{final_match_target}"), false);

    config.insert(Value::from("rules"), Value::Sequence(final_rules));

    // Always enforce process detection so PROCESS-NAME / PROCESS-PATH-REGEX work reliably on TCP & UDP
    enforce_find_process_mode(config);
    if state.settings.game_dns_hygiene {
        apply_dns_hygiene(config);
    }

    Some((user_rule_count, system_rule_count))
}

fn apply_seq_preview(seq: &SeqMap, mut config: Mapping, field: &str) -> Mapping {
    let mut updated_items = match config.remove(field) {
        Some(Value::Sequence(items)) => items,
        _ => Sequence::new(),
    };
    if !seq.delete.is_empty() {
        updated_items.retain(|item| {
            let name = match item {
                Value::String(name) => Some(name),
                Value::Mapping(mapping) => match mapping.get("name") {
                    Some(Value::String(name)) => Some(name),
                    _ => None,
                },
                _ => None,
            };
            name.is_none_or(|name| !seq.delete.contains(name))
        });
    }
    updated_items.splice(..0, seq.prepend.clone());
    updated_items.extend(seq.append.clone());
    config.insert(Value::String(field.into()), Value::Sequence(updated_items));
    config
}

async fn load_profile_base_mapping(
    req_profile_uid: Option<&str>,
) -> Result<(String, String, Mapping, Vec<String>, Vec<String>)> {
    let (uid, name, item, rules_item, proxies_item, groups_item) = {
        let profiles = Config::profiles().await;
        let guard = profiles.latest_arc();

        let uid = match req_profile_uid.filter(|s| !s.trim().is_empty()) {
            Some(u) => u.to_owned(),
            None => guard
                .current
                .as_ref()
                .map(|s| s.as_str().to_owned())
                .ok_or_else(|| anyhow::anyhow!("no active profile found"))?,
        };

        let item = guard.get_item(&uid)?.clone();
        let name = item
            .name
            .as_ref()
            .map_or_else(|| uid.clone(), |s| s.as_str().to_owned());
        let rules_item = item.current_rules().and_then(|u| guard.get_item(u).ok().cloned());
        let proxies_item = item.current_proxies().and_then(|u| guard.get_item(u).ok().cloned());
        let groups_item = item.current_groups().and_then(|u| guard.get_item(u).ok().cloned());
        (uid, name, item, rules_item, proxies_item, groups_item)
    };

    let raw_yaml = read_profile_item_file(item.file.as_deref()).await.unwrap_or_default();
    let mut config = serde_yaml_ng::from_str::<Mapping>(raw_yaml.as_str()).unwrap_or_default();
    let mut manual_prepend = Vec::new();
    let mut manual_append = Vec::new();

    for (chain_prf_opt, field) in [
        (rules_item, "rules"),
        (proxies_item, "proxies"),
        (groups_item, "proxy-groups"),
    ] {
        if let Some(chain_prf) = chain_prf_opt
            && let Some(chain) = load_chain_item(&chain_prf).await
            && let ChainType::Rules(seq) | ChainType::Proxies(seq) | ChainType::Groups(seq) = &chain.data
        {
            if field == "rules" {
                manual_prepend = seq
                    .prepend
                    .iter()
                    .filter_map(|v| v.as_str().map(str::to_owned))
                    .collect();
                manual_append = seq
                    .append
                    .iter()
                    .filter_map(|v| v.as_str().map(str::to_owned))
                    .collect();
            }
            config = apply_seq_preview(seq, config, field);
        }
    }

    Ok((uid, name, config, manual_prepend, manual_append))
}

pub async fn apply_dns_hygiene_enhancement(mut config: Mapping) -> Mapping {
    let state = match read_state_file().await {
        Ok(s) => s,
        Err(_) => return config,
    };
    if state.enabled == Some(true) && state.settings.list_action != "ignore" {
        // Re-enforce after merge_default_config so clash config cannot downgrade find-process-mode.
        enforce_find_process_mode(&mut config);
        if state.settings.game_dns_hygiene {
            apply_dns_hygiene(&mut config);
        }
    }
    config
}

async fn populate_live_topology_nodes(topo: &mut ProfileRoutingTopology, config: &Mapping) {
    let alias_map = build_alias_map(config);
    let Ok(proxies) = Handle::mihomo().get_proxies().await else {
        return;
    };

    if let Some(grp) = proxies.proxies.get(&topo.main_group)
        && let Some(ref now) = grp.now
    {
        topo.live_main_node = Some(now.clone());
    }
    if topo.has_dedicated_games_group
        && let Some(grp) = proxies.proxies.get(&topo.games_group)
        && let Some(ref now) = grp.now
    {
        topo.live_games_node = Some(now.clone());
    }

    for group_name in &topo.selectable_groups {
        if let Some(grp) = proxies.proxies.get(group_name)
            && let Some(ref now) = grp.now
        {
            topo.live_group_nodes.insert(group_name.clone(), now.clone());
        }

        // Follow live selection & alias chain up to 8 hops to detect effective DIRECT routing
        let mut cur = group_name.as_str();
        let mut resolves_direct = false;
        for _ in 0..8 {
            let next_opt = proxies
                .proxies
                .get(cur)
                .and_then(|g| g.now.as_deref())
                .or_else(|| alias_map.get(cur).map(String::as_str));
            let Some(raw_next) = next_opt else {
                break;
            };
            let next = raw_next.trim();
            if next.eq_ignore_ascii_case("DIRECT") {
                resolves_direct = true;
                break;
            }
            let unwrapped = resolve_alias(next, &alias_map);
            if unwrapped.eq_ignore_ascii_case("DIRECT") {
                resolves_direct = true;
                break;
            }
            if next == cur || unwrapped == cur {
                break;
            }
            cur = unwrapped;
        }
        if resolves_direct {
            topo.live_direct_groups.push(group_name.clone());
        }
    }
}

pub async fn inspect_profile_topology(req_profile_uid: Option<&str>) -> Result<ProfileRoutingTopology> {
    let (uid, name, config, _, _) = load_profile_base_mapping(req_profile_uid).await?;
    let state = read_state_file().await.unwrap_or_default();
    let mut topo = resolve_topology(&config, &state.settings);
    topo.profile_uid = uid;
    topo.profile_name = name;
    populate_live_topology_nodes(&mut topo, &config).await;
    Ok(topo)
}

pub async fn build_preview_for_profile(
    req_profile_uid: Option<&str>,
    state: &AppRoutingState,
) -> Result<PreviewOutcome> {
    let (uid, name, mut config, manual_prepend, manual_append) = load_profile_base_mapping(req_profile_uid).await?;
    let mut topo = resolve_topology(&config, &state.settings);
    topo.profile_uid = uid;
    topo.profile_name = name;
    populate_live_topology_nodes(&mut topo, &config).await;

    if state.settings.list_action == "ignore" {
        let base_rules: Vec<String> = config
            .get("rules")
            .and_then(Value::as_sequence)
            .map_or_default(|seq| seq.iter().filter_map(Value::as_str).map(str::to_owned).collect());
        let max_preview = base_rules.len().min(120);
        let preview_rules: Sequence = base_rules[..max_preview]
            .iter()
            .map(|s| Value::String(s.clone()))
            .collect();
        let mut snippet = Mapping::new();
        snippet.insert(Value::from("rules"), Value::Sequence(preview_rules));
        let mut yaml = String::from("# Custom list routing is ignored — profile runs natively\n");
        yaml.push_str(&serde_yaml_ng::to_string(&snippet).unwrap_or_default());
        if base_rules.len() > max_preview {
            yaml.push_str(&format!("\n# ... +{} more rules ...\n", base_rules.len() - max_preview));
        }
        let total = base_rules.len();
        return Ok(PreviewOutcome {
            yaml,
            rule_lines: base_rules,
            user_rule_count: 0,
            system_rule_count: 0,
            total_rule_count: total,
            topology: topo,
        });
    }

    let extra_dirs = if should_scan_game_dirs(state, Some(&topo)) {
        scan_game_install_dirs_fast_async().await
    } else {
        Vec::new()
    };

    let mut preview_state = state.clone();
    preview_state.enabled = Some(true);

    if let Some((user_count, system_count)) = apply_app_routing_to_mapping(
        &mut config,
        &preview_state,
        &extra_dirs,
        &manual_prepend,
        &manual_append,
    ) {
        let rule_lines: Vec<String> = config
            .get("rules")
            .and_then(Value::as_sequence)
            .map_or_default(|seq| seq.iter().filter_map(Value::as_str).map(str::to_owned).collect());
        let total = rule_lines.len();

        let mut snippet = Mapping::new();
        if let Some(fpm) = config.get("find-process-mode") {
            snippet.insert(Value::from("find-process-mode"), fpm.clone());
        }
        let max_preview = rule_lines.len().min(120);
        let preview_rules: Sequence = rule_lines[..max_preview]
            .iter()
            .map(|s| Value::String(s.clone()))
            .collect();
        snippet.insert(Value::from("rules"), Value::Sequence(preview_rules));
        let mut yaml = serde_yaml_ng::to_string(&snippet).unwrap_or_default();
        if rule_lines.len() > max_preview {
            yaml.push_str(&format!("\n# ... +{} more rules ...\n", rule_lines.len() - max_preview));
        }

        return Ok(PreviewOutcome {
            yaml,
            rule_lines,
            user_rule_count: user_count,
            system_rule_count: system_count,
            total_rule_count: total,
            topology: topo,
        });
    }

    Ok(PreviewOutcome {
        yaml: String::new(),
        rule_lines: Vec::new(),
        user_rule_count: 0,
        system_rule_count: 0,
        total_rule_count: 0,
        topology: topo,
    })
}

pub async fn apply_app_routing_enhancement(
    mut config: Mapping,
    manual_prepend: &[String],
    manual_append: &[String],
) -> Mapping {
    let state = match read_state_file().await {
        Ok(s) => s,
        Err(_) => return config,
    };
    if state.enabled != Some(true) || state.settings.list_action == "ignore" {
        return config;
    }
    let topo = resolve_topology(&config, &state.settings);
    let extra_dirs = if should_scan_game_dirs(&state, Some(&topo)) {
        scan_game_install_dirs_fast_async().await
    } else {
        Vec::new()
    };
    let _ = apply_app_routing_to_mapping(&mut config, &state, &extra_dirs, manual_prepend, manual_append);
    config
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_profile_mapping() -> Mapping {
        let yaml = r#"
find-process-mode: strict
dns:
  enable: true
  enhanced-mode: fake-ip
  fake-ip-filter:
    - rule-set:private-domains
proxies:
  - name: LV
    type: vless
    server: 1.2.3.4
    port: 443
proxy-groups:
  - name: "🛡️ VPN"
    type: select
    proxies: [LV, DIRECT]
  - name: "⚡ Авто"
    type: url-test
    proxies: [LV]
  - name: "📺 Youtube"
    type: select
    proxies: ["🛡️ VPN", DIRECT]
  - name: "🤖 Нейронки"
    type: select
    proxies: ["🛡️ VPN"]
  - name: "💬 Discord"
    type: select
    proxies: ["🛡️ VPN", DIRECT]
  - name: "🎮 Игры"
    type: select
    proxies: ["🔓 Без VPN", "🛡️ VPN"]
  - name: "🔓 Без VPN"
    type: select
    hidden: true
    proxies: [DIRECT]
  - name: "PROXY"
    type: select
    hidden: true
    proxies: ["🛡️ VPN"]
rule-providers:
  private-ips:
    type: http
    behavior: ipcidr
    format: mrs
    url: https://example.com/private.mrs
rules:
  - RULE-SET,private-ips,DIRECT,no-resolve
  - IP-CIDR,::/0,REJECT-DROP,no-resolve
  - RULE-SET,private-domains,DIRECT
  - PROCESS-PATH-REGEX,(?i)[\\/]Games[\\/],🎮 Игры
  - AND,((NETWORK,UDP),(DST-PORT,443)),REJECT-DROP
  - RULE-SET,category-ads,REJECT-DROP
  - RULE-SET,ai,🤖 Нейронки
  - RULE-SET,youtube,📺 Youtube
  - RULE-SET,telegram,🛡️ VPN
  - RULE-SET,discord,💬 Discord
  - RULE-SET,steam,🎮 Игры
  - RULE-SET,category-ru,DIRECT
  - RULE-SET,games,🎮 Игры
  - MATCH,🛡️ VPN
"#;
        serde_yaml_ng::from_str::<Mapping>(yaml).unwrap()
    }

    #[test]
    fn resolves_topology_without_false_service_groups() {
        let cfg = sample_profile_mapping();
        let topo = resolve_topology(&cfg, &AppRoutingSettings::default());
        assert_eq!(topo.main_group, "🛡️ VPN");
        assert_eq!(topo.profile_match_target, "🛡️ VPN");
        assert_eq!(topo.games_group, "🎮 Игры");
        assert!(topo.has_dedicated_games_group);
        assert!(topo.detected_services.contains(&"📺 Youtube".to_owned()));
        assert!(topo.detected_services.contains(&"🤖 Нейронки".to_owned()));
        assert!(topo.detected_services.contains(&"💬 Discord".to_owned()));
        assert_eq!(
            topo.rule_groups,
            vec![
                "📺 Youtube".to_owned(),
                "🤖 Нейронки".to_owned(),
                "💬 Discord".to_owned(),
                "🎮 Игры".to_owned()
            ]
        );
        // Unused url-test/auto group must NOT be misclassified as an independent service or rule group
        assert!(!topo.detected_services.contains(&"⚡ Авто".to_owned()));
        assert!(!topo.rule_groups.contains(&"⚡ Авто".to_owned()));
        assert!(!topo.rule_groups.contains(&"🛡️ VPN".to_owned()));
        assert!(topo.has_private_ips_provider);
    }

    #[test]
    fn multi_group_whitelist_games_and_ai_with_zero_leaks() {
        let mut cfg = sample_profile_mapping();
        let original_group_count = cfg["proxy-groups"].as_sequence().unwrap().len();
        let mut state = AppRoutingState::default();
        state.enabled = Some(true);
        state.settings.list_action = "proxy".to_owned();
        state.settings.default_target = "🛡️ VPN".to_owned();
        state.settings.rest_mode = "groups_direct".to_owned();
        state.settings.rest_direct_groups = vec!["🎮 Игры".to_owned(), "🤖 Нейронки".to_owned()];

        // 1. Rainbow Six explicitly -> 🎮 Игры
        state.prepend_blocks.push(AppRoutingBlock {
            id: "b1".into(),
            source_id: "exe_rainbowsix.exe".into(),
            name: "Rainbow Six".into(),
            category: "game".into(),
            target: "🎮 Игры".into(),
            kind: "app".into(),
            paused: false,
            rules: vec![AppRoutingRule {
                id: "r1".into(),
                rule_type: "PROCESS-NAME".into(),
                value: "RainbowSix.exe".into(),
                target: "🎮 Игры".into(),
                role: "game".into(),
                no_resolve: false,
            }],
        });
        // 2. ChatGPT explicitly -> 🤖 Нейронки
        state.prepend_blocks.push(AppRoutingBlock {
            id: "b2".into(),
            source_id: "openai".into(),
            name: "OpenAI".into(),
            category: "ai".into(),
            target: "🤖 Нейронки".into(),
            kind: "app".into(),
            paused: false,
            rules: vec![AppRoutingRule {
                id: "r2".into(),
                rule_type: "DOMAIN-SUFFIX".into(),
                value: "openai.com".into(),
                target: "🤖 Нейронки".into(),
                role: "domain".into(),
                no_resolve: false,
            }],
        });
        // 3. Chrome inherits top target ("") -> 🛡️ VPN (must stay BELOW service domains)
        state.prepend_blocks.push(AppRoutingBlock {
            id: "b3".into(),
            source_id: "chrome".into(),
            name: "Chrome".into(),
            category: "app".into(),
            target: String::new(),
            kind: "app".into(),
            paused: false,
            rules: vec![AppRoutingRule {
                id: "r3".into(),
                rule_type: "PROCESS-NAME".into(),
                value: "chrome.exe".into(),
                target: String::new(),
                role: "app".into(),
                no_resolve: false,
            }],
        });
        // 4. Paused game -> must be skipped completely
        state.prepend_blocks.push(AppRoutingBlock {
            id: "b4".into(),
            source_id: "cs2".into(),
            name: "CS2".into(),
            category: "game".into(),
            target: "🎮 Игры".into(),
            kind: "app".into(),
            paused: true,
            rules: vec![AppRoutingRule {
                id: "r4".into(),
                rule_type: "PROCESS-NAME".into(),
                value: "cs2.exe".into(),
                target: "🎮 Игры".into(),
                role: "game".into(),
                no_resolve: false,
            }],
        });

        let counts = apply_app_routing_to_mapping(
            &mut cfg,
            &state,
            &[
                "D:\\CustomGame".into(),
                "C:\\Battlefield 1".into(),
                "C:\\Program Files (x86)\\Steam".into(),
                "D:\\Battle.net".into(),
                "D:\\Rockstar Games Launcher".into(),
                "D:\\Ubisoft Game Launcher".into(),
            ],
            &[],
            &[],
        );
        assert!(counts.is_some());

        // ZERO extra proxy-groups injected!
        let groups = cfg["proxy-groups"].as_sequence().unwrap();
        assert_eq!(groups.len(), original_group_count);
        assert!(
            !groups
                .iter()
                .any(|g| g["name"].as_str().is_some_and(is_legacy_mode_group))
        );
        assert_eq!(cfg["find-process-mode"].as_str(), Some("always"));

        let rules: Vec<String> = cfg["rules"]
            .as_sequence()
            .unwrap()
            .iter()
            .filter_map(|v| v.as_str().map(str::to_owned))
            .collect();

        // Final MATCH -> 🛡️ VPN
        assert_eq!(rules.last().unwrap(), "MATCH,🛡️ VPN");

        // Paused block must NOT appear
        assert!(!rules.iter().any(|r| r == "PROCESS-NAME,cs2.exe,🎮 Игры"));

        // Launcher directories are never injected into Layer 2 game folders
        assert!(!rules.iter().any(|r| r.contains("Rockstar Games Launcher")));
        assert!(!rules.iter().any(|r| r.contains("Ubisoft Game Launcher([")));
        assert!(!rules.iter().any(|r| r.contains(r"Program Files \(x86\)[\\/]Steam")));

        // Custom non-standard game dirs are merged into ONE compact regex rule targeting DIRECT
        let custom_game_rules: Vec<&String> = rules
            .iter()
            .filter(|r| r.contains(r"D:[\\/]CustomGame") || r.contains(r"C:[\\/]Battlefield 1"))
            .collect();
        assert_eq!(custom_game_rules.len(), 1);
        assert!(custom_game_rules[0].ends_with(",DIRECT"));

        // Explicit overrides (Layer 1) beat catch-all games (Layer 2) and rewritten AI group (Layer 3)
        let openai_pos = rules
            .iter()
            .position(|r| r == "DOMAIN-SUFFIX,openai.com,🤖 Нейронки")
            .unwrap();
        let r6_pos = rules
            .iter()
            .position(|r| r == "PROCESS-NAME,RainbowSix.exe,🎮 Игры")
            .unwrap();
        let game_folder_pos = rules
            .iter()
            .position(|r| r.contains(r"D:[\\/]CustomGame") && r.ends_with(",DIRECT"))
            .unwrap();
        let game_fallback_pos = rules
            .iter()
            .position(|r| r.starts_with("PROCESS-NAME-REGEX,") && r.contains("EasyAntiCheat") && r.ends_with(",DIRECT"))
            .unwrap();
        // Other AI rewritten to DIRECT, while YouTube & Discord remain untouched!
        let adblock_pos = rules
            .iter()
            .position(|r| r == "RULE-SET,category-ads,REJECT-DROP")
            .unwrap();
        let ai_direct_pos = rules.iter().position(|r| r == "RULE-SET,ai,DIRECT").unwrap();
        let yt_pos = rules.iter().position(|r| r == "RULE-SET,youtube,📺 Youtube").unwrap();
        let discord_pos = rules.iter().position(|r| r == "RULE-SET,discord,💬 Discord").unwrap();
        let launcher_pos = rules
            .iter()
            .position(|r| r.starts_with("PROCESS-NAME-REGEX,") && r.contains("steam\\.exe") && r.ends_with(",DIRECT"))
            .unwrap();
        let quic_pos = rules
            .iter()
            .position(|r| r == "AND,((NETWORK,UDP),(DST-PORT,443)),REJECT-DROP")
            .unwrap();
        let chrome_pos = rules
            .iter()
            .position(|r| r == "PROCESS-NAME,chrome.exe,🛡️ VPN")
            .unwrap();

        assert!(openai_pos < r6_pos);
        assert!(r6_pos < game_folder_pos);
        assert!(game_folder_pos < game_fallback_pos);
        assert!(game_fallback_pos < adblock_pos);
        assert!(adblock_pos < ai_direct_pos);
        assert!(ai_direct_pos < yt_pos);
        assert!(yt_pos < discord_pos);
        assert!(discord_pos < launcher_pos);
        assert!(launcher_pos < quic_pos);
        assert!(quic_pos < chrome_pos);
        assert!(rules.contains(&"RULE-SET,games,DIRECT".to_owned()));
        assert!(rules.contains(&"DOMAIN-SUFFIX,steamcontent.com,DIRECT".to_owned()));
    }

    #[test]
    fn ignore_mode_returns_none_and_profile_mode_injects_zero_game_bloat() {
        let mut cfg_ignore = sample_profile_mapping();
        let mut state_ignore = AppRoutingState::default();
        state_ignore.enabled = Some(true);
        state_ignore.settings.list_action = "ignore".to_owned();
        assert!(
            apply_app_routing_to_mapping(&mut cfg_ignore, &state_ignore, &["D:\\CustomGame".into()], &[], &[])
                .is_none()
        );

        // Direct mode + profile rest -> listed app goes DIRECT, ZERO extra game folders / wls-games-direct / steamcontent
        let mut cfg = sample_profile_mapping();
        let mut state = AppRoutingState::default();
        state.enabled = Some(true);
        state.settings.list_action = "direct".to_owned();
        state.settings.rest_mode = "profile".to_owned();
        state.prepend_blocks.push(AppRoutingBlock {
            id: "b1".into(),
            source_id: "bank".into(),
            name: "BankApp".into(),
            category: "app".into(),
            target: String::new(),
            kind: "app".into(),
            paused: false,
            rules: vec![AppRoutingRule {
                id: "r1".into(),
                rule_type: "PROCESS-NAME".into(),
                value: "bank.exe".into(),
                target: String::new(),
                role: "app".into(),
                no_resolve: false,
            }],
        });

        let counts = apply_app_routing_to_mapping(&mut cfg, &state, &["D:\\CustomGame".into()], &[], &[]);
        assert!(counts.is_some());
        let rules: Vec<String> = cfg["rules"]
            .as_sequence()
            .unwrap()
            .iter()
            .filter_map(|v| v.as_str().map(str::to_owned))
            .collect();

        assert!(rules.contains(&"PROCESS-NAME,bank.exe,DIRECT".to_owned()));
        assert!(!rules.iter().any(|r| r.contains("wls-games-direct")));
        assert!(!rules.iter().any(|r| r.contains("wls-torrents")));
        assert!(!rules.iter().any(|r| r.contains("CustomGame")));
        assert!(!rules.iter().any(|r| r.contains("steamcontent.com")));
        // Original profile game & service rules stay untouched
        assert!(rules.contains(&"RULE-SET,games,🎮 Игры".to_owned()));
        assert!(rules.contains(&"RULE-SET,ai,🤖 Нейронки".to_owned()));
        assert_eq!(rules.last().unwrap(), "MATCH,🛡️ VPN");
    }

    #[test]
    fn all_direct_general_whitelist_redirects_games_and_disabled_services_to_direct() {
        let mut cfg = sample_profile_mapping();
        let mut state = AppRoutingState::default();
        state.enabled = Some(true);
        state.settings.list_action = "proxy".to_owned();
        state.settings.default_target = "🛡️ VPN".to_owned();
        state.settings.rest_mode = "all_direct".to_owned();
        state.settings.strict_general_whitelist = true;
        // Keep only YouTube & AI; disable Discord!
        state.settings.keep_services_custom = true;
        state.settings.keep_services = vec!["📺 Youtube".to_owned(), "🤖 Нейронки".to_owned()];
        state.prepend_blocks.push(AppRoutingBlock {
            id: "b1".into(),
            source_id: "r6".into(),
            name: "R6".into(),
            category: "game".into(),
            target: "🎮 Игры".into(),
            kind: "app".into(),
            paused: false,
            rules: vec![AppRoutingRule {
                id: "r1".into(),
                rule_type: "PROCESS-NAME".into(),
                value: "RainbowSix.exe".into(),
                target: "🎮 Игры".into(),
                role: "game".into(),
                no_resolve: false,
            }],
        });

        apply_app_routing_to_mapping(&mut cfg, &state, &["D:\\CustomGame".into()], &[], &[]);
        let rules: Vec<String> = cfg["rules"]
            .as_sequence()
            .unwrap()
            .iter()
            .filter_map(|v| v.as_str().map(str::to_owned))
            .collect();

        assert_eq!(rules.last().unwrap(), "MATCH,DIRECT");
        // Chosen game goes to 🎮 Игры, subscription games & disabled Discord redirected to DIRECT!
        assert!(rules.contains(&"PROCESS-NAME,RainbowSix.exe,🎮 Игры".to_owned()));
        assert!(rules.contains(&"RULE-SET,games,DIRECT".to_owned()));
        assert!(rules.contains(&"RULE-SET,discord,DIRECT".to_owned()));
        // Enabled services stay intact!
        assert!(rules.contains(&"RULE-SET,youtube,📺 Youtube".to_owned()));
        assert!(rules.contains(&"RULE-SET,ai,🤖 Нейронки".to_owned()));
        // Strict mode omitted subscription's general telegram -> 🛡️ VPN rule
        assert!(!rules.contains(&"RULE-SET,telegram,🛡️ VPN".to_owned()));
        // No redundant catch-all game folder scan in all_direct (MATCH,DIRECT handles unknown games natively!)
        assert!(!rules.iter().any(|r| r.contains("CustomGame")));
        assert!(!rules.iter().any(|r| r.contains("wls-games-direct")));
    }

    #[test]
    fn preserves_native_match_direct_on_split_tunneling_profile() {
        let yaml = r#"
proxies:
  - name: LV
    type: vless
    server: 1.2.3.4
    port: 443
proxy-groups:
  - name: "🛡️ VPN"
    type: select
    proxies: [LV]
rules:
  - GEOIP,private,DIRECT,no-resolve
  - RULE-SET,blocked,🛡️ VPN
  - MATCH,DIRECT
"#;
        let mut cfg = serde_yaml_ng::from_str::<Mapping>(yaml).unwrap();
        let mut state = AppRoutingState::default();
        state.enabled = Some(true);
        state.settings.list_action = "proxy".to_owned();
        state.settings.default_target = "🛡️ VPN".to_owned();
        state.settings.rest_mode = "profile".to_owned();
        state.prepend_blocks.push(AppRoutingBlock {
            id: "b1".into(),
            source_id: "cursor".into(),
            name: "Cursor".into(),
            category: "app".into(),
            target: String::new(),
            kind: "app".into(),
            paused: false,
            rules: vec![AppRoutingRule {
                id: "r1".into(),
                rule_type: "PROCESS-NAME".into(),
                value: "Cursor.exe".into(),
                target: String::new(),
                role: "app".into(),
                no_resolve: false,
            }],
        });

        apply_app_routing_to_mapping(&mut cfg, &state, &[], &[], &[]);
        let rules: Vec<String> = cfg["rules"]
            .as_sequence()
            .unwrap()
            .iter()
            .filter_map(|v| v.as_str().map(str::to_owned))
            .collect();

        assert!(rules.contains(&"PROCESS-NAME,Cursor.exe,🛡️ VPN".to_owned()));
        assert!(rules.contains(&"RULE-SET,blocked,🛡️ VPN".to_owned()));
        // Preserves native MATCH,DIRECT instead of flipping to MATCH,🛡️ VPN!
        assert_eq!(rules.last().unwrap(), "MATCH,DIRECT");
        // Profile already has GEOIP,private,DIRECT -> no duplicate 10 RFC1918 CIDRs!
        assert!(rules.contains(&"GEOIP,private,DIRECT,no-resolve".to_owned()));
        assert!(!rules.contains(&"IP-CIDR,192.168.0.0/16,DIRECT,no-resolve".to_owned()));
    }

    #[test]
    fn migrates_v3_state_to_v4_preserving_overrides_and_converting_defaults_to_inherit() {
        let mut v3 = AppRoutingState::default();
        v3.settings.schema_version = 3;
        v3.settings.general_mode = "all".to_owned();
        v3.settings.games_mode = "direct".to_owned();
        v3.settings.games_group = "🎮 Игры".to_owned();
        v3.settings.default_target = "🛡️ VPN".to_owned();
        v3.prepend_blocks.push(AppRoutingBlock {
            id: "b1".into(),
            source_id: "tg".into(),
            name: "Telegram".into(),
            category: "app".into(),
            target: "🛡️ VPN".into(),
            kind: "app".into(),
            paused: false,
            rules: vec![AppRoutingRule {
                id: "r1".into(),
                rule_type: "PROCESS-NAME".into(),
                value: "Telegram.exe".into(),
                target: "🛡️ VPN".into(),
                role: "app".into(),
                no_resolve: false,
            }],
        });
        v3.prepend_blocks.push(AppRoutingBlock {
            id: "b2".into(),
            source_id: "r6".into(),
            name: "R6".into(),
            category: "game".into(),
            target: "🎮 Игры".into(),
            kind: "app".into(),
            paused: false,
            rules: vec![AppRoutingRule {
                id: "r2".into(),
                rule_type: "PROCESS-NAME".into(),
                value: "RainbowSix.exe".into(),
                target: "🎮 Игры".into(),
                role: "game".into(),
                no_resolve: false,
            }],
        });

        let migrated = crate::cmd::app_routing::normalize_app_routing_state(v3);
        assert_eq!(migrated.settings.schema_version, 4);
        assert_eq!(migrated.settings.list_action, "proxy");
        assert_eq!(migrated.settings.rest_mode, "groups_direct");
        assert_eq!(migrated.settings.rest_direct_groups, vec!["🎮 Игры".to_owned()]);
        // Default-targeted block becomes inheriting ("")
        assert_eq!(migrated.prepend_blocks[0].target, "");
        assert_eq!(migrated.prepend_blocks[0].rules[0].target, "");
        // Explicit override block preserves its target!
        assert_eq!(migrated.prepend_blocks[1].target, "🎮 Игры");
    }

    #[test]
    fn handles_profile_without_private_ips_provider_and_multi_modifier_rules() {
        let mut cfg = sample_profile_mapping();
        cfg.get_mut("rule-providers")
            .unwrap()
            .as_mapping_mut()
            .unwrap()
            .remove("private-ips");
        cfg.get_mut("rules")
            .unwrap()
            .as_sequence_mut()
            .unwrap()
            .push(Value::String("IP-CIDR,1.1.1.1/32,DIRECT,src,no-resolve".to_owned()));

        let mut state = AppRoutingState::default();
        state.enabled = Some(true);

        apply_app_routing_to_mapping(&mut cfg, &state, &[], &[], &[]);
        let rules: Vec<String> = cfg["rules"]
            .as_sequence()
            .unwrap()
            .iter()
            .filter_map(|v| v.as_str().map(str::to_owned))
            .collect();

        assert!(!rules.iter().any(|r| r.contains("RULE-SET,private-ips")));
        assert!(rules.contains(&"IP-CIDR,192.168.0.0/16,DIRECT,no-resolve".to_owned()));
        assert!(rules.contains(&"IP-CIDR6,fe80::/10,DIRECT,no-resolve".to_owned()));
        assert!(rules.contains(&"IP-CIDR,1.1.1.1/32,DIRECT,src,no-resolve".to_owned()));
    }

    #[test]
    fn parses_multi_modifier_rules_accurately() {
        let parsed = parse_rule_str("IP-CIDR,10.0.0.1/32,DIRECT,src,no-resolve").unwrap();
        assert_eq!(parsed.rule_type, "IP-CIDR");
        assert_eq!(parsed.value, "10.0.0.1/32");
        assert_eq!(parsed.target, "DIRECT");
        assert_eq!(parsed.modifiers, vec!["src", "no-resolve"]);
        assert_eq!(
            rebuild_rule(&parsed.rule_type, parsed.value, "PROXY", &parsed.modifiers),
            "IP-CIDR,10.0.0.1/32,PROXY,src,no-resolve"
        );
    }
}
