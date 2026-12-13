use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_yaml_ng::Value;
use tokio::fs;

use super::{CmdResult, StringifyErr as _, WithErrorCode as _, coded_error};
use crate::cmd::validate::{ValidationNoticeTarget, handle_validation_notice};
use crate::config::profiles::{PROFILE_WRITE_LOCK, append_profile, patch_profile_item};
use crate::config::{Config, PrfItem, from_rules};
use crate::core::{CoreManager, handle, validate::ValidationOutcome};
use crate::process::AsyncHandler;
use crate::utils::dirs;
use clash_verge_config_render::SeqMap;
use clash_verge_logging::{Type, logging};

use crate::enhance::app_routing::{
    GAMES_SYNTHETIC_GROUP, PreviewOutcome, ProfileRoutingTopology, build_preview_for_profile, inspect_profile_topology,
    should_scan_game_dirs,
};

const APP_ROUTING_FILE: &str = "app_routing.json";
pub const APP_ROUTING_SCHEMA_VERSION: u32 = 4;

const fn default_legacy_schema_version() -> u32 {
    0
}

const fn default_true() -> bool {
    true
}

fn default_list_action() -> String {
    "proxy".to_owned()
}

fn default_rest_mode() -> String {
    "profile".to_owned()
}

fn default_unified_mode() -> String {
    "unified".to_owned()
}

fn default_general_mode() -> String {
    "all".to_owned()
}

fn default_games_mode() -> String {
    "follow_group".to_owned()
}

fn default_target_str() -> String {
    "PROXY".to_owned()
}

