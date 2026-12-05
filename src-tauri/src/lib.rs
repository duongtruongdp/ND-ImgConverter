mod download;
mod distribution;
mod engine;
mod engine_update;
mod errors;
mod models;
mod process;
mod runtime;
mod video;
mod watermark;

use rayon::prelude::*;
#[cfg(desktop)]
use std::collections::HashMap;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
#[cfg(desktop)]
use std::str::FromStr;
#[cfg(desktop)]
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_opener::OpenerExt;
#[cfg(desktop)]
use tauri::Manager;
#[cfg(desktop)]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::engine::pipeline::{
    estimate_single_file_size, get_image_metadata, process_single_image,
};
use crate::engine::watcher::{start_folder_watcher, stop_folder_watcher, FolderWatcherState};
use crate::errors::EngineError;
use crate::models::conversion::{ConversionOptions, ImageMetadata, OutputFormat, ProgressPayload};

pub struct AppState {
    pub is_cancelled: Arc<AtomicBool>,
    pub is_gif_cancelled: Arc<AtomicBool>,
    pub is_engine_update_cancelled: Arc<AtomicBool>,
    pub watcher_state: FolderWatcherState,
}

#[cfg(desktop)]
#[derive(Default)]
struct GlobalHotkeyState {
    bindings: Mutex<HashMap<String, String>>,
    actions_by_id: Mutex<HashMap<u32, String>>,
}

#[cfg(desktop)]
const GLOBAL_ACTIONS: [&str; 3] = [
    "global.showApplication",
    "global.openShortcuts",
    "global.openReference",
];

#[cfg(desktop)]
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct GlobalShortcutBinding {
    action: String,
    binding: String,
}

#[cfg(desktop)]
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct GlobalShortcutStatus {
    action: String,
    binding: String,
    registered: bool,
}

#[cfg(desktop)]
fn native_global_binding(binding: &str) -> Result<String, String> {
    let parts: Vec<&str> = binding.split('+').filter(|part| !part.is_empty()).collect();
    if parts.len() < 2 {
        return Err("Global shortcuts require at least one modifier.".into());
    }
    let key = parts.last().copied().unwrap_or_default();
    let mut modifiers = Vec::new();
    for modifier in &parts[..parts.len() - 1] {
        modifiers.push(match *modifier {
            "Mod" => "CommandOrControl",
            "Meta" => "Command",
            "Ctrl" => "Control",
            "Alt" => "Alt",
            "Shift" => "Shift",
            _ => return Err(format!("Unsupported global modifier: {modifier}")),
        });
    }
    if modifiers.is_empty() {
        return Err("Global shortcuts require a modifier.".into());
    }
    let native = format!("{}+{}", modifiers.join("+"), key);
    Shortcut::from_str(&native).map_err(|error| format!("Invalid global shortcut: {error}"))?;
    if matches!(binding, "Alt+F4" | "Meta+Q" | "Ctrl+Alt+Delete" | "Mod+Q") {
        return Err("This system-reserved shortcut cannot be registered globally.".into());
    }
    Ok(native)
}

#[cfg(desktop)]
fn validate_global_bindings(bindings: &[GlobalShortcutBinding]) -> Result<Vec<(String, String, Shortcut)>, String> {
    let mut seen = HashMap::new();
    let mut validated = Vec::new();
    for binding in bindings {
        if !GLOBAL_ACTIONS.contains(&binding.action.as_str()) {
            return Err(format!("Global action is not allowed: {}", binding.action));
        }
        let native = native_global_binding(&binding.binding)?;
        if let Some(previous) = seen.insert(native.clone(), binding.action.clone()) {
            return Err(format!("Global shortcut conflicts with {previous}."));
        }
        let shortcut = Shortcut::from_str(&native).map_err(|error| format!("Invalid global shortcut: {error}"))?;
        validated.push((binding.action.clone(), native, shortcut));
    }
    Ok(validated)
}

#[cfg(desktop)]
#[tauri::command]
fn register_global_shortcuts(
    app: AppHandle,
    state: State<'_, GlobalHotkeyState>,
    bindings: Vec<GlobalShortcutBinding>,
) -> Result<Vec<GlobalShortcutStatus>, String> {
    let validated = validate_global_bindings(&bindings)?;
    let previous = state.bindings.lock().map_err(|_| "Global shortcut state is unavailable.".to_string())?.clone();
    let manager = app.global_shortcut();
    for binding in previous.values() {
        let _ = manager.unregister(binding.as_str());
    }
    let mut registered: Vec<(String, String, Shortcut)> = Vec::new();
    for (action, native, shortcut) in &validated {
        if let Err(error) = manager.register(native.as_str()) {
            for binding in &registered {
                let _ = manager.unregister(binding.1.as_str());
            }
            for binding in previous.values() {
                let _ = manager.register(binding.as_str());
            }
            return Err(format!("Could not register {action}: {error}"));
        }
        registered.push((action.clone(), native.clone(), *shortcut));
    }
    let mut next_bindings = HashMap::new();
    let mut next_actions = HashMap::new();
    for (action, native, shortcut) in &registered {
        next_bindings.insert(action.clone(), native.clone());
        next_actions.insert(shortcut.id(), action.clone());
    }
    *state.bindings.lock().map_err(|_| "Global shortcut state is unavailable.".to_string())? = next_bindings;
    *state.actions_by_id.lock().map_err(|_| "Global shortcut state is unavailable.".to_string())? = next_actions;
    Ok(registered.into_iter().map(|(action, binding, _)| GlobalShortcutStatus { action, binding, registered: true }).collect())
}

#[cfg(desktop)]
#[tauri::command]
fn unregister_global_shortcuts(app: AppHandle, state: State<'_, GlobalHotkeyState>) -> Result<(), String> {
    let bindings = state.bindings.lock().map_err(|_| "Global shortcut state is unavailable.".to_string())?.clone();
    for binding in bindings.values() {
        let _ = app.global_shortcut().unregister(binding.as_str());
    }
    state.bindings.lock().map_err(|_| "Global shortcut state is unavailable.".to_string())?.clear();
    state.actions_by_id.lock().map_err(|_| "Global shortcut state is unavailable.".to_string())?.clear();
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
fn global_shortcut_status(state: State<'_, GlobalHotkeyState>) -> Result<Vec<GlobalShortcutStatus>, String> {
    Ok(state.bindings.lock().map_err(|_| "Global shortcut state is unavailable.".to_string())?.iter().map(|(action, binding)| GlobalShortcutStatus { action: action.clone(), binding: binding.clone(), registered: true }).collect())
}

#[tauri::command]
fn get_runtime_diagnostics() -> Vec<runtime::RuntimeDiagnostic> {
    runtime::diagnostics()
}

#[tauri::command]
fn refresh_runtime_diagnostics() -> Vec<runtime::RuntimeDiagnostic> {
    runtime::invalidate_diagnostics_cache();
    runtime::diagnostics()
}

#[tauri::command]
fn get_engine_inventory() -> Vec<engine_update::EngineStatus> {
    engine_update::inventory()
}

#[tauri::command]
fn get_distribution_policy() -> distribution::DistributionPolicy {
    distribution::policy()
}

#[tauri::command]
fn assert_direct_application_updates_allowed() -> Result<(), String> {
    distribution::reject_store_restricted("Direct application updates")
}

#[tauri::command]
fn refresh_engine_inventory() -> Vec<engine_update::EngineStatus> {
    runtime::invalidate_diagnostics_cache();
    engine_update::inventory()
}

#[tauri::command]
fn get_app_update_target() -> String {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => "aarch64-apple-darwin".into(),
        ("macos", "x86_64") => "x86_64-apple-darwin".into(),
        ("windows", "x86_64") => "x86_64-pc-windows-msvc".into(),
        _ => "unknown".into(),
    }
}

fn bundle_path_for_executable(executable: &Path) -> Option<PathBuf> {
    executable.ancestors().find(|path| path.extension().and_then(|value| value.to_str()) == Some("app")).map(|path| fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf()))
}

fn homebrew_prefixes() -> Vec<PathBuf> {
    let mut prefixes = vec![PathBuf::from("/opt/homebrew"), PathBuf::from("/usr/local")];
    if let Some(path) = env::var_os("HOMEBREW_PREFIX") { prefixes.push(PathBuf::from(path)); }
    if let Some(path) = env::var_os("PATH") {
        for entry in env::split_paths(&path) {
            if entry.file_name().and_then(|value| value.to_str()) == Some("bin") {
                if let Some(prefix) = entry.parent() {
                    if prefix.join("bin/brew").is_file() { prefixes.push(prefix.to_path_buf()); }
                }
            }
        }
    }
    prefixes.sort();
    prefixes.dedup();
    prefixes
}

fn homebrew_cask_bundles() -> Vec<PathBuf> {
    let mut bundles = Vec::new();
    for prefix in homebrew_prefixes() {
        let cask_root = prefix.join("Caskroom/nd-image-converter");
        let Ok(versions) = fs::read_dir(cask_root) else { continue; };
        for version in versions.flatten() {
            let bundle = version.path().join("ND Image Converter.app");
            if bundle.is_dir() { bundles.push(fs::canonicalize(&bundle).unwrap_or(bundle)); }
        }
    }
    bundles
}

fn classify_installation_path(executable: &Path, homebrew_bundles: &[PathBuf]) -> &'static str {
    let bundle = bundle_path_for_executable(executable);
    let text = executable.to_string_lossy();
    if text.contains("/Local-Build/") || text.contains("/src-tauri/target/") || text.contains("\\target\\") {
        return "development";
    }
    if bundle.as_ref().is_some_and(|candidate| homebrew_bundles.iter().any(|known| known == candidate)) {
        return "homebrew";
    }
    if text.contains("/Applications/") || text.contains("\\Program Files\\") || text.contains("\\Program Files (x86)\\") {
        return "direct";
    }
    "unknown"
}