fn default_match_mode_str() -> String {
    "process".to_owned()
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DetectedExecutable {
    pub name: String,
    pub path: String,
    pub source: String,
    pub running: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct DetectedGameInstall {
    pub id: String,
    pub name: String,
    pub source: String,
    pub steam_app_id: Option<String>,
    pub install_dir: String,
    pub executables: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppScanResult {
    pub platform: String,
    pub executables: Vec<DetectedExecutable>,
    pub games: Vec<DetectedGameInstall>,
    pub running_names: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FolderScanExe {
    pub name: String,
    pub rel_path: String,
    pub full_path: String,
    pub depth: usize,
    pub checked: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FolderScanResult {
    pub folder_name: String,
    pub folder_path: String,
    pub folder_regex: String,
    pub main_exes: Vec<FolderScanExe>,
    pub util_exes: Vec<FolderScanExe>,
    pub detected_anticheats: Vec<String>,
    pub total_files: usize,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppIconRequest {
    pub key: String,
    pub exe_path: Option<String>,
    pub install_dir: Option<String>,
    pub exe_names: Vec<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppIconResult {
    pub key: String,
    pub data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppRoutingRule {
    pub id: String,
    pub rule_type: String,
    pub value: String,
    pub target: String,
    pub role: String,
    pub no_resolve: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppRoutingBlock {
    pub id: String,
    pub source_id: String,
    pub name: String,
    pub category: String,
    pub target: String,
    pub kind: String,
    #[serde(default)]
    pub paused: bool,
    pub rules: Vec<AppRoutingRule>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(default, rename_all = "camelCase")]
pub struct AppRoutingSettings {
    #[serde(default = "default_legacy_schema_version")]
    pub schema_version: u32,
    #[serde(default = "default_list_action")]
    pub list_action: String,
    #[serde(default = "default_rest_mode")]
    pub rest_mode: String,
    #[serde(default)]
    pub rest_direct_groups: Vec<String>,
    #[serde(default = "default_unified_mode")]
    pub whitelist_mode: String,
    #[serde(default = "default_general_mode")]
    pub general_mode: String,
    #[serde(default = "default_games_mode")]
    pub games_mode: String,
    #[serde(default = "default_target_str")]
    pub default_target: String,
    #[serde(default = "default_match_mode_str")]
    pub match_mode: String,
    pub add_launcher: bool,
    pub add_anticheat: bool,
    pub main_group: String,
    pub games_group: String,
    pub keep_services: Vec<String>,
    pub keep_services_custom: bool,
    pub strict_general_whitelist: bool,
    #[serde(default = "default_true")]
    pub steam_downloads_direct: bool,
    #[serde(default = "default_true")]
    pub use_online_games_provider: bool,
    pub custom_game_folders: Vec<String>,
    #[serde(default = "default_true")]
    pub game_dns_hygiene: bool,
}

impl Default for AppRoutingSettings {
    fn default() -> Self {
        Self {
            schema_version: APP_ROUTING_SCHEMA_VERSION,
            list_action: "proxy".to_owned(),
            rest_mode: "profile".to_owned(),
            rest_direct_groups: Vec::new(),
            whitelist_mode: "unified".to_owned(),
            general_mode: "all".to_owned(),
            games_mode: "follow_group".to_owned(),
            default_target: "PROXY".to_owned(),
            match_mode: "process".to_owned(),
            add_launcher: false,
            add_anticheat: false,
            main_group: String::new(),
            games_group: String::new(),
            keep_services: Vec::new(),
            keep_services_custom: false,
            strict_general_whitelist: false,
            steam_downloads_direct: true,
            use_online_games_provider: true,
            custom_game_folders: Vec::new(),
            game_dns_hygiene: true,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(default, rename_all = "camelCase")]
pub struct AppRoutingState {
    pub enabled: Option<bool>,
    pub settings: AppRoutingSettings,
    pub prepend_blocks: Vec<AppRoutingBlock>,
    pub append_blocks: Vec<AppRoutingBlock>,
    pub detected_game_dirs: Vec<String>,
    pub applied_prepend_lines: Vec<String>,
    pub applied_append_lines: Vec<String>,
    pub last_profile_uid: Option<String>,
    pub last_applied_at: Option<i64>,
}

fn migrate_legacy_schema(state: &mut AppRoutingState) {
    if state.settings.schema_version < 2 {
        match state.settings.whitelist_mode.as_str() {
            "general" => {
                state.settings.general_mode = "whitelist".to_owned();
                state.settings.games_mode = "direct".to_owned();
            }
            "games" => {
                state.settings.general_mode = "all".to_owned();
                state.settings.games_mode = "direct".to_owned();
            }
            "manual" => {
                state.settings.general_mode = "all".to_owned();
                state.settings.games_mode = "off".to_owned();
            }
            _ => {
                state.settings.games_mode = "follow_group".to_owned();
            }
        }
        state.settings.schema_version = 3;
    } else if state.settings.schema_version < 3 {
        if state.settings.whitelist_mode == "manual" {
            state.settings.general_mode = "all".to_owned();
            state.settings.games_mode = "off".to_owned();
        } else {
            state.settings.games_mode = match state.settings.games_mode.as_str() {
                "pass" => "off".to_owned(),
                "direct" => "direct".to_owned(),
                _ => "follow_group".to_owned(),
            };
        }
        state.settings.schema_version = 3;
    }

    if state.settings.schema_version < APP_ROUTING_SCHEMA_VERSION {
        let old_default_target = state.settings.default_target.trim().to_owned();
        let all_direct_legacy = old_default_target.eq_ignore_ascii_case("DIRECT")
            && state
                .prepend_blocks
                .iter()
                .all(|b| b.target.trim().is_empty() || b.target.eq_ignore_ascii_case("DIRECT"));

        if all_direct_legacy {
            state.settings.list_action = "direct".to_owned();
            state.settings.default_target = "PROXY".to_owned();
        } else {
            state.settings.list_action = "proxy".to_owned();
        }

        if state.settings.general_mode == "whitelist" && state.settings.list_action != "direct" {
            state.settings.rest_mode = "all_direct".to_owned();
            state.settings.rest_direct_groups.clear();
        } else if state.settings.games_mode == "direct" {
            state.settings.rest_mode = "groups_direct".to_owned();
            let game_grp = state.settings.games_group.trim();
            state.settings.rest_direct_groups = vec![if game_grp.is_empty() {
                GAMES_SYNTHETIC_GROUP.to_owned()
            } else {
                game_grp.to_owned()
            }];
        } else {
            state.settings.rest_mode = "profile".to_owned();
            state.settings.rest_direct_groups.clear();
        }

        // Convert blocks whose target matched the old default_target into inheriting blocks ("")
        // so switching the top sentence immediately updates them without changing effective behavior.
        if !old_default_target.is_empty() {
            for blk in state.prepend_blocks.iter_mut().chain(state.append_blocks.iter_mut()) {
                if blk.target.trim().eq_ignore_ascii_case(&old_default_target) {
                    blk.target.clear();
                    for rule in &mut blk.rules {
                        if rule.target.trim().eq_ignore_ascii_case(&old_default_target) {
                            rule.target.clear();
                        }
                    }
                }
            }
        }

        state.settings.schema_version = APP_ROUTING_SCHEMA_VERSION;
    }
}

fn clean_block_targets(blocks: &mut [AppRoutingBlock]) {
    let strip_legacy = |t: &mut String| {
        if matches!(t.as_str(), "🔀 Режим общего VPN" | "🎮 Режим игр") {
            t.clear();
        }
    };
    for blk in blocks {
        strip_legacy(&mut blk.target);
        if blk.target.trim().is_empty() {
            blk.target.clear();
            for rule in &mut blk.rules {
                rule.target.clear();
            }
        } else {
            for rule in &mut blk.rules {
                strip_legacy(&mut rule.target);
            }
        }
    }
}

pub fn normalize_app_routing_state(mut state: AppRoutingState) -> AppRoutingState {
    if state.enabled.is_none() {
        let was_applied = state.last_applied_at.is_some()
            || !state.applied_prepend_lines.is_empty()
            || !state.applied_append_lines.is_empty();
        state.enabled = Some(was_applied);
    }

    migrate_legacy_schema(&mut state);

    // Enforce v4 invariants cleanly
    state.settings.whitelist_mode = "unified".to_owned();
    if !matches!(state.settings.list_action.as_str(), "ignore" | "direct" | "proxy") {
        state.settings.list_action = "proxy".to_owned();
    }
    if !matches!(
        state.settings.rest_mode.as_str(),
        "profile" | "all_direct" | "groups_direct"
    ) {
        state.settings.rest_mode = "profile".to_owned();
    }

    let mut seen_groups = HashSet::new();
    let mut cleaned_groups = Vec::new();
    for g in &state.settings.rest_direct_groups {
        let trimmed = g.trim();
        if trimmed.is_empty()
            || trimmed.eq_ignore_ascii_case("DIRECT")
            || matches!(trimmed, "🔀 Режим общего VPN" | "🎮 Режим игр")
        {
            continue;
        }
        if seen_groups.insert(trimmed.to_owned()) {
            cleaned_groups.push(trimmed.to_owned());
        }
    }
    state.settings.rest_direct_groups = cleaned_groups;

    if state.settings.list_action == "direct" && state.settings.rest_mode == "all_direct" {
        state.settings.rest_mode = "profile".to_owned();
    }
    if state.settings.rest_mode == "groups_direct" && state.settings.rest_direct_groups.is_empty() {
        state.settings.rest_mode = "profile".to_owned();
    }
    if state.settings.rest_mode != "groups_direct" {
        state.settings.rest_direct_groups.clear();
    }

    state.settings.general_mode = if state.settings.rest_mode == "all_direct" {
        "whitelist".to_owned()
    } else {
        "all".to_owned()
    };
    state.settings.games_mode = if state.settings.rest_mode == "groups_direct" {
        "direct".to_owned()
    } else {
        "off".to_owned()
    };

    if matches!(
        state.settings.default_target.as_str(),
        "🔀 Режим общего VPN" | "🎮 Режим игр"
    ) || (state.settings.list_action == "proxy" && state.settings.default_target.eq_ignore_ascii_case("DIRECT"))
    {
        state.settings.default_target = "PROXY".to_owned();
    }
    clean_block_targets(&mut state.prepend_blocks);
    clean_block_targets(&mut state.append_blocks);

    state
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ApplyAppRoutingOutcome {
    pub validation: ValidationOutcome,
    pub profile_uid: String,
    pub profile_name: String,
    pub rules_uid: String,
    pub applied_count: usize,
}

fn app_routing_state_path() -> CmdResult<PathBuf> {
    let dir = dirs::app_home_dir().with_error_code("APP_ROUTING_STATE_FAILED")?;
    Ok(dir.join(APP_ROUTING_FILE))
}

pub async fn read_state_file() -> CmdResult<AppRoutingState> {
    let path = app_routing_state_path()?;
    match fs::try_exists(&path).await {
        Ok(true) => {}
        Ok(false) => return Ok(normalize_app_routing_state(AppRoutingState::default())),
        Err(err) => {
            return Err(coded_error(
                "APP_ROUTING_STATE_FAILED",
                format!("failed to check {}: {err}", path.display()),
            ));
        }
    }

    let raw = fs::read_to_string(&path)
        .await
        .with_error_code("APP_ROUTING_STATE_FAILED")?;
    if raw.trim().is_empty() {
        return Ok(normalize_app_routing_state(AppRoutingState::default()));
    }
    let parsed = serde_json::from_str::<AppRoutingState>(&raw).with_error_code("APP_ROUTING_STATE_FAILED")?;
    Ok(normalize_app_routing_state(parsed))
}

async fn write_state_file(state: &AppRoutingState) -> CmdResult {
    let path = app_routing_state_path()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .await
            .with_error_code("APP_ROUTING_STATE_FAILED")?;
    }
    let json = serde_json::to_string_pretty(state).with_error_code("APP_ROUTING_STATE_FAILED")?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json.as_bytes())
        .await
        .with_error_code("APP_ROUTING_STATE_FAILED")?;
    if let Err(err) = fs::rename(&tmp, &path).await {
        let _ = fs::remove_file(&tmp).await;
        return Err(coded_error(
            "APP_ROUTING_STATE_FAILED",
            format!("failed to save {}: {err}", path.display()),
        ));
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn scan_installed_apps() -> CmdResult<AppScanResult> {
    let result = AsyncHandler::spawn_blocking(platform::scan_installed_apps)
        .await
        .with_error_code("APP_ROUTING_SCAN_FAILED")?;

    // Persist discovered game directories silently so background profile reloads keep them.
    if let Ok(mut state) = read_state_file().await {
        let next_dirs = collect_unique_dirs(
            state
                .detected_game_dirs
                .iter()
                .map(String::as_str)
                .chain(result.games.iter().map(|g| g.install_dir.as_str())),
        );
        if next_dirs != state.detected_game_dirs {
            state.detected_game_dirs = next_dirs;
            let _ = write_state_file(&state).await;
        }
    }

    Ok(result)
}

pub fn collect_unique_dirs<'a>(dirs: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in dirs {
        let trimmed = raw.trim().trim_end_matches(['/', '\\']);
        if trimmed.is_empty() {
            continue;
        }
        let key = trimmed.replace('/', "\\").to_ascii_lowercase();
        if seen.insert(key) {
            out.push(trimmed.replace('/', "\\"));
        }
    }
    out.sort_by_key(|d| d.to_ascii_lowercase());
    out
}

pub async fn scan_game_install_dirs_fast_async() -> Vec<String> {
    AsyncHandler::spawn_blocking(platform::scan_game_install_dirs_fast)
        .await
        .unwrap_or_default()
}

#[tauri::command]
#[specta::specta]
pub async fn scan_custom_folder(folder_path: String) -> CmdResult<FolderScanResult> {
    AsyncHandler::spawn_blocking(move || scan_folder_sync(&folder_path))
        .await
        .with_error_code("APP_ROUTING_FOLDER_SCAN_FAILED")?
}

#[tauri::command]
#[specta::specta]
pub async fn resolve_app_icons(requests: Vec<AppIconRequest>) -> CmdResult<Vec<AppIconResult>> {
    AsyncHandler::spawn_blocking(move || platform::resolve_app_icons(requests))
        .await
        .with_error_code("APP_ROUTING_ICONS_FAILED")
}

#[tauri::command]
#[specta::specta]
pub async fn fetch_app_routing_text(urls: Vec<String>) -> CmdResult<String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    let client = CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .user_agent("Clash-Verge-Plus/2.6.0")
            .build()
            .unwrap_or_default()
    });

    let mut last_err = "no urls provided".to_owned();
    for url in urls {
        let trimmed = url.trim();
        if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
            continue;
        }
        match client.get(trimmed).send().await {
            Ok(resp) if resp.status().is_success() => match resp.text().await {
                Ok(body) => return Ok(body),
                Err(err) => last_err = err.to_string(),
            },
            Ok(resp) => last_err = format!("HTTP {}", resp.status()),
            Err(err) => last_err = err.to_string(),
        }
    }

    Err(coded_error("APP_ROUTING_FETCH_FAILED", last_err))
}

#[tauri::command]
#[specta::specta]
pub async fn get_app_routing_state() -> CmdResult<AppRoutingState> {
    read_state_file().await
}

#[tauri::command]
#[specta::specta]
pub async fn save_app_routing_state(state: AppRoutingState) -> CmdResult {
    let normalized = normalize_app_routing_state(state);
    write_state_file(&normalized).await
}

#[tauri::command]
#[specta::specta]
pub async fn get_app_routing_topology(profile_uid: Option<String>) -> CmdResult<ProfileRoutingTopology> {
    inspect_profile_topology(profile_uid.as_deref())
        .await
        .with_error_code("APP_ROUTING_TOPOLOGY_FAILED")
}

#[tauri::command]
#[specta::specta]
pub async fn preview_app_routing_yaml(
    profile_uid: Option<String>,
    state: AppRoutingState,
) -> CmdResult<PreviewOutcome> {
    let mut normalized = normalize_app_routing_state(state);
    if should_scan_game_dirs(&normalized, None) {
        let fast_dirs = scan_game_install_dirs_fast_async().await;
        normalized.detected_game_dirs = collect_unique_dirs(
            normalized
                .detected_game_dirs
                .iter()
                .map(String::as_str)
                .chain(fast_dirs.iter().map(String::as_str)),
        );
    }
    build_preview_for_profile(profile_uid.as_deref(), &normalized)
        .await
        .with_error_code("APP_ROUTING_PREVIEW_FAILED")
}

fn merge_managed_rules(
    existing: Vec<Value>,
    previously_managed: &[String],
    new_rules: &[String],
    prepend_new: bool,
) -> Vec<Value> {
    let old_set: HashSet<&str> = previously_managed.iter().map(String::as_str).collect();
    let new_set: HashSet<&str> = new_rules.iter().map(String::as_str).collect();

    let preserved: Vec<Value> = existing
        .into_iter()
        .filter(|val| match val.as_str() {
            Some(line) => !old_set.contains(line) && !new_set.contains(line),
            None => true,
        })
        .collect();

    let mut seen_new = HashSet::new();
    let fresh: Vec<Value> = new_rules
        .iter()
        .filter(|line| !line.trim().is_empty() && seen_new.insert(line.as_str()))
        .map(|line| Value::String(line.clone()))
        .collect();

    let mut result = Vec::with_capacity(fresh.len() + preserved.len());
    if prepend_new {
        result.extend(fresh);
        result.extend(preserved);
    } else {
        result.extend(preserved);
        result.extend(fresh);
    }
    result
}

async fn resolve_or_create_rules_item(req_profile_uid: Option<&str>) -> CmdResult<(String, String, String, String)> {
    let (target_uid, profile_name, existing_rules_uid) = {
        let profiles = Config::profiles().await;
        let guard = profiles.latest_arc();
        let uid = match req_profile_uid.filter(|s| !s.trim().is_empty()) {
            Some(uid) => uid.to_owned(),
            None => guard
                .current
                .as_ref()
                .map(|s| s.as_str().to_owned())
                .ok_or_else(|| coded_error("APP_ROUTING_NO_PROFILE", "no active profile found"))?,
        };
        let item = guard.get_item(&uid).with_error_code("APP_ROUTING_NO_PROFILE")?;
        let name = item
            .name
            .as_ref()
            .map_or_else(|| uid.clone(), |s| s.as_str().to_owned());
        let rules_uid = item
            .current_rules()
            .map(|s| s.as_str().to_owned())
            .filter(|ruid| guard.get_item(ruid).is_ok());
        (uid, name, rules_uid)
    };

    if let Some(rules_uid) = existing_rules_uid {
        let file_name = {
            let profiles = Config::profiles().await;
            let guard = profiles.latest_arc();
            guard
                .get_item(&rules_uid)
                .with_error_code("APP_ROUTING_NO_PROFILE")?
                .file
                .as_ref()
                .map(|s| s.as_str().to_owned())
                .ok_or_else(|| coded_error("APP_ROUTING_NO_PROFILE", "rules file field is missing"))?
        };
        return Ok((target_uid, profile_name, rules_uid, file_name));
    }

    let mut rules_item = from_rules();
    let new_rules_uid = rules_item
        .uid
        .as_ref()
        .map(|s| s.as_str().to_owned())
        .ok_or_else(|| coded_error("APP_ROUTING_NO_PROFILE", "generated rules item has no uid"))?;
    let new_rules_file = rules_item
        .file
        .as_ref()
        .map(|s| s.as_str().to_owned())
        .ok_or_else(|| coded_error("APP_ROUTING_NO_PROFILE", "generated rules item has no file"))?;

    append_profile(&mut rules_item)
        .await
        .with_error_code("APP_ROUTING_APPLY_FAILED")?;

    let existing_option = {
        let profiles = Config::profiles().await;
        let guard = profiles.latest_arc();
        guard.get_item(&target_uid).ok().and_then(|item| item.option.clone())
    };
    let mut next_option = existing_option.unwrap_or_default();
    next_option.rules = Some(new_rules_uid.as_str().into());
    let patch = PrfItem {
        option: Some(next_option),
        ..PrfItem::default()
    };
    patch_profile_item(&target_uid, &patch)
        .await
        .with_error_code("APP_ROUTING_APPLY_FAILED")?;

    Ok((target_uid, profile_name, new_rules_uid, new_rules_file))
}

async fn restore_rules_file(path: &Path, original_content: &str, original_existed: bool) -> CmdResult {
    if original_existed {
        fs::write(path, original_content).await.stringify_err()
    } else {
        fs::remove_file(path).await.stringify_err()
    }
}

async fn apply_or_reset_internal(
    profile_uid: Option<String>,
    mut state: AppRoutingState,
    enabled: bool,
    prepend_lines: Vec<String>,
    append_lines: Vec<String>,
) -> CmdResult<ApplyAppRoutingOutcome> {
    let _profile_write_guard = PROFILE_WRITE_LOCK.lock().await;

    let (target_uid, profile_name, rules_uid, rules_file) =
        resolve_or_create_rules_item(profile_uid.as_deref()).await?;

    let profiles_dir = dirs::app_profiles_dir().with_error_code("APP_ROUTING_APPLY_FAILED")?;
    let rules_path = profiles_dir.join(&rules_file);
    let original_existed = fs::try_exists(&rules_path)
        .await
        .with_error_code("APP_ROUTING_APPLY_FAILED")?;
    let original_content = if original_existed {
        fs::read_to_string(&rules_path)
            .await
            .with_error_code("APP_ROUTING_APPLY_FAILED")?
    } else {
        String::new()
    };

    let prev_state = read_state_file().await.unwrap_or_default();
    let mut seq_map = if original_content.trim().is_empty() {
        SeqMap::default()
    } else {
        serde_yaml_ng::from_str::<SeqMap>(&original_content).unwrap_or_default()
    };

    state = normalize_app_routing_state(state);
    let effective_enabled = enabled && state.settings.list_action != "ignore";
    state.enabled = Some(effective_enabled);

    // Unified Rust enhancement handles rule layering directly — keep SeqMap clean of legacy managed flat lines.
    let _ = (prepend_lines, append_lines);
    let next_prepend: Vec<String> = Vec::new();
    let next_append: Vec<String> = Vec::new();

    seq_map.prepend = merge_managed_rules(seq_map.prepend, &prev_state.applied_prepend_lines, &next_prepend, true);
    seq_map.append = merge_managed_rules(seq_map.append, &prev_state.applied_append_lines, &next_append, false);

    if effective_enabled && should_scan_game_dirs(&state, None) {
        let fast_dirs = scan_game_install_dirs_fast_async().await;
        state.detected_game_dirs = collect_unique_dirs(
            state
                .detected_game_dirs
                .iter()
                .map(String::as_str)
                .chain(fast_dirs.iter().map(String::as_str)),
        );
    }

    state.applied_prepend_lines = next_prepend;
    state.applied_append_lines = next_append;
    state.last_profile_uid = Some(target_uid.clone());
    if effective_enabled {
        state.last_applied_at = Some(chrono::Utc::now().timestamp());
    }

    let next_yaml = serde_yaml_ng::to_string(&seq_map).with_error_code("APP_ROUTING_APPLY_FAILED")?;
    fs::write(&rules_path, next_yaml.as_bytes())
        .await
        .with_error_code("APP_ROUTING_APPLY_FAILED")?;
    write_state_file(&state).await?;

    let affects_runtime = {
        let profiles = Config::profiles().await;
        let guard = profiles.latest_arc();
        guard.current.as_ref().is_some_and(|cur| cur.as_str() == target_uid)
    };

    let validation = if affects_runtime {
        match CoreManager::global().update_config_forced().await {
            Ok(outcome) if outcome.is_valid() => {
                handle::Handle::refresh_clash();
                outcome
            }
            Ok(outcome) => {
                logging!(warn, Type::Cmd, "App routing validation failed: {}", outcome);
                restore_rules_file(&rules_path, &original_content, original_existed).await?;
                let _ = write_state_file(&prev_state).await;
                handle_validation_notice(&outcome, ValidationNoticeTarget::Runtime, "App Routing");
                return Ok(ApplyAppRoutingOutcome {
                    validation: outcome,
                    profile_uid: target_uid,
                    profile_name,
                    rules_uid,
                    applied_count: 0,
                });
            }
            Err(err) => {
                restore_rules_file(&rules_path, &original_content, original_existed).await?;
                let _ = write_state_file(&prev_state).await;
                return Err(coded_error("APP_ROUTING_APPLY_FAILED", err));
            }
        }
    } else {
        ValidationOutcome::Valid
    };

    let applied_count = if !effective_enabled {
        0
    } else {
        build_preview_for_profile(Some(&target_uid), &state)
            .await
            .map_or(0, |p| p.total_rule_count)
    };

    logging!(
        info,
        Type::Cmd,
        "App Routing (enabled={}) applied {} rules to profile {} ({})",
        effective_enabled,
        applied_count,
        profile_name,
        target_uid
    );

    Ok(ApplyAppRoutingOutcome {
        validation,
        profile_uid: target_uid,
        profile_name,
        rules_uid,
        applied_count,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn apply_app_routing_rules(
    profile_uid: Option<String>,
    state: AppRoutingState,
    prepend_lines: Vec<String>,
    append_lines: Vec<String>,
) -> CmdResult<ApplyAppRoutingOutcome> {
    apply_or_reset_internal(profile_uid, state, true, prepend_lines, append_lines).await
}

#[tauri::command]
#[specta::specta]
pub async fn ensure_profile_rules_uid(profile_uid: Option<String>) -> CmdResult<String> {
    let _profile_write_guard = PROFILE_WRITE_LOCK.lock().await;
    let (_, _, rules_uid, _) = resolve_or_create_rules_item(profile_uid.as_deref()).await?;
    Ok(rules_uid)
}

#[tauri::command]
#[specta::specta]
pub async fn reset_app_routing_rules(profile_uid: Option<String>) -> CmdResult<ApplyAppRoutingOutcome> {
    let mut state = read_state_file().await.unwrap_or_default();
    state.prepend_blocks.clear();
    state.append_blocks.clear();
    state.settings.list_action = "proxy".to_owned();
    state.settings.rest_mode = "profile".to_owned();
    state.settings.rest_direct_groups.clear();
    apply_or_reset_internal(profile_uid, state, false, Vec::new(), Vec::new()).await
}

fn is_junk_exe_name(name_lower: &str) -> bool {
    const SKIP_TOKENS: &[&str] = &[
        "unins",
        "uninstall",
        "dxsetup",
        "dxwebsetup",
        "vcredist",
        "vc_redist",
        "crashreport",
        "crashpad",
        "crashhandler",
        "unitycrashhandler",
        "unrealcefsubprocess",
        "cefprocess",
        "webhelper",
        "activationui",
        "touchup",
        "cleanup",
        "ue4prereq",
        "ueprereq",
        "prereq",
        "redist",
        "directx",
        "setup.exe",
        "installer",
        "updater",
        "physx",
        "openal",
    ];
    SKIP_TOKENS.iter().any(|tok| name_lower.contains(tok))
}

fn is_system_noise_exe(name_lower: &str) -> bool {
    const SYSTEM_NOISE: &[&str] = &[
        "[system process]",
        "system",
        "registry",
        "smss.exe",
        "csrss.exe",
        "wininit.exe",
        "services.exe",
        "lsass.exe",
        "svchost.exe",
        "dwm.exe",
        "conhost.exe",
        "winlogon.exe",
        "fontdrvhost.exe",
        "sihost.exe",
        "taskhostw.exe",
        "explorer.exe",
        "runtimebroker.exe",
        "searchhost.exe",
        "startmenuexperiencehost.exe",
        "shellexperiencehost.exe",
        "wmiprvse.exe",
        "dllhost.exe",
        "ctfmon.exe",
        "audiodg.exe",
        "spoolsv.exe",
        "securityhealthservice.exe",
        "msmpeng.exe",
        "nissrv.exe",
        "memory compression",
        "idle",
        "dashost.exe",
        "searchindexer.exe",
        "applicationframehost.exe",
        "textinputhost.exe",
        "widgetservice.exe",
        "widgets.exe",
        "smartscreen.exe",
        "openconsole.exe",
        "windowsterminal.exe",
        "powershell.exe",
        "pwsh.exe",
        "cmd.exe",
    ];
    SYSTEM_NOISE.contains(&name_lower)
}

fn escape_mihomo_regex_literal(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 8);
    for ch in raw.chars() {
        if matches!(
            ch,
            '.' | '*' | '+' | '?' | '^' | '$' | '{' | '}' | '(' | ')' | '|' | '[' | ']' | '\\'
        ) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

pub fn build_folder_regex(folder_name: &str) -> String {
    format!("(?i)[\\\\/]{}[\\\\/]", escape_mihomo_regex_literal(folder_name.trim()))
}

fn detect_anticheats_in_path(rel_lower: &str, name_lower: &str, out: &mut HashSet<&'static str>) {
    if rel_lower.contains("battleye") || name_lower.ends_with("_be.exe") || name_lower.contains("beservice") {
        out.insert("battleye");
    }
    if rel_lower.contains("easyanticheat") || name_lower.contains("_eac") {
        out.insert("eac");
    }
    if rel_lower.contains("pnkbstr") || rel_lower.contains("punkbuster") || rel_lower.contains("/pb/") {
        out.insert("punkbuster");
    }
    if rel_lower.contains("eaanticheat") || rel_lower.contains("javelin") {
        out.insert("ea_ac");
    }
    if rel_lower.contains("gameguard") || name_lower.contains("gamemon") {
        out.insert("gameguard");
    }
    if rel_lower.contains("vanguard") || name_lower == "vgc.exe" || name_lower == "vgtray.exe" {
        out.insert("vanguard");
    }
    if rel_lower.contains("faceit") || name_lower.contains("faceit") {
        out.insert("faceit");
    }
}

struct FolderWalkContext<'a> {
    root: &'a Path,
    total_files: usize,
    seen_exes: HashSet<String>,
    anticheats: HashSet<&'static str>,
    main_exes: Vec<FolderScanExe>,
    util_exes: Vec<FolderScanExe>,
}

fn walk_custom_folder(dir: &Path, depth: usize, max_depth: usize, ctx: &mut FolderWalkContext<'_>) {
    const MAX_SCANNED_FILES: usize = 20_000;
    if ctx.total_files >= MAX_SCANNED_FILES {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if ctx.total_files >= MAX_SCANNED_FILES {
            break;
        }
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if ft.is_dir() {
            let folder_lower = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if matches!(
                folder_lower.as_str(),
                "$recycle.bin" | "windows" | "temp" | "cache" | "logs" | "crashdumps" | ".git" | "node_modules"
            ) {
                continue;
            }
            let rel_lower = path
                .strip_prefix(ctx.root)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/")
                .to_ascii_lowercase();
            detect_anticheats_in_path(&rel_lower, "", &mut ctx.anticheats);
            if depth < max_depth {
                walk_custom_folder(&path, depth + 1, max_depth, ctx);
            }
            continue;
        }
        if !ft.is_file() {
            continue;
        }

        ctx.total_files += 1;
        let file_name = entry.file_name().to_string_lossy().into_owned();
        let name_lower = file_name.to_ascii_lowercase();
        let rel = path
            .strip_prefix(ctx.root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        let rel_lower = rel.to_ascii_lowercase();

        detect_anticheats_in_path(&rel_lower, &name_lower, &mut ctx.anticheats);

        if !(name_lower.ends_with(".exe") || name_lower.ends_with(".des")) || !ctx.seen_exes.insert(name_lower.clone())
        {
            continue;
        }

        let is_util = is_junk_exe_name(&name_lower);
        let item = FolderScanExe {
            name: file_name,
            rel_path: rel,
            full_path: path.to_string_lossy().into_owned(),
            depth,
            checked: !is_util,
        };
        if is_util {
            ctx.util_exes.push(item);
        } else {
            ctx.main_exes.push(item);
        }
    }
}

fn scan_folder_sync(raw_path: &str) -> CmdResult<FolderScanResult> {
    let trimmed = raw_path.trim().trim_matches('"');
    let root = PathBuf::from(trimmed);
    if !root.is_dir() {
        return Err(coded_error(
            "APP_ROUTING_FOLDER_SCAN_FAILED",
            format!("folder does not exist: {trimmed}"),
        ));
    }

    let folder_name = root
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("CustomApp")
        .to_owned();

    let mut ctx = FolderWalkContext {
        root: &root,
        total_files: 0,
        seen_exes: HashSet::new(),
        anticheats: HashSet::new(),
        main_exes: Vec::new(),
        util_exes: Vec::new(),
    };
    walk_custom_folder(&root, 1, 5, &mut ctx);

    ctx.main_exes.sort_by(|a, b| {
        let a_ship = i32::from(a.name.to_ascii_lowercase().contains("shipping"));
        let b_ship = i32::from(b.name.to_ascii_lowercase().contains("shipping"));
        let a_score = (a.depth as i32) * 10 - a_ship * 5;
        let b_score = (b.depth as i32) * 10 - b_ship * 5;
        a_score
            .cmp(&b_score)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });
    ctx.util_exes.sort_by_key(|a| a.name.to_ascii_lowercase());

    let mut detected_anticheats: Vec<String> = ctx.anticheats.into_iter().map(str::to_owned).collect();
    detected_anticheats.sort();

    Ok(FolderScanResult {
        folder_regex: build_folder_regex(&folder_name),
        folder_name,
        folder_path: root.to_string_lossy().into_owned(),
        main_exes: ctx.main_exes,
        util_exes: ctx.util_exes,
        detected_anticheats,
        total_files: ctx.total_files,
    })
}

fn normalize_path_key(path: &Path) -> String {
    path.to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}

#[cfg(windows)]
fn extract_vdf_quoted_value(line: &str, wanted_key: &str) -> Option<String> {
    let mut parts = Vec::new();
    let mut in_quote = false;
    let mut escaped = false;
    let mut current = String::new();

    for ch in line.chars() {
        if escaped {
            current.push(ch);
            escaped = false;
            continue;
        }
        if ch == '\\' && in_quote {
            escaped = true;
            continue;
        }
        if ch == '"' {
            if in_quote {
                parts.push(std::mem::take(&mut current));
                in_quote = false;
            } else {
                in_quote = true;
            }
            continue;
        }
        if in_quote {
            current.push(ch);
        }
    }

    if parts.len() >= 2 && parts[0].eq_ignore_ascii_case(wanted_key) {
        Some(parts[1].clone())
    } else {
        None
    }
}

#[cfg(windows)]
fn parse_steam_library_paths(vdf_text: &str) -> Vec<PathBuf> {
    let mut libs = Vec::new();
    let mut seen = HashSet::new();
    for line in vdf_text.lines() {
        if let Some(raw_path) = extract_vdf_quoted_value(line, "path") {
            let normalized = raw_path.replace("\\\\", "\\").replace('/', "\\");
            let trimmed = normalized.trim_end_matches('\\');
            let key = trimmed.to_ascii_lowercase();
            if !trimmed.is_empty() && seen.insert(key) {
                libs.push(PathBuf::from(trimmed));
            }
        }
    }
    libs
}

#[cfg(windows)]
fn parse_steam_app_manifest(acf_text: &str) -> Option<(String, String, String)> {
    let mut app_id = None;
    let mut name = None;
    let mut install_dir = None;
    for line in acf_text.lines() {
        if app_id.is_none() {
            app_id = extract_vdf_quoted_value(line, "appid");
        }
        if name.is_none() {
            name = extract_vdf_quoted_value(line, "name");
        }
        if install_dir.is_none() {
            install_dir = extract_vdf_quoted_value(line, "installdir");
        }
    }
    match (app_id, name, install_dir) {
        (Some(id), Some(title), Some(dir)) if !id.is_empty() && !title.is_empty() && !dir.is_empty() => {
            Some((id, title, dir))
        }
        _ => None,
    }
}

#[cfg(windows)]
mod platform {
    use std::collections::{BTreeMap, HashMap, HashSet};
    use std::ffi::{OsStr, OsString, c_void};
    use std::os::windows::ffi::{OsStrExt as _, OsStringExt as _};
    use std::path::{Path, PathBuf};
    use std::sync::{Mutex, OnceLock};

    use base64::Engine as _;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Graphics::Gdi::{
        BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, DeleteObject, GetDC, GetDIBits, GetObjectW,
        HBITMAP, HDC, HGDIOBJ, ReleaseDC,
    };
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
    };
    use windows_sys::Win32::UI::Shell::ExtractIconExW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, HICON, ICONINFO};
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

    use super::{
        AppIconRequest, AppIconResult, AppScanResult, DetectedExecutable, DetectedGameInstall, is_junk_exe_name,
        is_system_noise_exe, normalize_path_key, parse_steam_app_manifest, parse_steam_library_paths,
    };

    struct HandleGuard(HANDLE);

    impl Drop for HandleGuard {
        fn drop(&mut self) {
            if !self.0.is_null() && self.0 != INVALID_HANDLE_VALUE {
                // SAFETY: `self.0` is an open Win32 handle owned by this guard.
                unsafe {
                    CloseHandle(self.0);
                }
            }
        }
    }

    struct IconGuard(HICON);

    impl Drop for IconGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: `self.0` is a valid `HICON` returned by `ExtractIconExW`.
                unsafe {
                    DestroyIcon(self.0);
                }
            }
        }
    }

    struct BitmapGuard(HBITMAP);

    impl Drop for BitmapGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: `self.0` is a GDI bitmap owned by `ICONINFO`.
                unsafe {
                    DeleteObject(self.0 as HGDIOBJ);
                }
            }
        }
    }

    struct ScreenDcGuard(HDC);

    impl Drop for ScreenDcGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: `self.0` is a screen DC acquired via `GetDC(null)`.
                unsafe {
                    ReleaseDC(std::ptr::null_mut(), self.0);
                }
            }
        }
    }

    fn wide_slice_to_string(buf: &[u16]) -> String {
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        OsString::from_wide(&buf[..len]).to_string_lossy().into_owned()
    }

    fn encode_rgba_png_data_url(width: u32, height: u32, rgba: &[u8]) -> Option<String> {
        let mut png_bytes = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut png_bytes, width, height);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().ok()?;
            writer.write_image_data(rgba).ok()?;
        }
        let encoded = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
        Some(format!("data:image/png;base64,{encoded}"))
    }

    fn read_bitmap_bgra(hdc: HDC, hbm: HBITMAP, width: i32, height: i32) -> Option<Vec<u8>> {
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                ..Default::default()
            },
            ..Default::default()
        };
        let byte_len = usize::try_from(width)
            .ok()?
            .checked_mul(usize::try_from(height).ok()?)?
            .checked_mul(4)?;
        let mut buf = vec![0u8; byte_len];
        // SAFETY: `hdc`, `hbm`, `bmi`, and `buf` match the requested 32-bpp top-down DIB buffer size.
        let lines = unsafe {
            GetDIBits(
                hdc,
                hbm,
                0,
                height as u32,
                buf.as_mut_ptr().cast::<c_void>(),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        };
        if lines == 0 { None } else { Some(buf) }
    }

    fn extract_exe_icon_data_url_uncached(path: &Path) -> Option<String> {
        if !path.is_file() {
            return None;
        }
        let wide_path: Vec<u16> = OsStr::new(path).encode_wide().chain(Some(0)).collect();
        let mut large_icon: HICON = std::ptr::null_mut();
        // SAFETY: `wide_path` is NUL-terminated UTF-16 and `large_icon` receives one icon handle.
        let extracted = unsafe { ExtractIconExW(wide_path.as_ptr(), 0, &mut large_icon, std::ptr::null_mut(), 1) };
        if extracted == 0 || large_icon.is_null() {
            return None;
        }
        let _icon_guard = IconGuard(large_icon);

        let mut icon_info = ICONINFO::default();
        // SAFETY: `large_icon` is valid and `icon_info` is writable.
        if unsafe { GetIconInfo(large_icon, &mut icon_info) } == 0 {
            return None;
        }
        let _color_guard = BitmapGuard(icon_info.hbmColor);
        let _mask_guard = BitmapGuard(icon_info.hbmMask);

        let target_bm = if !icon_info.hbmColor.is_null() {
            icon_info.hbmColor
        } else {
            icon_info.hbmMask
        };
        if target_bm.is_null() {
            return None;
        }

        let mut bm = BITMAP::default();
        // SAFETY: `target_bm` is a valid HBITMAP from `GetIconInfo`.
        if unsafe {
            GetObjectW(
                target_bm as HGDIOBJ,
                std::mem::size_of::<BITMAP>() as i32,
                (&raw mut bm).cast::<c_void>(),
            )
        } == 0
        {
            return None;
        }

        let width = bm.bmWidth;
        let height = if icon_info.hbmColor.is_null() {
            bm.bmHeight / 2
        } else {
            bm.bmHeight
        };
        if width <= 0 || height <= 0 || width > 256 || height > 256 {
            return None;
        }

        // SAFETY: `GetDC(null)` acquires the screen device context, released by `ScreenDcGuard`.
        let hdc = unsafe { GetDC(std::ptr::null_mut()) };
        if hdc.is_null() {
            return None;
        }
        let _dc_guard = ScreenDcGuard(hdc);

        let mut bgra = read_bitmap_bgra(hdc, target_bm, width, height)?;
        let has_alpha = bgra.as_chunks::<4>().0.iter().any(|px| px[3] != 0);
        if !has_alpha && !icon_info.hbmMask.is_null() {
            if let Some(mask) = read_bitmap_bgra(hdc, icon_info.hbmMask, width, height) {
                for (px, mpx) in bgra
                    .as_chunks_mut::<4>()
                    .0
                    .iter_mut()
                    .zip(mask.as_chunks::<4>().0.iter())
                {
                    let is_transparent = mpx[0] != 0 || mpx[1] != 0 || mpx[2] != 0;
                    px[3] = if is_transparent { 0 } else { 255 };
                }
            } else {
                for px in bgra.as_chunks_mut::<4>().0.iter_mut() {
                    px[3] = 255;
                }
            }
        }

        for px in bgra.as_chunks_mut::<4>().0.iter_mut() {
            px.swap(0, 2);
        }
        encode_rgba_png_data_url(width as u32, height as u32, &bgra)
    }

    fn extract_exe_icon_cached(path: &Path) -> Option<String> {
        static CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
        let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
        let key = normalize_path_key(path);

        if let Ok(guard) = cache.lock()
            && let Some(cached) = guard.get(&key)
        {
            return cached.clone();
        }

        let extracted = extract_exe_icon_data_url_uncached(path);
        if let Ok(mut guard) = cache.lock() {
            if guard.len() > 800 {
                guard.clear();
            }
            guard.insert(key, extracted.clone());
        }
        extracted
    }

    fn pick_best_exe_in_dir(dir: &Path, preferred_names: &[String]) -> Option<PathBuf> {
        let mut candidates = Vec::new();
        collect_exes_shallow(dir, 3, 24, &mut candidates);
        if candidates.is_empty() && preferred_names.is_empty() {
            return None;
        }
        for pref in preferred_names {
            let direct = dir.join(pref);
            if direct.is_file() {
                return Some(direct);
            }
        }
        candidates.sort_by_key(|p| {
            let lower = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let depth = p.components().count();
            let helper_penalty = usize::from(
                lower.contains("launcher")
                    || lower.contains("service")
                    || lower.contains("helper")
                    || lower == "python.exe"
                    || lower.contains("anticheat")
                    || lower.contains("_be.")
                    || lower.contains("_eac"),
            ) * 100;
            depth + helper_penalty
        });
        candidates.into_iter().next()
    }

    pub fn resolve_app_icons(requests: Vec<AppIconRequest>) -> Vec<AppIconResult> {
        requests
            .into_iter()
            .take(48)
            .map(|req| {
                let explicit = req.exe_path.as_deref().map(PathBuf::from).filter(|p| p.is_file());
                let resolved_path = explicit.or_else(|| {
                    req.install_dir
                        .as_deref()
                        .map(Path::new)
                        .filter(|p| p.is_dir())
                        .and_then(|dir| pick_best_exe_in_dir(dir, &req.exe_names))
                });
                let data_url = resolved_path.and_then(|p| extract_exe_icon_cached(&p));
                AppIconResult { key: req.key, data_url }
            })
            .collect()
    }

    fn query_process_image_path(pid: u32) -> Option<String> {
        if pid == 0 {
            return None;
        }
        // SAFETY: `OpenProcess` takes plain integer flags and PID; result is checked before use.
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if handle.is_null() || handle == INVALID_HANDLE_VALUE {
            return None;
        }
        let _guard = HandleGuard(handle);

        let mut buf = vec![0u16; 1024];
        let mut size = buf.len() as u32;
        // SAFETY: `handle` is valid and `buf` is writable for `size` UTF-16 code units.
        let ok = unsafe { QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut size) };
        if ok == 0 || size == 0 {
            return None;
        }
        Some(wide_slice_to_string(&buf[..size as usize]))
    }

    fn scan_running_processes() -> Vec<(String, String)> {
        let mut out = Vec::new();
        // SAFETY: `CreateToolhelp32Snapshot` with `TH32CS_SNAPPROCESS` takes no pointers.
        let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if snap.is_null() || snap == INVALID_HANDLE_VALUE {
            return out;
        }
        let _guard = HandleGuard(snap);

        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };

        // SAFETY: `snap` is a valid snapshot handle and `entry.dwSize` is initialized.
        let mut has_next = unsafe { Process32FirstW(snap, &mut entry) } != 0;
        while has_next {
            let exe_name = wide_slice_to_string(&entry.szExeFile);
            let lower = exe_name.to_ascii_lowercase();
            if lower.ends_with(".exe") && !is_system_noise_exe(&lower) && !is_junk_exe_name(&lower) {
                let full_path = query_process_image_path(entry.th32ProcessID).unwrap_or_default();
                out.push((exe_name, full_path));
            }
            // SAFETY: `snap` and `entry` remain valid for enumeration.
            has_next = unsafe { Process32NextW(snap, &mut entry) } != 0;
        }
        out
    }

    fn collect_exes_shallow(dir: &Path, max_depth: usize, max_items: usize, out: &mut Vec<PathBuf>) {
        if out.len() >= max_items || !dir.is_dir() {
            return;
        }
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            if out.len() >= max_items {
                break;
            }
            let path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_file() {
                let is_exe = path
                    .extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("exe") || e.eq_ignore_ascii_case("des"));
                if is_exe {
                    let fname_lower = entry.file_name().to_string_lossy().to_ascii_lowercase();
                    if !is_junk_exe_name(&fname_lower) {
                        out.push(path);
                    }
                }
            } else if file_type.is_dir() && max_depth > 0 {
                let folder_lower = entry.file_name().to_string_lossy().to_ascii_lowercase();
                if matches!(
                    folder_lower.as_str(),
                    "$recycle.bin" | "windows" | "temp" | "cache" | "logs" | "crashdumps"
                ) {
                    continue;
                }
                collect_exes_shallow(&path, max_depth - 1, max_items, out);
            }
        }
    }

    fn scan_registry_app_paths(add_exe: &mut impl FnMut(String, &str, bool)) {
        let hives = [RegKey::predef(HKEY_LOCAL_MACHINE), RegKey::predef(HKEY_CURRENT_USER)];
        const SUBKEY: &str = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths";
        for hive in hives {
            let Ok(app_paths) = hive.open_subkey(SUBKEY) else {
                continue;
            };
            for sub_name in app_paths.enum_keys().flatten() {
                let Ok(sub_key) = app_paths.open_subkey(&sub_name) else {
                    continue;
                };
                let Ok(raw_val) = sub_key.get_value::<String, _>("") else {
                    continue;
                };
                let clean = raw_val.trim().trim_matches('"').to_owned();
                if !clean.is_empty() && Path::new(&clean).is_file() {
                    add_exe(clean, "registry", false);
                }
            }
        }
    }

    fn is_safe_game_install_dir(dir: &Path) -> bool {
        if !dir.is_dir() || dir.components().count() < 3 {
            return false;
        }
        let lower = normalize_path_key(dir);
        let folder_name = dir
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        !matches!(
            folder_name.as_str(),
            "" | "program files"
                | "program files (x86)"
                | "programdata"
                | "windows"
                | "users"
                | "appdata"
                | "common files"
                | "system32"
        ) && !lower.ends_with(":\\")
    }

    fn is_known_game_uninstall_entry(sub_name: &str, publisher: &str) -> bool {
        let sub_lc = sub_name.to_ascii_lowercase();
        if sub_lc.starts_with("riot game ") || sub_lc.starts_with("steam app ") || sub_lc.starts_with("uplay install ")
        {
            return true;
        }
        let pub_lc = publisher.to_ascii_lowercase();
        if pub_lc.is_empty() {
            return false;
        }
        [
            "blizzard",
            "activision",
            "electronic arts",
            "riot games",
            "battlestate",
            "cognosphere",
            "hoyoverse",
            "mihoyo",
            "kuro games",
            "wargaming",
            "lesta",
            "gaijin",
            "cd projekt",
            "rockstar games",
            "bethesda",
            "zenimax",
            "ubisoft",
            "valve",
            "epic games",
            "square enix",
            "capcom",
            "bandai namco",
            "sega",
            "nexon",
            "krafton",
            "pearl abyss",
            "grinding gear",
            "digital extremes",
            "bungie",
            "embark",
            "larian",
            "arrowhead",
            "2k",
            "take-two",
            "fromsoftware",
            "focus entertainment",
            "saber interactive",
            "paradox",
            "creative assembly",
            "bohemia interactive",
            "crytek",
            "facepunch",
            "behaviour",
            "pocketpair",
            "re-logic",
            "coffee stain",
            "iron gate",
            "kinetic games",
            "innersloth",
            "netease",
            "tencent",
            "level infinite",
            "astrum",
            "vk play",
            "1c",
            "gsc game world",
            "4a games",
            "warhorse",
            "techland",
            "remedy",
            "io interactive",
            "playstation",
            "konami",
            "kojima",
            "roblox",
            "mojang",
            "devolver",
            "studio wildcard",
            "funcom",
            "hello games",
            "fatshark",
            "scs software",
            "hazelight",
            "sandfall",
            "respawn",
            "gearbox",
            "obsidian",
            "id software",
            "arkane",
            "machinegames",
            "playground games",
            "rare",
            "343 industries",
            "codemasters",
            "rebellion",
            "avalanche",
            "ncsoft",
            "smilegate",
            "kakao",
            "amazon games",
            "endnight",
            "red barrels",
            "tripwire",
            "gunfire",
            "keen software",
            "unknown worlds",
            "klei",
            "team17",
            "thq nordic",
            "deep silver",
            "plaion",
            "private division",
            "annapurna",
            "raw fury",
            "hooded horse",
            "tinybuild",
            "team cherry",
            "supergiant",
            "wube",
            "ghost ship",
        ]
        .iter()
        .any(|kw| pub_lc.contains(kw))
    }

    fn scan_uninstall_registry(collector: &mut GameCollector<'_>, add_exe: &mut impl FnMut(String, &str, bool)) {
        let roots = [
            (
                RegKey::predef(HKEY_LOCAL_MACHINE),
                "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
            ),
            (
                RegKey::predef(HKEY_LOCAL_MACHINE),
                "SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
            ),
            (
                RegKey::predef(HKEY_CURRENT_USER),
                "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
            ),
        ];
        for (hive, subkey) in roots {
            let Ok(uninst) = hive.open_subkey(subkey) else {
                continue;
            };
            for sub_name in uninst.enum_keys().flatten() {
                let Ok(entry) = uninst.open_subkey(&sub_name) else {
                    continue;
                };
                let mut display_icon_exe: Option<PathBuf> = None;
                if let Ok(raw_icon) = entry.get_value::<String, _>("DisplayIcon") {
                    let clean = raw_icon.split(',').next().unwrap_or("").trim().trim_matches('"');
                    if clean.to_ascii_lowercase().ends_with(".exe") && Path::new(clean).is_file() {
                        display_icon_exe = Some(PathBuf::from(clean));
                        add_exe(clean.to_owned(), "registry", false);
                    }
                }

                let publisher = entry.get_value::<String, _>("Publisher").unwrap_or_default();
                if !is_known_game_uninstall_entry(&sub_name, &publisher) {
                    continue;
                }
                let install_clean = entry
                    .get_value::<String, _>("InstallLocation")
                    .ok()
                    .map(|raw| {
                        raw.trim()
                            .trim_matches('"')
                            .trim_end_matches(['/', '\\'])
                            .replace('/', "\\")
                    })
                    .filter(|s| !s.is_empty())
                    .or_else(|| {
                        display_icon_exe
                            .as_ref()
                            .and_then(|p| p.parent())
                            .map(|p| p.to_string_lossy().trim_end_matches(['/', '\\']).replace('/', "\\"))
                    })
                    .unwrap_or_default();
                if install_clean.is_empty() {
                    continue;
                }
                let install_path = PathBuf::from(&install_clean);
                if !is_safe_game_install_dir(&install_path) {
                    continue;
                }
                let display_name = entry
                    .get_value::<String, _>("DisplayName")
                    .ok()
                    .map(|s| s.trim().to_owned())
                    .filter(|s| !s.is_empty())
                    .or_else(|| install_path.file_name().and_then(|s| s.to_str()).map(str::to_owned))
                    .unwrap_or_else(|| sub_name.clone());

                let dir_leaf = install_path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                let name_lc = display_name.to_ascii_lowercase();
                if matches!(
                    dir_leaf.as_str(),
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
                        | "overwolf"
                        | "battleye"
                        | "easyanticheat"
                        | "riot vanguard"
                ) || name_lc.contains("launcher")
                    || name_lc.contains("social club")
                    || name_lc == "steam"
                    || name_lc == "battle.net"
                    || name_lc == "ubisoft connect"
                    || name_lc == "ea app"
                    || name_lc == "origin"
                    || name_lc == "gog galaxy"
                    || name_lc == "riot client"
                    || name_lc == "riot vanguard"
                {
                    continue;
                }

                let mut exe_names = Vec::new();
                let mut seen_names = HashSet::new();
                collect_dir_exe_names(
                    &install_path,
                    2,
                    16,
                    "registry",
                    &mut exe_names,
                    &mut seen_names,
                    add_exe,
                );
                if !exe_names.is_empty() {
                    let slug = sub_name
                        .to_ascii_lowercase()
                        .chars()
                        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
                        .collect::<String>();
                    collector.push_unique(DetectedGameInstall {
                        id: format!("reg_{slug}"),
                        name: display_name,
                        source: "registry".to_owned(),
                        steam_app_id: None,
                        install_dir: install_clean,
                        executables: exe_names,
                    });
                }
            }
        }
    }

    fn scan_ea_registry(collector: &mut GameCollector<'_>, add_exe: &mut impl FnMut(String, &str, bool)) {
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        for sub in ["SOFTWARE\\WOW6432Node\\EA Games", "SOFTWARE\\EA Games"] {
            let Ok(ea_key) = hklm.open_subkey(sub) else {
                continue;
            };
            for game_name in ea_key.enum_keys().flatten() {
                let Ok(gkey) = ea_key.open_subkey(&game_name) else {
                    continue;
                };
                let Ok(dir_raw) = gkey.get_value::<String, _>("Install Dir") else {
                    continue;
                };
                let dir_clean = dir_raw
                    .trim()
                    .trim_matches('"')
                    .trim_end_matches(['/', '\\'])
                    .replace('/', "\\");
                let path = PathBuf::from(&dir_clean);
                if !is_safe_game_install_dir(&path) {
                    continue;
                }
                let mut exe_names = Vec::new();
                let mut seen_names = HashSet::new();
                collect_dir_exe_names(&path, 2, 16, "ea", &mut exe_names, &mut seen_names, add_exe);
                if !exe_names.is_empty() {
                    let slug = game_name
                        .to_ascii_lowercase()
                        .chars()
                        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
                        .collect::<String>();
                    collector.push_unique(DetectedGameInstall {
                        id: format!("ea_{slug}"),
                        name: game_name,
                        source: "ea".to_owned(),
                        steam_app_id: None,
                        install_dir: dir_clean,
                        executables: exe_names,
                    });
                }
            }
        }
    }

    fn is_ignored_steam_app(app_id: &str, name: &str) -> bool {
        if app_id == "228980" {
            return true;
        }
        let lower = name.to_ascii_lowercase();
        lower.contains("steamworks common redistributables")
            || lower.contains("proton ")
            || lower.contains("steam linux runtime")
    }

    fn collect_dir_exe_names(
        dir: &Path,
        max_depth: usize,
        max_items: usize,
        source: &str,
        exe_names: &mut Vec<String>,
        seen_names: &mut HashSet<String>,
        add_exe: &mut impl FnMut(String, &str, bool),
    ) {
        let mut found_exes = Vec::new();
        collect_exes_shallow(dir, max_depth, max_items, &mut found_exes);
        for exe_path in found_exes {
            if let Some(file_name) = exe_path.file_name().and_then(|s| s.to_str()) {
                let owned = file_name.to_owned();
                if seen_names.insert(owned.to_ascii_lowercase()) {
                    exe_names.push(owned);
                }
            }
            add_exe(exe_path.to_string_lossy().into_owned(), source, false);
        }
    }

    struct GameCollector<'a> {
        games: &'a mut Vec<DetectedGameInstall>,
        seen_ids: HashSet<String>,
        seen_dirs: HashSet<String>,
    }

    impl<'a> GameCollector<'a> {
        fn new(games: &'a mut Vec<DetectedGameInstall>) -> Self {
            Self {
                games,
                seen_ids: HashSet::new(),
                seen_dirs: HashSet::new(),
            }
        }

        fn push_unique(&mut self, game: DetectedGameInstall) -> bool {
            let id_key = game.id.to_ascii_lowercase();
            let dir_key = normalize_path_key(Path::new(&game.install_dir));
            if !self.seen_ids.insert(id_key) {
                return false;
            }
            if !dir_key.is_empty() && !self.seen_dirs.insert(dir_key) {
                return false;
            }
            self.games.push(game);
            true
        }
    }

    fn scan_steam_libraries(collector: &mut GameCollector<'_>, add_exe: &mut impl FnMut(String, &str, bool)) {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let Ok(steam_key) = hkcu.open_subkey("Software\\Valve\\Steam") else {
            return;
        };
        let Ok(steam_path_raw) = steam_key.get_value::<String, _>("SteamPath") else {
            return;
        };
        let steam_dir = PathBuf::from(steam_path_raw.replace('/', "\\"));
        if !steam_dir.is_dir() {
            return;
        }

        let mut libraries = Vec::new();
        let mut seen_lib_keys = HashSet::new();
        let mut push_lib = |p: PathBuf| {
            let key = normalize_path_key(&p);
            if !key.is_empty() && p.is_dir() && seen_lib_keys.insert(key) {
                libraries.push(p);
            }
        };

        push_lib(steam_dir.clone());
        let vdf_path = steam_dir.join("steamapps").join("libraryfolders.vdf");
        if let Ok(vdf_text) = std::fs::read_to_string(&vdf_path) {
            for lib in parse_steam_library_paths(&vdf_text) {
                push_lib(lib);
            }
        }

        for lib in libraries {
            let steamapps = lib.join("steamapps");
            let Ok(entries) = std::fs::read_dir(&steamapps) else {
                continue;
            };
            for entry in entries.flatten() {
                let fname = entry.file_name().to_string_lossy().into_owned();
                if !fname.starts_with("appmanifest_") || !fname.ends_with(".acf") {
                    continue;
                }
                let Ok(acf_text) = std::fs::read_to_string(entry.path()) else {
                    continue;
                };
                let Some((app_id, name, install_dir)) = parse_steam_app_manifest(&acf_text) else {
                    continue;
                };
                if is_ignored_steam_app(&app_id, &name) {
                    continue;
                }
                let full_game_dir = steamapps.join("common").join(&install_dir);
                if !full_game_dir.is_dir() {
                    continue;
                }
                let mut exe_names = Vec::new();
                let mut seen_names = HashSet::new();
                collect_dir_exe_names(&full_game_dir, 3, 24, "steam", &mut exe_names, &mut seen_names, add_exe);
                collector.push_unique(DetectedGameInstall {
                    id: format!("steam_{app_id}"),
                    name,
                    source: "steam".to_owned(),
                    steam_app_id: Some(app_id),
                    install_dir: full_game_dir.to_string_lossy().into_owned(),
                    executables: exe_names,
                });
            }
        }
    }

    fn scan_epic_manifests(collector: &mut GameCollector<'_>, add_exe: &mut impl FnMut(String, &str, bool)) {
        let program_data = std::env::var("ProgramData").unwrap_or_else(|_| "C:\\ProgramData".to_owned());
        let manifests_dir = PathBuf::from(program_data)
            .join("Epic")
            .join("EpicGamesLauncher")
            .join("Data")
            .join("Manifests");
        let Ok(entries) = std::fs::read_dir(&manifests_dir) else {
            return;
        };

        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("item") {
                continue;
            }
            let Ok(raw) = std::fs::read_to_string(&path) else {
                continue;
            };
            let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) else {
                continue;
            };
            let Some(install_loc) = json.get("InstallLocation").and_then(serde_json::Value::as_str) else {
                continue;
            };
            let install_path = PathBuf::from(install_loc);
            if !install_path.is_dir() {
                continue;
            }
            let display_name = json
                .get("DisplayName")
                .and_then(serde_json::Value::as_str)
                .unwrap_or("Epic Game")
                .to_owned();
            let app_name = json
                .get("AppName")
                .and_then(serde_json::Value::as_str)
                .unwrap_or(&display_name)
                .to_owned();

            let mut exe_names = Vec::new();
            let mut seen_names = HashSet::new();

            if let Some(launch_exe) = json.get("LaunchExecutable").and_then(serde_json::Value::as_str) {
                let candidate = install_path.join(launch_exe);
                if candidate.is_file() {
                    if let Some(fname) = candidate.file_name().and_then(|s| s.to_str())
                        && seen_names.insert(fname.to_ascii_lowercase())
                    {
                        exe_names.push(fname.to_owned());
                    }
                    add_exe(candidate.to_string_lossy().into_owned(), "epic", false);
                }
            }

            collect_dir_exe_names(&install_path, 3, 20, "epic", &mut exe_names, &mut seen_names, add_exe);

            collector.push_unique(DetectedGameInstall {
                id: format!("epic_{app_name}"),
                name: display_name,
                source: "epic".to_owned(),
                steam_app_id: None,
                install_dir: install_loc.to_owned(),
                executables: exe_names,
            });
        }
    }

    fn scan_ubisoft_and_gog(collector: &mut GameCollector<'_>, add_exe: &mut impl FnMut(String, &str, bool)) {
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        for sub in [
            "SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs",
            "SOFTWARE\\Ubisoft\\Launcher\\Installs",
        ] {
            let Ok(installs) = hklm.open_subkey(sub) else {
                continue;
            };
            for game_id in installs.enum_keys().flatten() {
                let Ok(gkey) = installs.open_subkey(&game_id) else {
                    continue;
                };
                let Ok(dir_raw) = gkey.get_value::<String, _>("InstallDir") else {
                    continue;
                };
                let dir_clean = dir_raw.trim_end_matches(['/', '\\']).replace('/', "\\");
                let path = PathBuf::from(&dir_clean);
                if !path.is_dir() {
                    continue;
                }
                let name = path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or(&game_id)
                    .to_owned();
                let mut exe_names = Vec::new();
                let mut seen_names = HashSet::new();
                collect_dir_exe_names(&path, 2, 16, "ubisoft", &mut exe_names, &mut seen_names, add_exe);
                collector.push_unique(DetectedGameInstall {
                    id: format!("ubisoft_{game_id}"),
                    name,
                    source: "ubisoft".to_owned(),
                    steam_app_id: None,
                    install_dir: dir_clean,
                    executables: exe_names,
                });
            }
        }

        for sub in ["SOFTWARE\\WOW6432Node\\GOG.com\\Games", "SOFTWARE\\GOG.com\\Games"] {
            let Ok(games_key) = hklm.open_subkey(sub) else {
                continue;
            };
            for game_id in games_key.enum_keys().flatten() {
                let Ok(gkey) = games_key.open_subkey(&game_id) else {
                    continue;
                };
                let Ok(dir_raw) = gkey.get_value::<String, _>("path") else {
                    continue;
                };
                let path = PathBuf::from(&dir_raw);
                if !path.is_dir() {
                    continue;
                }
                let name = gkey
                    .get_value::<String, _>("gameName")
                    .ok()
                    .filter(|s| !s.trim().is_empty())
                    .or_else(|| path.file_name().and_then(|s| s.to_str()).map(str::to_owned))
                    .unwrap_or_else(|| game_id.clone());
                let mut exe_names = Vec::new();
                let mut seen_names = HashSet::new();
                if let Ok(exe_raw) = gkey.get_value::<String, _>("exe") {
                    let exe_path = PathBuf::from(&exe_raw);
                    if exe_path.is_file() {
                        if let Some(fname) = exe_path.file_name().and_then(|s| s.to_str())
                            && seen_names.insert(fname.to_ascii_lowercase())
                        {
                            exe_names.push(fname.to_owned());
                        }
                        add_exe(exe_raw, "gog", false);
                    }
                }
                collect_dir_exe_names(&path, 2, 16, "gog", &mut exe_names, &mut seen_names, add_exe);
                collector.push_unique(DetectedGameInstall {
                    id: format!("gog_{game_id}"),
                    name,
                    source: "gog".to_owned(),
                    steam_app_id: None,
                    install_dir: dir_raw,
                    executables: exe_names,
                });
            }
        }
    }

    fn scan_rockstar_and_riot_registry(
        collector: &mut GameCollector<'_>,
        add_exe: &mut impl FnMut(String, &str, bool),
    ) {
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        for sub in ["SOFTWARE\\WOW6432Node\\Rockstar Games", "SOFTWARE\\Rockstar Games"] {
            let Ok(rk) = hklm.open_subkey(sub) else {
                continue;
            };
            for game_name in rk.enum_keys().flatten() {
                let Ok(gkey) = rk.open_subkey(&game_name) else {
                    continue;
                };
                let Ok(dir_raw) = gkey.get_value::<String, _>("InstallFolder") else {
                    continue;
                };
                let dir_clean = dir_raw
                    .trim()
                    .trim_matches('"')
                    .trim_end_matches(['/', '\\'])
                    .replace('/', "\\");
                let path = PathBuf::from(&dir_clean);
                if !is_safe_game_install_dir(&path) {
                    continue;
                }
                let mut exe_names = Vec::new();
                let mut seen_names = HashSet::new();
                collect_dir_exe_names(&path, 2, 16, "rockstar", &mut exe_names, &mut seen_names, add_exe);
                if !exe_names.is_empty() {
                    let slug = game_name
                        .to_ascii_lowercase()
                        .chars()
                        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
                        .collect::<String>();
                    collector.push_unique(DetectedGameInstall {
                        id: format!("rockstar_{slug}"),
                        name: game_name,
                        source: "rockstar".to_owned(),
                        steam_app_id: None,
                        install_dir: dir_clean,
                        executables: exe_names,
                    });
                }
            }
        }

        let program_data = std::env::var("ProgramData").unwrap_or_else(|_| "C:\\ProgramData".to_owned());
        let riot_meta = PathBuf::from(program_data).join("Riot Games").join("Metadata");
        if let Ok(entries) = std::fs::read_dir(&riot_meta) {
            for entry in entries.flatten() {
                let dir = entry.path();
                if !dir.is_dir() {
                    continue;
                }
                let Ok(files) = std::fs::read_dir(&dir) else {
                    continue;
                };
                for file in files.flatten() {
                    let fname = file.file_name().to_string_lossy().to_ascii_lowercase();
                    if !fname.ends_with(".product_settings.yaml") {
                        continue;
                    }
                    let Ok(raw) = std::fs::read_to_string(file.path()) else {
                        continue;
                    };
                    if let Ok(val) = serde_yaml_ng::from_str::<serde_yaml_ng::Value>(&raw)
                        && let Some(install_str) = val
                            .get("product_install_full_path")
                            .and_then(serde_yaml_ng::Value::as_str)
                    {
                        let clean = install_str.trim().trim_end_matches(['/', '\\']).replace('/', "\\");
                        let path = PathBuf::from(&clean);
                        if !is_safe_game_install_dir(&path) {
                            continue;
                        }
                        let name = path
                            .file_name()
                            .and_then(|s| s.to_str())
                            .unwrap_or("Riot Game")
                            .to_owned();
                        let mut exe_names = Vec::new();
                        let mut seen_names = HashSet::new();
                        collect_dir_exe_names(&path, 3, 16, "riot", &mut exe_names, &mut seen_names, add_exe);
                        if !exe_names.is_empty() {
                            let slug = name
                                .to_ascii_lowercase()
                                .chars()
                                .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
                                .collect::<String>();
                            collector.push_unique(DetectedGameInstall {
                                id: format!("riot_{slug}"),
                                name,
                                source: "riot".to_owned(),
                                steam_app_id: None,
                                install_dir: clean,
                                executables: exe_names,
                            });
                        }
                    }
                }
            }
        }
    }

    fn scan_xbox_folders(collector: &mut GameCollector<'_>, add_exe: &mut impl FnMut(String, &str, bool)) {
        for xbox_root in ["C:\\XboxGames", "D:\\XboxGames", "E:\\XboxGames", "F:\\XboxGames"] {
            let root = Path::new(xbox_root);
            let Ok(entries) = std::fs::read_dir(root) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().into_owned();
                let mut exe_names = Vec::new();
                let mut seen_names = HashSet::new();
                collect_dir_exe_names(&path, 3, 16, "xbox", &mut exe_names, &mut seen_names, add_exe);
                if !exe_names.is_empty() {
                    collector.push_unique(DetectedGameInstall {
                        id: format!("xbox_{}", name.to_ascii_lowercase().replace(' ', "_")),
                        name,
                        source: "xbox".to_owned(),
                        steam_app_id: None,
                        install_dir: path.to_string_lossy().into_owned(),
                        executables: exe_names,
                    });
                }
            }
        }
    }

    fn scan_known_folders(collector: &mut GameCollector<'_>, add_exe: &mut impl FnMut(String, &str, bool)) {
        let mut roots = Vec::new();
        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            let base = PathBuf::from(local_app);
            roots.push((base.join("Discord"), 1));
            roots.push((base.join("Telegram Desktop"), 1));
            roots.push((base.join("Programs"), 2));
            roots.push((base.join("Figma"), 1));
            roots.push((base.join("Postman"), 1));
            roots.push((base.join("Roblox"), 2));
        }
        if let Ok(app_data) = std::env::var("APPDATA") {
            roots.push((PathBuf::from(app_data).join("Telegram Desktop"), 1));
        }
        for fixed in [
            "C:\\Program Files",
            "C:\\Program Files (x86)",
            "C:\\Games",
            "D:\\Games",
            "E:\\Games",
            "F:\\Games",
            "C:\\Riot Games",
            "D:\\Riot Games",
            "E:\\Riot Games",
        ] {
            roots.push((PathBuf::from(fixed), 2));
        }

        for (root, depth) in roots {
            if !root.is_dir() {
                continue;
            }
            let mut found = Vec::new();
            collect_exes_shallow(&root, depth, 250, &mut found);
            for exe in found {
                add_exe(exe.to_string_lossy().into_owned(), "folder", false);
            }
        }

        scan_xbox_folders(collector, add_exe);
    }

    pub fn scan_installed_apps() -> AppScanResult {
        let mut by_key: BTreeMap<String, DetectedExecutable> = BTreeMap::new();
        let mut running_set: HashSet<String> = HashSet::new();

        for (exe_name, full_path) in scan_running_processes() {
            let lower = exe_name.to_ascii_lowercase();
            running_set.insert(lower.clone());
            if full_path.is_empty() {
                by_key
                    .entry(format!("proc:{lower}"))
                    .or_insert_with(|| DetectedExecutable {
                        name: exe_name,
                        path: String::new(),
                        source: "running".to_owned(),
                        running: true,
                    });
            } else {
                by_key
                    .entry(full_path.to_ascii_lowercase())
                    .or_insert_with(|| DetectedExecutable {
                        name: exe_name,
                        path: full_path,
                        source: "running".to_owned(),
                        running: true,
                    });
            }
        }

        let mut add_exe = |path: String, source: &str, running: bool| {
            let name = Path::new(&path)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(&path)
                .to_owned();
            let lower_name = name.to_ascii_lowercase();
            if lower_name.is_empty() || is_junk_exe_name(&lower_name) {
                return;
            }
            if running {
                running_set.insert(lower_name.clone());
            }
            let key = if path.is_empty() {
                format!("proc:{lower_name}")
            } else {
                path.to_ascii_lowercase()
            };
            by_key
                .entry(key)
                .and_modify(|existing| {
                    if running {
                        existing.running = true;
                        existing.source = "running".to_owned();
                    }
                })
                .or_insert_with(|| DetectedExecutable {
                    name,
                    path,
                    source: source.to_owned(),
                    running,
                });
        };

        scan_registry_app_paths(&mut add_exe);

        let mut games = Vec::new();
        {
            let mut collector = GameCollector::new(&mut games);
            scan_steam_libraries(&mut collector, &mut add_exe);
            scan_epic_manifests(&mut collector, &mut add_exe);
            scan_ubisoft_and_gog(&mut collector, &mut add_exe);
            scan_ea_registry(&mut collector, &mut add_exe);
            scan_rockstar_and_riot_registry(&mut collector, &mut add_exe);
            scan_uninstall_registry(&mut collector, &mut add_exe);
            scan_known_folders(&mut collector, &mut add_exe);
        }

        games.sort_by_key(|a| a.name.to_ascii_lowercase());
        let mut running_names: Vec<String> = running_set.into_iter().collect();
        running_names.sort();

        AppScanResult {
            platform: "windows".to_owned(),
            executables: by_key.into_values().collect(),
            games,
            running_names,
        }
    }

    pub fn scan_game_install_dirs_fast() -> Vec<String> {
        let mut games = Vec::new();
        let mut noop_add = |_: String, _: &str, _: bool| {};
        {
            let mut collector = GameCollector::new(&mut games);
            scan_steam_libraries(&mut collector, &mut noop_add);
            scan_epic_manifests(&mut collector, &mut noop_add);
            scan_ubisoft_and_gog(&mut collector, &mut noop_add);
            scan_ea_registry(&mut collector, &mut noop_add);
            scan_rockstar_and_riot_registry(&mut collector, &mut noop_add);
            scan_uninstall_registry(&mut collector, &mut noop_add);
            scan_xbox_folders(&mut collector, &mut noop_add);
        }
        games.into_iter().map(|g| g.install_dir).collect()
    }
}