#[tauri::command]
fn get_installation_method() -> String {
    let Ok(executable) = env::current_exe() else { return "unknown".into(); };
    classify_installation_path(&executable, &homebrew_cask_bundles()).into()
}

#[tauri::command]
async fn check_engine_updates() -> engine_update::UpdateCheckResult {
    if let Err(message) = distribution::reject_store_restricted("Managed media-engine updates") {
        return engine_update::UpdateCheckResult::blocked(message);
    }
    engine_update::check_updates().await
}

#[tauri::command]
fn rollback_engine(engine: String) -> Result<engine_update::EngineStatus, String> {
    distribution::reject_store_restricted("Managed media-engine rollback")?;
    engine_update::rollback(&engine)
}

#[tauri::command]
fn install_engine_update(
    _state: State<'_, AppState>,
    mut request: engine_update::InstallRequest,
) -> Result<engine_update::EngineStatus, String> {
    distribution::reject_store_restricted("Managed media-engine installation")?;
    request.active_jobs = request.active_jobs.max(download::active_job_count());
    engine_update::validate_install_asset(&request.asset)?;
    engine_update::install_from_staging(request)
}

#[tauri::command]
async fn download_engine_update(
    app: AppHandle,
    state: State<'_, AppState>,
    asset: engine_update::EngineAsset,
) -> Result<String, String> {
    distribution::reject_store_restricted("Managed media-engine downloads")?;
    let cancel = state.is_engine_update_cancelled.clone();
    engine_update::download_verified_asset(&asset, &cancel, |completed, total| {
        let _ = app.emit("engine-update-progress", serde_json::json!({ "completed": completed, "total": total }));
    }).await
}

#[tauri::command]
fn cancel_engine_update(state: State<'_, AppState>) {
    state.is_engine_update_cancelled.store(true, Ordering::SeqCst);
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchSizeEstimation {
    pub total_original_bytes: u64,
    pub total_estimated_bytes: u64,
    pub savings_percentage: f64,
    pub quality_tier: String,
}

#[tauri::command]
async fn probe_video(path: String) -> Result<video::VideoInfo, String> {
    video::probe(&path)
}

#[tauri::command]
async fn analyze_video_url(
    request: download::AnalyzeRequest,
) -> Result<download::DownloadMetadata, String> {
    download::validate_distribution_request(&request.auth_browser)?;
    download::reset_for_analysis();
    tauri::async_runtime::spawn_blocking(move || download::analyze(&request))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn download_gallery_url(
    app: AppHandle,
    job_id: String,
    request: download::GalleryDownloadRequest,
) -> Result<String, String> {
    download::validate_distribution_request(&request.auth_browser)?;
    download::begin(&job_id);
    let job_id_for_worker = job_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || download::download_gallery(app, request, &job_id_for_worker))
        .await
        .map_err(|e| e.to_string());
    download::finish(&job_id);
    result?
}

#[tauri::command]
async fn analyze_gallery_url(
    request: download::GalleryAnalyzeRequest,
) -> Result<download::GalleryMetadata, String> {
    download::validate_distribution_request(&request.auth_browser)?;
    download::reset_for_analysis();
    tauri::async_runtime::spawn_blocking(move || download::analyze_gallery(&request))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn cancel_media_download(job_id: String) {
    download::cancel(&job_id);
}

#[tauri::command]
async fn download_video_url(
    app: AppHandle,
    job_id: String,
    request: download::DownloadRequest,
) -> Result<String, String> {
    download::validate_distribution_request(&request.auth_browser)?;
    download::begin(&job_id);
    let job_id_for_worker = job_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || download::download(app, request, &job_id_for_worker))
        .await
        .map_err(|e| e.to_string());
    download::finish(&job_id);
    result?
}

#[tauri::command]
async fn grab_video_still(options: video::StillOptions) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || video::extract_still(options))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn export_video_to_gif(
    app: AppHandle,
    state: State<'_, AppState>,
    options: video::GifOptions,
) -> Result<String, String> {
    state.is_gif_cancelled.store(false, Ordering::SeqCst);
    let cancel = state.is_gif_cancelled.clone();
    tauri::async_runtime::spawn_blocking(move || {
        video::export_with_progress(options, cancel, |progress| {
            let _ = app.emit("video-gif-progress", progress);
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn cancel_video_gif_render(state: State<'_, AppState>) {
    state.is_gif_cancelled.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn convert_video(options: video::VideoConvertOptions) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || video::convert(options))
        .await
        .map_err(|e| e.to_string())?
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct VideoBatchOptions {
    input_paths: Vec<String>,
    output_format: String,
    video_codec: String,
    quality: u8,
    audio: bool,
    #[serde(default = "default_rate_control")]
    rate_control: String,
    #[serde(default = "default_crf")]
    crf: u8,
    #[serde(default)]
    bitrate_kbps: Option<u32>,
    #[serde(default = "default_audio_codec")]
    audio_codec: String,
    #[serde(default = "default_audio_bitrate")]
    audio_bitrate_kbps: u32,
    #[serde(default)]
    fast_start: bool,
    #[serde(default)]
    max_height: Option<u32>,
    output_directory: Option<String>,
    force_cfr: bool,
    target_fps: Option<f64>,
}

fn default_rate_control() -> String { "crf".into() }
fn default_crf() -> u8 { 48 }
fn default_audio_codec() -> String { "aac".into() }
fn default_audio_bitrate() -> u32 { 128 }

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct VideoBatchProgress {
    file_path: String,
    status: String,
    output_path: Option<String>,
    error: Option<String>,
    completed: usize,
    total: usize,
}

#[tauri::command]
async fn convert_videos(app: AppHandle, batch: VideoBatchOptions) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let total = batch.input_paths.len();
        let mut results = Vec::new();
        let mut used_outputs = std::collections::HashSet::new();
        for (index, input_path) in batch.input_paths.into_iter().enumerate() {
            let _ = app.emit(
                "video-batch-progress",
                VideoBatchProgress {
                    file_path: input_path.clone(),
                    status: "converting".into(),
                    output_path: None,
                    error: None,
                    completed: index,
                    total,
                },
            );
            let source = Path::new(&input_path);
            let directory = batch
                .output_directory
                .clone()
                .map(std::path::PathBuf::from)
                .unwrap_or_else(|| source.parent().unwrap_or(Path::new(".")).to_path_buf());
            let stem = source
                .file_stem()
                .and_then(|value| value.to_str())
                .unwrap_or("output");
            let mut suffix = 0;
            let output_filename = loop {
                let name = if suffix == 0 {
                    format!("{stem}.{}", batch.output_format)
                } else {
                    format!("{stem}-{suffix}.{}", batch.output_format)
                };
                let candidate = directory.join(&name);
                if !candidate.exists() && used_outputs.insert(candidate) {
                    break name;
                }
                suffix += 1;
            };
            let result = video::convert(video::VideoConvertOptions {
                input_path: input_path.clone(),
                output_format: batch.output_format.clone(),
                video_codec: batch.video_codec.clone(),
                quality: batch.quality,
                audio: batch.audio,
                rate_control: batch.rate_control.clone(),
                crf: batch.crf,
                bitrate_kbps: batch.bitrate_kbps,
                audio_codec: batch.audio_codec.clone(),
                audio_bitrate_kbps: batch.audio_bitrate_kbps,
                fast_start: batch.fast_start,
                max_height: batch.max_height,
                output_directory: batch.output_directory.clone(),
                force_cfr: batch.force_cfr,
                target_fps: batch.target_fps,
                output_filename: Some(output_filename),
            });
            match result {
                Ok(output_path) => {
                    results.push(output_path.clone());
                    let _ = app.emit(
                        "video-batch-progress",
                        VideoBatchProgress {
                            file_path: input_path,
                            status: "completed".into(),
                            output_path: Some(output_path),
                            error: None,
                            completed: index + 1,
                            total,
                        },
                    );
                }
                Err(error) => {
                    let _ = app.emit(
                        "video-batch-progress",
                        VideoBatchProgress {
                            file_path: input_path,
                            status: "failed".into(),
                            output_path: None,
                            error: Some(error),
                            completed: index + 1,
                            total,
                        },
                    );
                }
            }
        }
        Ok(results)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn calculate_quality_estimate(
    items: Vec<ImageMetadata>,
    format: OutputFormat,
    quality: u8,
) -> BatchSizeEstimation {
    let mut total_orig: u64 = 0;
    let mut total_est: u64 = 0;

    for item in &items {
        total_orig += item.size;
        let est = estimate_single_file_size(item.size, item.width, item.height, &format, quality);
        total_est += est;
    }

    let savings = if total_orig > 0 && total_est < total_orig {
        ((total_orig - total_est) as f64 / total_orig as f64) * 100.0
    } else {
        0.0
    };

    let tier = match quality {
        95..=100 => "Near Lossless",
        80..=94 => "High Studio Quality",
        65..=79 => "Web Balanced",
        50..=64 => "Maximum Compression",
        _ => "Aggressive Space Saver",
    };

    BatchSizeEstimation {
        total_original_bytes: total_orig,
        total_estimated_bytes: total_est,
        savings_percentage: (savings * 10.0).round() / 10.0,
        quality_tier: tier.to_string(),
    }
}

#[tauri::command]
async fn fetch_batch_metadata(paths: Vec<String>) -> Vec<Option<ImageMetadata>> {
    paths
        .into_par_iter()
        .map(|p| get_image_metadata(&p).ok())
        .collect()
}

#[tauri::command]
async fn read_image_as_data_url(path: String) -> Result<String, String> {
    let data = std::fs::read(&path).map_err(|e| e.to_string())?;
    use base64::Engine;
    let base64_str = base64::engine::general_purpose::STANDARD.encode(&data);

    let ext = std::path::Path::new(&path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("png")
        .to_lowercase();

    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "gif" => "image/gif",
        _ => "image/png",
    };

    Ok(format!("data:{};base64,{}", mime, base64_str))
}

#[tauri::command]
async fn reveal_in_finder(path: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-R", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .args(["/select,", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    #[cfg(target_os = "linux")]
    {
        let p = std::path::Path::new(&path);
        let dir = p.parent().unwrap_or(p);
        std::process::Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    Ok(())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct GifOutputAccessRequest {
    path: String,
    allowed_directory: String,
}

fn validate_gif_output_path(request: &GifOutputAccessRequest) -> Result<PathBuf, String> {
    let requested = Path::new(&request.path);
    if !requested.is_absolute() || request.path.contains('\0') {
        return Err("GIF output path must be an absolute local path.".into());
    }
    let output = fs::canonicalize(requested)
        .map_err(|_| "The completed GIF is no longer available at that path.".to_string())?;
    if !output.is_file() || output.extension().and_then(|value| value.to_str()).map(|value| value.eq_ignore_ascii_case("gif")) != Some(true) {
        return Err("Only an existing GIF output can be opened.".into());
    }
    let allowed_directory = fs::canonicalize(Path::new(&request.allowed_directory))
        .map_err(|_| "The GIF output directory is no longer available.".to_string())?;
    if !allowed_directory.is_dir() || output.parent() != Some(allowed_directory.as_path()) {
        return Err("This GIF is outside its authorized output directory.".into());
    }
    Ok(output)
}

fn validate_output_directory(directory: &str) -> Result<PathBuf, String> {
    let path = Path::new(directory);
    if !path.is_absolute() || directory.contains('\0') {
        return Err("Output folder must be an absolute local path.".into());
    }
    let canonical = fs::canonicalize(path).map_err(|_| "The output folder is no longer available.".to_string())?;
    if !canonical.is_dir() {
        return Err("The output path is not a folder.".into());
    }
    Ok(canonical)
}

#[tauri::command]
async fn open_gif_output(app: AppHandle, request: GifOutputAccessRequest) -> Result<(), String> {
    let output = validate_gif_output_path(&request)?;
    app.opener()
        .open_path(output.to_string_lossy().into_owned(), None::<String>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn reveal_gif_output(request: GifOutputAccessRequest) -> Result<(), String> {
    let output = validate_gif_output_path(&request)?;
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-R", output.to_string_lossy().as_ref()])
            .spawn()
            .map_err(|error| error.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .args(["/select,", output.to_string_lossy().as_ref()])
            .spawn()
            .map_err(|error| error.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        let directory = output.parent().unwrap_or(output.as_path());
        std::process::Command::new("xdg-open")
            .arg(directory)
            .spawn()
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn open_gif_output_folder(app: AppHandle, directory: String) -> Result<(), String> {
    let directory = validate_output_directory(&directory)?;
    app.opener()
        .open_path(directory.to_string_lossy().into_owned(), None::<String>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn start_batch_conversion(
    app: AppHandle,
    state: State<'_, AppState>,
    files: Vec<String>,
    options: ConversionOptions,
) -> Result<(), String> {
    state.is_cancelled.store(false, Ordering::SeqCst);
    let total = files.len();

    let is_cancelled = state.is_cancelled.clone();
    let completed_counter = std::sync::atomic::AtomicUsize::new(0);

    files.into_par_iter().for_each(|file_path| {
        if is_cancelled.load(Ordering::SeqCst) {
            return;
        }

        let result = process_single_image(&file_path, &options);
        let completed = completed_counter.fetch_add(1, Ordering::SeqCst) + 1;

        let payload = match result {
            Ok(res) => ProgressPayload {
                file_path: file_path.clone(),
                output_path: Some(res.output_path),
                output_size: Some(res.output_size),
                success: true,
                error: None,
                completed,
                total,
            },
            Err(e) => ProgressPayload {
                file_path: file_path.clone(),
                output_path: None,
                output_size: None,
                success: false,
                error: Some(e.to_string()),
                completed,
                total,
            },
        };

        let _ = app.emit("conversion-progress", payload);
    });

    Ok(())
}

#[tauri::command]
async fn cancel_conversion(state: State<'_, AppState>) -> Result<(), String> {
    state.is_cancelled.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
async fn start_watch_automation(
    app: AppHandle,
    state: State<'_, AppState>,
    watch_path: String,
    output_path: String,
    options: ConversionOptions,
    video_options: video::VideoConvertOptions,
) -> Result<(), String> {
    start_folder_watcher(
        app,
        &state.watcher_state,
        watch_path,
        output_path,
        options,
        video_options,
    )
}

#[tauri::command]
async fn stop_watch_automation(state: State<'_, AppState>) -> Result<(), String> {
    stop_folder_watcher(&state.watcher_state)
}
fn collect_images_recursively(path: &Path, result: &mut Vec<String>) {
    let valid_extensions = [
        "jpg", "jpeg", "png", "webp", "svg", "bmp", "ico", "gif", "tiff", "tif", "tga", "pnm",
        "qoi", "avif", "arw", "cr2", "crw", "dng", "nef", "orf", "pef", "raf", "rw2", "sr2", "srf",
        "psd", "exr", "heic", "heif",
    ];

    if path.is_file() {
        if let Some(ext) = path.extension().and_then(|s| s.to_str()) {
            if valid_extensions.contains(&ext.to_lowercase().as_str()) {
                result.push(path.to_string_lossy().to_string());
            }
        }
    } else if path.is_dir() {
        if let Ok(entries) = std::fs::read_dir(path) {
            for entry in entries.flatten() {
                collect_images_recursively(&entry.path(), result);
            }
        }
    }
}

#[tauri::command]
async fn scan_dropped_paths(paths: Vec<String>) -> Vec<String> {
    let mut image_paths = Vec::new();
    for p in paths {
        let path = Path::new(&p);
        collect_images_recursively(path, &mut image_paths);
    }
    image_paths
}

fn maybe_run_runtime_probe() {
    if !env::args().any(|argument| argument == "--nd-runtime-inventory") {
        return;
    }

    let Some(output_path) = env::var_os("ND_RUNTIME_PROBE_OUTPUT") else {
        eprintln!("ND_RUNTIME_PROBE_OUTPUT is required with --nd-runtime-inventory");
        std::process::exit(2);
    };
    let diagnostics = runtime::diagnostics();
    let inventory = engine_update::inventory();
    let all_bundled_ready = inventory.len() == 5
        && inventory
            .iter()
            .all(|item| item.status == "available" && item.source == "bundled");
    let payload = serde_json::json!({
        "operatingSystem": env::consts::OS,
        "architecture": env::consts::ARCH,
        "executableDirectory": runtime::executable_directory(),
        "resourceDirectory": runtime::resource_directory(),
        "diagnostics": diagnostics,
        "inventory": inventory,
    });
    let result = serde_json::to_vec_pretty(&payload)
        .map_err(|error| error.to_string())
        .and_then(|data| fs::write(&output_path, data).map_err(|error| error.to_string()));
    if let Err(error) = result {
        eprintln!("Could not write runtime probe: {error}");
        std::process::exit(2);
    }
    std::process::exit(if all_bundled_ready { 0 } else { 1 });
}

fn maybe_run_engine_update_probe() {
    if !env::args().any(|argument| argument == "--nd-engine-update-check") {
        return;
    }

    let Some(output_path) = env::var_os("ND_ENGINE_UPDATE_PROBE_OUTPUT") else {
        eprintln!("ND_ENGINE_UPDATE_PROBE_OUTPUT is required with --nd-engine-update-check");
        std::process::exit(2);
    };
    let result = tauri::async_runtime::block_on(engine_update::check_updates());
    let payload = serde_json::json!({
        "operatingSystem": env::consts::OS,
        "architecture": env::consts::ARCH,
        "result": result,
    });
    let write_result = serde_json::to_vec_pretty(&payload)
        .map_err(|error| error.to_string())
        .and_then(|data| fs::write(&output_path, data).map_err(|error| error.to_string()));
    if let Err(error) = write_result {
        eprintln!("Could not write engine update probe: {error}");
        std::process::exit(2);
    }
    std::process::exit(if matches!(payload["result"]["state"].as_str(), Some("upToDate" | "updateAvailable")) {
        0
    } else {
        1
    });
}

fn engine_update_lifecycle_payload(app: &AppHandle) -> serde_json::Value {
    let engine = env::var("ND_ENGINE_UPDATE_PROBE_ENGINE").unwrap_or_else(|_| "yt-dlp".into());
    let result = tauri::async_runtime::block_on(async {
        if matches!(
            env::var("ND_ENGINE_UPDATE_SEED_BUNDLED").as_deref(),
            Ok("1") | Ok("true")
        ) {
            engine_update::seed_bundled_baseline(&engine)?;
        }
        let check = engine_update::check_updates().await;
        let asset = check
            .updates
            .iter()
            .find(|candidate| candidate.engine == engine)
            .cloned()
            .ok_or_else(|| format!("no hosted update was offered for {engine}"))?;
        let cancel = AtomicBool::new(false);
        let staged_path = engine_update::download_verified_asset(&asset, &cancel, |_, _| {})
            .await?;
        let activated = engine_update::install_from_staging(engine_update::InstallRequest {
            asset: asset.clone(),
            staged_path,
            active_jobs: 0,
        })?;
        let media_before_rollback = run_engine_update_media_probe(app, &engine, "after-update")?;
        let rolled_back = engine_update::rollback(&engine)?;
        let media_after_rollback = run_engine_update_media_probe(app, &engine, "after-rollback")?;
        Ok::<_, String>((check, asset, activated, rolled_back, media_before_rollback, media_after_rollback))
    });
    match result {
        Ok((check, asset, activated, rolled_back, media_before_rollback, media_after_rollback)) => serde_json::json!({
            "operatingSystem": env::consts::OS,
            "architecture": env::consts::ARCH,
            "check": check,
            "asset": asset,
            "activated": activated,
            "rolledBack": rolled_back,
            "mediaBeforeRollback": media_before_rollback,
            "mediaAfterRollback": media_after_rollback,
        }),
        Err(error) => serde_json::json!({
            "operatingSystem": env::consts::OS,
            "architecture": env::consts::ARCH,
            "error": error,
        }),
    }
}

fn write_engine_update_lifecycle_payload(payload: &serde_json::Value) -> Result<(), String> {
    let output_path = env::var_os("ND_ENGINE_UPDATE_PROBE_OUTPUT")
        .ok_or_else(|| "ND_ENGINE_UPDATE_PROBE_OUTPUT is required with --nd-engine-update-lifecycle".to_string())?;
    let data = serde_json::to_vec_pretty(payload).map_err(|error| error.to_string())?;
    fs::write(output_path, data).map_err(|error| error.to_string())
}

fn maybe_run_engine_update_lifecycle_probe(app: &AppHandle) {
    if !env::args().any(|argument| argument == "--nd-engine-update-lifecycle") {
        return;
    }

    let payload = engine_update_lifecycle_payload(app);
    if let Err(error) = write_engine_update_lifecycle_payload(&payload) {
        eprintln!("Could not write engine update lifecycle probe: {error}");
        std::process::exit(2);
    }
    std::process::exit(if payload.get("error").is_none() { 0 } else { 1 });
}

/// Run the packaged lifecycle probe without entering the GUI event loop.
/// Native acceptance uses this path on headless macOS runners; production
/// application startup remains unchanged.
pub fn run_headless_engine_update_lifecycle_probe() -> i32 {
    if !std::env::args().any(|argument| argument == "--nd-engine-update-lifecycle") {
        return 2;
    }
    let app = match tauri::Builder::default().build(app_context()) {
        Ok(app) => app,
        Err(error) => {
            eprintln!("Could not build headless Tauri context: {error}");
            return 2;
        }
    };
    runtime::initialize(&app.handle());
    let _ = engine_update::cleanup_staging();
    let payload = engine_update_lifecycle_payload(&app.handle());
    if let Err(error) = write_engine_update_lifecycle_payload(&payload) {
        eprintln!("Could not write headless engine update lifecycle probe: {error}");
        return 2;
    }
    if payload.get("error").is_none() { 0 } else { 1 }
}

fn app_context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

fn run_engine_update_media_probe(app: &AppHandle, engine: &str, phase: &str) -> Result<String, String> {
    let variable = if engine == "gallery-dl" {
        "ND_ENGINE_UPDATE_GALLERY_URL"
    } else {
        "ND_ENGINE_UPDATE_MEDIA_URL"
    };
    let Ok(url) = env::var(variable) else {
        return Ok(format!("not-run: {variable} was not provided"));
    };
    let root = runtime::managed_root().ok_or_else(|| "managed runtime root is unavailable".to_string())?;
    let output_directory = env::var_os("ND_ENGINE_UPDATE_MEDIA_OUTPUT")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| root.join("media-probe"))
        .join(phase);
    fs::create_dir_all(&output_directory).map_err(|error| error.to_string())?;
    let job_id = format!("engine-update-e2e-{engine}-{phase}");
    download::begin(&job_id);
    let result = if engine == "gallery-dl" {
        download::download_gallery(
            app.clone(),
            download::GalleryDownloadRequest {
                url,
                auth_browser: None,
                output_directory: Some(output_directory.to_string_lossy().into_owned()),
                selected_indices: None,
            },
            &job_id,
        )
    } else {
        download::download(
            app.clone(),
            download::DownloadRequest {
                url,
                format_id: "best".into(),
                audio_available: false,
                max_height: None,
                container: Some("mp4".into()),
                auth_browser: None,
                output_directory: Some(output_directory.to_string_lossy().into_owned()),
                playlist: false,
                playlist_items: None,
                audio_format: None,
                connections: Some(1),
            },
            &job_id,
        )
    };
    download::finish(&job_id);
    result
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(desktop)]
    {
        builder = builder
            .manage(GlobalHotkeyState::default())
            .plugin(
                tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(|app, shortcut, event| {
                        if event.state() != ShortcutState::Pressed {
                            return;
                        }
                        let action = app
                            .state::<GlobalHotkeyState>()
                            .actions_by_id
                            .lock()
                            .ok()
                            .and_then(|actions| actions.get(&shortcut.id()).cloned());
                        if let Some(action) = action {
                            let _ = app.emit("nd-global-shortcut", serde_json::json!({
                                "action": action,
                                "binding": (*shortcut).into_string(),
                            }));
                        }
                    })
                    .build(),
            );
    }

    builder
        .setup(|app| {
            runtime::initialize(&app.handle());
            let _ = engine_update::cleanup_staging();
            maybe_run_engine_update_lifecycle_probe(&app.handle());
            maybe_run_engine_update_probe();
            maybe_run_runtime_probe();
            Ok(())
        })
        .manage(AppState {
            is_cancelled: Arc::new(AtomicBool::new(false)),
            is_gif_cancelled: Arc::new(AtomicBool::new(false)),
            is_engine_update_cancelled: Arc::new(AtomicBool::new(false)),
            watcher_state: FolderWatcherState::new(),
        })
        .invoke_handler(tauri::generate_handler![
            fetch_batch_metadata,
            read_image_as_data_url,
            reveal_in_finder,
            start_batch_conversion,
            cancel_conversion,
            start_watch_automation,
            stop_watch_automation,
            calculate_quality_estimate,
            scan_dropped_paths,
            get_runtime_diagnostics,
            refresh_runtime_diagnostics,
            get_engine_inventory,
            refresh_engine_inventory,
            get_distribution_policy,
            assert_direct_application_updates_allowed,
            get_app_update_target,
            get_installation_method,
            check_engine_updates,
            rollback_engine,
            install_engine_update,
            download_engine_update,
            cancel_engine_update,
            probe_video,
            analyze_video_url,
            download_video_url,
            download_gallery_url,
            analyze_gallery_url,
            cancel_media_download,
            open_gif_output,
            reveal_gif_output,
            open_gif_output_folder,
            export_video_to_gif,
            cancel_video_gif_render,
            convert_video,
            convert_videos,
            grab_video_still,
            #[cfg(desktop)]
            register_global_shortcuts,
            #[cfg(desktop)]
            unregister_global_shortcuts,
            #[cfg(desktop)]
            global_shortcut_status
        ])
        .run(app_context())
        .expect("error while running tauri application");
}

#[cfg(all(test, desktop))]
mod global_hotkey_tests {
    use super::*;

    #[test]
    fn rejects_unmodified_global_bindings() {
        assert!(native_global_binding("A").is_err());
    }

    #[test]
    fn maps_portable_modifiers_and_rejects_reserved_bindings() {
        assert_eq!(native_global_binding("Mod+Shift+F12").unwrap(), "CommandOrControl+Shift+F12");
        assert!(native_global_binding("Mod+Q").is_err());
    }

    #[test]
    fn enforces_the_safe_global_action_allowlist_and_duplicate_detection() {
        let allowed = vec![GlobalShortcutBinding { action: "global.openReference".into(), binding: "Mod+Shift+F12".into() }];
        assert!(validate_global_bindings(&allowed).is_ok());
        let unsafe_action = vec![GlobalShortcutBinding { action: "queue.renderAll".into(), binding: "Mod+Shift+F12".into() }];
        assert!(validate_global_bindings(&unsafe_action).is_err());
        let duplicate = vec![
            GlobalShortcutBinding { action: "global.openReference".into(), binding: "Mod+Shift+F12".into() },
            GlobalShortcutBinding { action: "global.openShortcuts".into(), binding: "Mod+Shift+F12".into() },
        ];
        assert!(validate_global_bindings(&duplicate).is_err());
    }
}

#[cfg(test)]
mod gif_output_access_tests {
    use super::*;

    fn test_directory() -> PathBuf {
        std::env::temp_dir().join(format!("nd-gif-output-access-{}", std::process::id()))
    }

    #[test]
    fn only_allows_existing_gifs_in_the_authorized_output_directory() {
        let root = test_directory();
        let authorized = root.join("authorized");
        let outside = root.join("outside");
        fs::create_dir_all(&authorized).unwrap();
        fs::create_dir_all(&outside).unwrap();
        let allowed_gif = authorized.join("clip with unicode-ảnh.gif");
        let outside_gif = outside.join("other.gif");
        fs::write(&allowed_gif, b"GIF89a").unwrap();
        fs::write(&outside_gif, b"GIF89a").unwrap();

        let allowed = GifOutputAccessRequest { path: allowed_gif.to_string_lossy().into_owned(), allowed_directory: authorized.to_string_lossy().into_owned() };
        assert!(validate_gif_output_path(&allowed).is_ok());
        let rejected = GifOutputAccessRequest { path: outside_gif.to_string_lossy().into_owned(), allowed_directory: authorized.to_string_lossy().into_owned() };
        assert!(validate_gif_output_path(&rejected).is_err());

        let _ = fs::remove_dir_all(root);
    }
}

#[cfg(test)]
mod installation_method_tests {
    use super::*;

    #[test]
    fn classifies_development_homebrew_direct_and_unknown_paths() {
        let homebrew = PathBuf::from("/opt/homebrew/Caskroom/nd-image-converter/0.9.2/ND Image Converter.app");
        assert_eq!(classify_installation_path(Path::new("/Users/test/nd-image-converter/Local-Build/ND Image Converter.app/Contents/MacOS/nd-image-converter"), &[]), "development");
        assert_eq!(classify_installation_path(&homebrew.join("Contents/MacOS/nd-image-converter"), std::slice::from_ref(&homebrew)), "homebrew");
        assert_eq!(classify_installation_path(Path::new("/Applications/ND Image Converter.app/Contents/MacOS/nd-image-converter"), &[]), "direct");
        assert_eq!(classify_installation_path(Path::new("/tmp/ND Image Converter.app/Contents/MacOS/nd-image-converter"), &[]), "unknown");
    }
}