#[cfg(not(windows))]
mod platform {
    use super::{AppIconRequest, AppIconResult, AppScanResult};

    pub fn scan_installed_apps() -> AppScanResult {
        AppScanResult {
            platform: std::env::consts::OS.to_owned(),
            executables: Vec::new(),
            games: Vec::new(),
            running_names: Vec::new(),
        }
    }

    pub fn scan_game_install_dirs_fast() -> Vec<String> {
        Vec::new()
    }

    pub fn resolve_app_icons(requests: Vec<AppIconRequest>) -> Vec<AppIconResult> {
        requests
            .into_iter()
            .map(|req| AppIconResult {
                key: req.key,
                data_url: None,
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use serde_yaml_ng::Value;
    use std::path::PathBuf;

    use super::{
        build_folder_regex, is_junk_exe_name, merge_managed_rules, parse_steam_app_manifest, parse_steam_library_paths,
    };

    #[test]
    fn merge_managed_rules_preserves_manual_user_rules() {
        let existing = vec![
            Value::String("PROCESS-NAME,old_wls.exe,PROXY".to_owned()),
            Value::String("DOMAIN-SUFFIX,manual.example.com,DIRECT".to_owned()),
        ];
        let prev = vec!["PROCESS-NAME,old_wls.exe,PROXY".to_owned()];
        let next = vec![
            "PROCESS-NAME,cs2.exe,PROXY".to_owned(),
            "PROCESS-NAME,cs2.exe,PROXY".to_owned(),
        ];

        let merged = merge_managed_rules(existing, &prev, &next, true);
        assert_eq!(
            merged,
            vec![
                Value::String("PROCESS-NAME,cs2.exe,PROXY".to_owned()),
                Value::String("DOMAIN-SUFFIX,manual.example.com,DIRECT".to_owned()),
            ]
        );
    }

    #[test]
    fn junk_exe_filter_skips_installers_and_crash_handlers() {
        assert!(is_junk_exe_name("unins000.exe"));
        assert!(is_junk_exe_name("unitycrashhandler64.exe"));
        assert!(is_junk_exe_name("vc_redist.x64.exe"));
        assert!(!is_junk_exe_name("cs2.exe"));
        assert!(!is_junk_exe_name("discord.exe"));
    }

    #[test]
    fn build_folder_regex_escapes_special_characters() {
        assert_eq!(
            build_folder_regex("S.T.A.L.K.E.R. 2 (Heart)"),
            "(?i)[\\\\/]S\\.T\\.A\\.L\\.K\\.E\\.R\\. 2 \\(Heart\\)[\\\\/]"
        );
    }

    #[cfg(windows)]
    #[test]
    fn steam_vdf_and_acf_parsers_extract_paths_and_games() {
        let vdf = r#"
"libraryfolders"
{
    "0"
    {
        "path" "C:\\Program Files (x86)\\Steam"
    }
    "1"
    {
        "path" "c:/program files (x86)/steam"
    }
    "2"
    {
        "path" "D:\\SteamLibrary"
    }
}
"#;
        let libs = parse_steam_library_paths(vdf);
        assert_eq!(
            libs,
            vec![
                PathBuf::from("C:\\Program Files (x86)\\Steam"),
                PathBuf::from("D:\\SteamLibrary"),
            ]
        );

        let acf = r#"
"AppState"
{
    "appid" "730"
    "name" "Counter-Strike 2"
    "installdir" "Counter-Strike Global Offensive"
}
"#;
        assert_eq!(
            parse_steam_app_manifest(acf),
            Some((
                "730".to_owned(),
                "Counter-Strike 2".to_owned(),
                "Counter-Strike Global Offensive".to_owned(),
            ))
        );
    }
}
