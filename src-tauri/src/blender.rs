use std::collections::HashSet;
use std::env;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use chrono::Local;
use regex::Regex;
use serde_json::Value;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::models::{
    BackupResult, BlenderInstallation, InstallResult, InstalledAddon, MigrationResult,
};

static HELPER_PIDS: Mutex<Vec<u32>> = Mutex::new(Vec::new());

struct HelperBlenderGuard {
    pid: u32,
}

impl HelperBlenderGuard {
    fn enter(pid: u32) -> Self {
        HELPER_PIDS
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .push(pid);
        Self { pid }
    }
}

impl Drop for HelperBlenderGuard {
    fn drop(&mut self) {
        let mut pids = HELPER_PIDS
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(index) = pids.iter().position(|pid| *pid == self.pid) {
            pids.remove(index);
        }
    }
}

fn helper_pids() -> Vec<u32> {
    HELPER_PIDS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone()
}

fn output_with_timeout(cmd: &mut Command, timeout: Duration) -> Result<std::process::Output, String> {
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd
        .spawn()
        .map_err(|e| tr!("Blender launch error: {e}", "블렌더 실행 오류: {e}"))?;
    let _helper = HelperBlenderGuard::enter(child.id());
    let mut stdout = child.stdout.take();
    let mut stderr = child.stderr.take();
    let out_thread = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut pipe) = stdout {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });
    let err_thread = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut pipe) = stderr {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    });
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if start.elapsed() >= timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(tr!(
                    "Blender did not finish in time and was stopped.",
                    "블렌더가 제한 시간 안에 끝나지 않아 중지했습니다."
                ));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(40)),
            Err(e) => {
                return Err(tr!("Blender launch error: {e}", "블렌더 실행 오류: {e}"));
            }
        }
    };
    Ok(std::process::Output {
        status,
        stdout: out_thread.join().unwrap_or_default(),
        stderr: err_thread.join().unwrap_or_default(),
    })
}

const RESULT_MARKER: &str = "__ABM_INSTALL_RESULT__=";
const LIST_MARKER: &str = "__ABM_ADDON_LIST__=";
const DIRS_MARKER: &str = "__ABM_USER_DIRS__=";

fn blender_command(exe: &Path) -> Command {
    let mut cmd = Command::new(exe);
    cmd.env("PYTHONIOENCODING", "utf-8");
    cmd.env("PYTHONUTF8", "1");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn normalize_display_path(path: &Path) -> String {
    let resolved = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let s = resolved.to_string_lossy().to_string();
    if let Some(unc) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else if let Some(stripped) = s.strip_prefix(r"\\?\") {
        stripped.to_string()
    } else {
        s
    }
}

pub fn get_blender_config_root() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let base = env::var_os("APPDATA")
            .map(PathBuf::from)
            .or_else(dirs::config_dir)
            .unwrap_or_else(|| PathBuf::from("."));
        base.join("Blender Foundation").join("Blender")
    }
    #[cfg(target_os = "macos")]
    {
        dirs::home_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("Library")
            .join("Application Support")
            .join("Blender")
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        dirs::config_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("blender")
    }
}

pub fn query_blender_version(executable: &Path) -> Option<String> {
    if !executable.exists() || !executable.is_file() {
        return None;
    }
    let output = output_with_timeout(
        blender_command(executable).arg("--version"),
        Duration::from_secs(20),
    )
    .ok()?;
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    static VER_RE: OnceLock<Regex> = OnceLock::new();
    let re = VER_RE
        .get_or_init(|| Regex::new(r"(?i)Blender\s+(\d+\.\d+(?:\.\d+)?)").expect("valid regex"));
    re.captures(&combined)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())
}

pub fn inspect_blender_executable(
    executable: &Path,
    source: &str,
) -> Option<BlenderInstallation> {
    let version = query_blender_version(executable)?;
    let resolved_str = normalize_display_path(executable);
    let minor: String = version.split('.').take(2).collect::<Vec<_>>().join(".");
    let root = get_blender_config_root();
    let minor_dir = root.join(&minor);
    let config_dir = if minor_dir.exists() { minor_dir } else { root };

    Some(BlenderInstallation {
        version,
        executable_path: resolved_str,
        config_dir: Some(config_dir.to_string_lossy().to_string()),
        source: source.to_string(),
    })
}

fn steam_library_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    for var in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Some(base) = env::var_os(var) {
            roots.push(PathBuf::from(base).join("Steam"));
        }
    }
    let mut libraries = roots.clone();
    for root in &roots {
        let vdf = root.join("steamapps").join("libraryfolders.vdf");
        if let Ok(text) = fs::read_to_string(vdf) {
            for line in text.lines() {
                let trimmed = line.trim();
                if let Some(path) = trimmed
                    .strip_prefix("\"path\"")
                    .map(str::trim)
                    .and_then(|rest| rest.strip_prefix('"'))
                    .and_then(|rest| rest.strip_suffix('"'))
                {
                    libraries.push(PathBuf::from(path.replace("\\\\", "\\")));
                }
            }
        }
    }
    libraries
}

fn find_in_path(bin_name: &str) -> Option<PathBuf> {
    let paths = env::var_os("PATH")?;
    for dir in env::split_paths(&paths) {
        let candidate = dir.join(bin_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

pub fn detect_blender_installations() -> Vec<BlenderInstallation> {
    let mut candidates: Vec<(PathBuf, &str)> = Vec::new();

    #[cfg(target_os = "windows")]
    {
        if let Some(p) = find_in_path("blender.exe") {
            candidates.push((p, "path"));
        }
        for var in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
            if let Some(base) = env::var_os(var) {
                let bf = PathBuf::from(base).join("Blender Foundation");
                if let Ok(entries) = fs::read_dir(&bf) {
                    for entry in entries.flatten() {
                        let exe = entry.path().join("blender.exe");
                        if exe.is_file() {
                            candidates.push((exe, "auto"));
                        }
                    }
                }
            }
        }
        for steam_root in steam_library_roots() {
            let steam = steam_root
                .join("steamapps")
                .join("common")
                .join("Blender")
                .join("blender.exe");
            if steam.is_file() {
                candidates.push((steam, "auto"));
            }
        }
        if let Some(local) = env::var_os("LOCALAPPDATA") {
            let windows_apps = PathBuf::from(local).join("Microsoft").join("WindowsApps");
            for name in ["blender.exe", "blender-launcher.exe"] {
                let exe = windows_apps.join(name);
                if exe.is_file() {
                    candidates.push((exe, "auto"));
                }
            }
        }
        if let Some(program_files) = env::var_os("ProgramFiles") {
            let windows_apps = PathBuf::from(program_files).join("WindowsApps");
            if let Ok(entries) = fs::read_dir(&windows_apps) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_lowercase();
                    if !name.contains("blender") {
                        continue;
                    }
                    for relative in ["blender.exe", "Blender\\blender.exe"] {
                        let exe = entry.path().join(relative);
                        if exe.is_file() {
                            candidates.push((exe, "auto"));
                        }
                    }
                }
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(p) = find_in_path("blender") {
            candidates.push((p, "path"));
        }
        let mut roots = vec![PathBuf::from("/Applications")];
        if let Some(home) = dirs::home_dir() {
            roots.push(home.join("Applications"));
        }
        for root in roots {
            if let Ok(entries) = fs::read_dir(&root) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.starts_with("Blender") && name.ends_with(".app") {
                        let exe = entry
                            .path()
                            .join("Contents")
                            .join("MacOS")
                            .join("Blender");
                        if exe.is_file() {
                            candidates.push((exe, "auto"));
                        }
                    }
                }
            }
        }
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        if let Some(p) = find_in_path("blender") {
            candidates.push((p, "path"));
        }
        for p in [
            "/usr/bin/blender",
            "/usr/local/bin/blender",
            "/snap/bin/blender",
        ] {
            let path = PathBuf::from(p);
            if path.is_file() {
                candidates.push((path, "auto"));
            }
        }
        if let Ok(entries) = fs::read_dir("/opt") {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_lowercase();
                if name.starts_with("blender") {
                    let exe = entry.path().join("blender");
                    if exe.is_file() {
                        candidates.push((exe, "auto"));
                    }
                }
            }
        }
    }

    let mut seen = HashSet::new();
    let mut found = Vec::new();
    for (path, source) in candidates {
        let key = normalize_display_path(&path);
        if !seen.insert(key) {
            continue;
        }
        if let Some(inst) = inspect_blender_executable(&path, source) {
            found.push(inst);
        }
    }

    found.sort_by(|a, b| {
        let parse = |v: &str| -> Vec<u32> {
            v.split('.').filter_map(|p| p.parse::<u32>().ok()).collect()
        };
        parse(&b.version).cmp(&parse(&a.version))
    });
    found
}

fn run_blender_python_script(
    exe: &Path,
    tag: &str,
    script: &str,
) -> Result<std::process::Output, String> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_path = env::temp_dir().join(format!("abm_{tag}_{}_{stamp}.py", std::process::id()));
    fs::write(&tmp_path, script).map_err(|e| tr!("Failed to create temporary Python script: {e}", "임시 Python 스크립트 생성 실패: {e}"))?;
    let res = output_with_timeout(
        blender_command(exe)
            .args(["--background", "--python"])
            .arg(&tmp_path),
        Duration::from_secs(120),
    );
    let _ = fs::remove_file(&tmp_path);
    res
}

fn parse_toml_string_field(content: &str, key: &str) -> Option<String> {
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('#') {
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix(key) {
            let rest = rest.trim_start();
            if let Some(val) = rest.strip_prefix('=') {
                let val = val.trim();
                if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
                    || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
                {
                    return Some(val[1..val.len() - 1].to_string());
                }
            }
        }
    }
    None
}

fn parse_bl_info_name_version(content: &str) -> (Option<String>, String) {
    static NAME_RE: OnceLock<Regex> = OnceLock::new();
    static VER_RE: OnceLock<Regex> = OnceLock::new();
    let name_re = NAME_RE.get_or_init(|| {
        Regex::new(r#"["']name["']\s*:\s*["']([^"']+)["']"#).expect("valid regex")
    });
    let ver_re = VER_RE.get_or_init(|| {
        Regex::new(r#"["']version["']\s*:\s*\(([^)]+)\)"#).expect("valid regex")
    });
    let name = name_re
        .captures(content)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().trim().to_string());
    let version = ver_re
        .captures(content)
        .and_then(|c| c.get(1))
        .map(|m| {
            m.as_str()
                .split(',')
                .filter_map(|p| p.trim().parse::<u32>().ok().map(|n| n.to_string()))
                .collect::<Vec<_>>()
                .join(".")
        })
        .unwrap_or_default();
    (name, version)
}

/// Directly scan Blender's user `extensions/<repo>/*` and `scripts/addons/*` folders on disk.
/// Guarantees installed extensions (Blender 4.2+/5.x) and legacy add-ons are always discovered.
fn scan_user_addons_from_disk(blender: &BlenderInstallation) -> Vec<InstalledAddon> {
    let mut found = Vec::new();
    let minor: String = blender
        .version
        .split('.')
        .take(2)
        .collect::<Vec<_>>()
        .join(".");

    let mut base_dirs: Vec<PathBuf> = Vec::new();
    if let Some(ref cfg) = blender.config_dir {
        let p = PathBuf::from(cfg);
        if p.exists() {
            base_dirs.push(p);
        }
    }
    let root_minor = get_blender_config_root().join(&minor);
    if root_minor.exists() && !base_dirs.contains(&root_minor) {
        base_dirs.push(root_minor);
    }

    let mut seen_modules = HashSet::new();

    for base in base_dirs {
        // 1. Blender 4.2+/5.x Extensions: <base>/extensions/<repo>/<pkg>/blender_manifest.toml
        let ext_root = base.join("extensions");
        if let Ok(repos) = fs::read_dir(&ext_root) {
            for repo_entry in repos.flatten() {
                let repo_path = repo_entry.path();
                if !repo_path.is_dir() {
                    continue;
                }
                let repo_name = repo_entry.file_name().to_string_lossy().to_string();
                if repo_name.starts_with('.') {
                    continue;
                }
                if let Ok(pkgs) = fs::read_dir(&repo_path) {
                    for pkg_entry in pkgs.flatten() {
                        let pkg_path = pkg_entry.path();
                        if !pkg_path.is_dir() {
                            continue;
                        }
                        let pkg_id = pkg_entry.file_name().to_string_lossy().to_string();
                        if pkg_id.starts_with('.') || pkg_id == "__pycache__" {
                            continue;
                        }
                        let manifest = pkg_path.join("blender_manifest.toml");
                        if !manifest.is_file() && !pkg_path.join("__init__.py").is_file() {
                            continue;
                        }
                        let module = format!("bl_ext.{repo_name}.{pkg_id}");
                        if !seen_modules.insert(module.clone()) {
                            continue;
                        }
                        let (name, version) = if let Ok(toml_txt) = fs::read_to_string(&manifest) {
                            (
                                parse_toml_string_field(&toml_txt, "name")
                                    .unwrap_or_else(|| pkg_id.clone()),
                                parse_toml_string_field(&toml_txt, "version").unwrap_or_default(),
                            )
                        } else if let Ok(py_txt) = fs::read_to_string(pkg_path.join("__init__.py")) {
                            let (n, v) = parse_bl_info_name_version(&py_txt);
                            (n.unwrap_or_else(|| pkg_id.clone()), v)
                        } else {
                            (pkg_id.clone(), String::new())
                        };
                        found.push(InstalledAddon {
                            module,
                            name,
                            version,
                            enabled: false,
                            category: "Extension".to_string(),
                            is_user_addon: true,
                            install_path: Some(normalize_display_path(&pkg_path)),
                        });
                    }
                }
            }
        }

        // 2. Legacy Add-ons: <base>/scripts/addons/<pkg>
        let legacy_root = base.join("scripts").join("addons");
        if let Ok(entries) = fs::read_dir(&legacy_root) {
            for entry in entries.flatten() {
                let p = entry.path();
                let fname = entry.file_name().to_string_lossy().to_string();
                if fname.starts_with('.') || fname == "__pycache__" || fname == "modules" {
                    continue;
                }
                let (module, py_file) = if p.is_dir() && p.join("__init__.py").is_file() {
                    (fname.clone(), p.join("__init__.py"))
                } else if p.is_file() && fname.to_lowercase().ends_with(".py") {
                    (fname.trim_end_matches(".py").to_string(), p.clone())
                } else {
                    continue;
                };
                if !seen_modules.insert(module.clone()) {
                    continue;
                }
                let (name, version) = if let Ok(py_txt) = fs::read_to_string(&py_file) {
                    let (n, v) = parse_bl_info_name_version(&py_txt);
                    (n.unwrap_or_else(|| module.clone()), v)
                } else {
                    (module.clone(), String::new())
                };
                found.push(InstalledAddon {
                    module,
                    name,
                    version,
                    enabled: false,
                    category: "User Add-on".to_string(),
                    is_user_addon: true,
                    install_path: Some(normalize_display_path(&p)),
                });
            }
        }
    }

    found
}

/// List add-ons installed in the selected local Blender instance.
pub fn list_installed_addons(blender: &BlenderInstallation) -> Result<Vec<InstalledAddon>, String> {
    let exe = Path::new(&blender.executable_path);
    if !exe.exists() {
        return Err(tr!("Blender executable not found: {}", "블렌더 실행 파일을 찾을 수 없습니다: {}", exe.display()));
    }

    let script = r#"
import addon_utils, bpy, json, os
enabled_set = set(bpy.context.preferences.addons.keys())
user_scripts = os.path.normcase(bpy.utils.user_resource('SCRIPTS') or '')
cfg_dir = bpy.utils.user_resource('CONFIG') or ''
ext_dirs = []
if cfg_dir:
    ext_dirs.append(os.path.normcase(os.path.join(os.path.dirname(cfg_dir), 'extensions')))
try:
    for repo in bpy.context.preferences.extensions.repos:
        d = getattr(repo, 'directory', '') or ''
        if d:
            ext_dirs.append(os.path.normcase(d))
        elif hasattr(bpy.utils, 'extension_path_user'):
            try:
                p = bpy.utils.extension_path_user(repo.module, create=False)
                if p:
                    ext_dirs.append(os.path.normcase(p))
            except Exception:
                pass
except Exception:
    pass
items = []
seen_mods = set()
for mod in addon_utils.modules(refresh=True):
    try:
        info = addon_utils.module_bl_info(mod) or {}
        raw_file = getattr(mod, '__file__', '') or ''
        mod_file = os.path.normcase(raw_file)
        in_ext = any(ed and mod_file.startswith(ed) for ed in ext_dirs)
        is_user = bool((user_scripts and mod_file.startswith(user_scripts)) or in_ext or mod.__name__.startswith('bl_ext.'))
        install_path = (os.path.dirname(raw_file) if os.path.basename(raw_file).lower() == '__init__.py' else raw_file) if raw_file else None
        ver = info.get('version', ())
        ver_str = '.'.join(str(x) for x in ver) if isinstance(ver, (tuple, list)) else (str(ver) if ver else '')
        seen_mods.add(mod.__name__)
        items.append({
            'module': mod.__name__,
            'name': str(info.get('name') or mod.__name__),
            'version': ver_str,
            'enabled': mod.__name__ in enabled_set,
            'category': str(info.get('category') or ''),
            'isUserAddon': is_user,
            'installPath': install_path,
        })
    except Exception:
        continue
for mod_name in sorted(enabled_set - seen_mods):
    short = mod_name.split('.')[-1]
    items.append({
        'module': mod_name,
        'name': short,
        'version': '',
        'enabled': True,
        'category': 'Extension' if mod_name.startswith('bl_ext.') else '',
        'isUserAddon': mod_name.startswith('bl_ext.'),
        'installPath': None,
    })
print('__LIST_MARKER__' + json.dumps(items, ensure_ascii=True))
"#.replace("__LIST_MARKER__", LIST_MARKER);

    let output = run_blender_python_script(exe, "list", &script)?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut addons: Vec<InstalledAddon> = stdout
        .lines()
        .find_map(|line| line.strip_prefix(LIST_MARKER))
        .and_then(|json_line| serde_json::from_str::<Vec<InstalledAddon>>(json_line).ok())
        .ok_or_else(|| {
            tr!(
                "Blender did not return the installed add-on list.",
                "블렌더가 설치된 애드온 목록을 돌려주지 않았습니다."
            )
        })?;

    // Merge directly discovered disk extensions/add-ons so nothing is ever missed
    let disk_addons = scan_user_addons_from_disk(blender);
    let existing_mods: HashSet<String> = addons.iter().map(|a| a.module.to_lowercase()).collect();
    for disk_item in disk_addons {
        if !existing_mods.contains(&disk_item.module.to_lowercase()) {
            addons.push(disk_item);
        }
    }

    addons.sort_by(|a, b| {
        b.is_user_addon
            .cmp(&a.is_user_addon)
            .then_with(|| b.enabled.cmp(&a.enabled))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(addons)
}

/// Enable or disable an installed add-on in Blender preferences.
pub fn toggle_installed_addon(
    blender: &BlenderInstallation,
    module: &str,
    enable: bool,
) -> Result<String, String> {
    ensure_blender_closed()?;
    let exe = Path::new(&blender.executable_path);
    if !exe.exists() {
        return Err(tr!("Blender executable not found: {}", "블렌더 실행 파일을 찾을 수 없습니다: {}", exe.display()));
    }
    let escaped_mod = serde_json::to_string(module).map_err(|e| e.to_string())?;
    let op = if enable {
        "bpy.ops.preferences.addon_enable(module=mod)"
    } else {
        "bpy.ops.preferences.addon_disable(module=mod)"
    };
    let expr = r#"
import bpy, json
mod = __MOD__
res = {'ok': False, 'error': ''}
try:
    result = __OP__
    if 'FINISHED' not in result:
        raise RuntimeError('Blender did not finish changing the add-on state: ' + str(result))
    bpy.ops.wm.save_userpref()
    res['ok'] = True
except Exception as exc:
    res['error'] = str(exc)
print('__RESULT_MARKER__' + json.dumps(res, ensure_ascii=True))
"#
        .replace("__MOD__", &escaped_mod)
        .replace("__OP__", op)
        .replace("__RESULT_MARKER__", RESULT_MARKER);

    let output = run_blender_python_script(exe, "op", &expr)?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let parsed: Value = stdout
        .lines()
        .find_map(|line| line.strip_prefix(RESULT_MARKER))
        .and_then(|s| serde_json::from_str(s).ok())
        .ok_or_else(|| tr!("Could not read Blender's response.", "블렌더 응답을 해석하지 못했습니다."))?;

    if parsed.get("ok").and_then(|v| v.as_bool()) == Some(true) {
        Ok(if enable {
            tr!("Enabled add-on '{module}'.", "'{module}' 애드온을 활성화했습니다.")
        } else {
            tr!("Disabled add-on '{module}'.", "'{module}' 애드온을 비활성화했습니다.")
        })
    } else {
        Err(parsed
            .get("error")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| tr!("Failed to change state", "상태 변경 실패")))
    }
}

/// Apply a workspace add-on profile (enable listed user add-ons, disable other user add-ons).
pub fn apply_addon_profile(
    blender: &BlenderInstallation,
    profile_name: &str,
    enabled_modules: &[String],
) -> Result<String, String> {
    ensure_blender_closed()?;
    let exe = Path::new(&blender.executable_path);
    if !exe.exists() {
        return Err(tr!("Blender executable not found: {}", "블렌더 실행 파일을 찾을 수 없습니다: {}", exe.display()));
    }
    let mods_json = serde_json::to_string(enabled_modules).map_err(|e| e.to_string())?;
    let expr = r#"
import addon_utils, bpy, json, os
target_set = set(__MODS__)
enabled_set = set(bpy.context.preferences.addons.keys())
user_scripts = os.path.normcase(bpy.utils.user_resource('SCRIPTS') or '')
cfg_dir = bpy.utils.user_resource('CONFIG') or ''
ext_dir = os.path.normcase(os.path.join(os.path.dirname(cfg_dir), 'extensions')) if cfg_dir else ''
en_cnt = 0
dis_cnt = 0
failed = []
for mod in addon_utils.modules(refresh=True):
    raw_file = getattr(mod, '__file__', '') or ''
    mod_file = os.path.normcase(raw_file)
    is_user = bool((user_scripts and mod_file.startswith(user_scripts)) or (ext_dir and mod_file.startswith(ext_dir)) or mod.__name__.startswith('bl_ext.'))
    if not is_user:
        continue
    m = mod.__name__
    if m in target_set and m not in enabled_set:
        try:
            result = bpy.ops.preferences.addon_enable(module=m)
            if 'FINISHED' in result:
                en_cnt += 1
            else:
                failed.append(m)
        except Exception:
            failed.append(m)
    elif m not in target_set and m in enabled_set:
        try:
            result = bpy.ops.preferences.addon_disable(module=m)
            if 'FINISHED' in result:
                dis_cnt += 1
            else:
                failed.append(m)
        except Exception:
            failed.append(m)
bpy.ops.wm.save_userpref()
print('__RESULT_MARKER__' + json.dumps({'ok': len(failed) == 0, 'enabled': en_cnt, 'disabled': dis_cnt, 'failed': failed}, ensure_ascii=True))
"#
        .replace("__MODS__", &mods_json)
        .replace("__RESULT_MARKER__", RESULT_MARKER);

    let output = run_blender_python_script(exe, "op", &expr)?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let parsed: Value = stdout
        .lines()
        .find_map(|line| line.strip_prefix(RESULT_MARKER))
        .and_then(|s| serde_json::from_str(s).ok())
        .ok_or_else(|| tr!("Could not read the profile result.", "프로필 적용 결과를 해석하지 못했습니다."))?;

    let en = parsed.get("enabled").and_then(|v| v.as_u64()).unwrap_or(0);
    let dis = parsed.get("disabled").and_then(|v| v.as_u64()).unwrap_or(0);
    let failed = parsed
        .get("failed")
        .and_then(|v| v.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.as_str().map(str::to_string))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if parsed.get("ok").and_then(|v| v.as_bool()) != Some(true) || !failed.is_empty() {
        return Err(tr!(
            "Profile '{profile_name}' was only partly applied ({en} enabled, {dis} disabled, {} failed)",
            "프로필 '{profile_name}'이 일부만 적용되었습니다 (활성화 {en}개, 비활성화 {dis}개, 실패 {}개)",
            failed.len()
        ));
    }
    Ok(tr!(
        "Applied profile '{profile_name}' ({en} enabled, {dis} disabled)", "프로필 '{profile_name}' 적용 완료 (활성화 {en}개, 비활성화 {dis}개)"
    ))
}

/// Remove an installed add-on (supports both Blender 4.2+/5.x Extensions and legacy add-ons).
pub fn remove_installed_addon(
    blender: &BlenderInstallation,
    module: &str,
) -> Result<String, String> {
    ensure_blender_closed()?;
    let exe = Path::new(&blender.executable_path);
    if !exe.exists() {
        return Err(tr!("Blender executable not found: {}", "블렌더 실행 파일을 찾을 수 없습니다: {}", exe.display()));
    }
    let escaped_mod = serde_json::to_string(module).map_err(|e| e.to_string())?;
    let expr = r#"
import bpy, json
mod = __MOD__
res = {'ok': False, 'error': ''}
try:
    try:
        bpy.ops.preferences.addon_disable(module=mod)
    except Exception:
        pass
    removed = False
    if mod.startswith('bl_ext.') and hasattr(bpy.ops, 'extensions') and hasattr(bpy.ops.extensions, 'package_uninstall'):
        parts = mod.split('.')
        if len(parts) >= 3:
            repo_mod = parts[1]
            pkg_id = parts[2]
            repo_idx = 0
            for idx, repo in enumerate(bpy.context.preferences.extensions.repos):
                if repo.module == repo_mod:
                    repo_idx = idx
                    break
            try:
                result = bpy.ops.extensions.package_uninstall(repo_index=repo_idx, pkg_id=pkg_id)
                removed = 'FINISHED' in result
            except Exception:
                removed = False
    if not removed:
        result = bpy.ops.preferences.addon_remove(module=mod)
        if 'FINISHED' not in result:
            raise RuntimeError('Blender did not finish removing the add-on: ' + str(result))
    bpy.ops.wm.save_userpref()
    res['ok'] = True
except Exception as exc:
    res['error'] = str(exc)
print('__RESULT_MARKER__' + json.dumps(res, ensure_ascii=True))
"#
        .replace("__MOD__", &escaped_mod)
        .replace("__RESULT_MARKER__", RESULT_MARKER);

    let output = run_blender_python_script(exe, "op", &expr)?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let parsed: Value = stdout
        .lines()
        .find_map(|line| line.strip_prefix(RESULT_MARKER))
        .and_then(|s| serde_json::from_str(s).ok())
        .ok_or_else(|| tr!("Could not read Blender's response.", "블렌더 응답을 해석하지 못했습니다."))?;

    if parsed.get("ok").and_then(|v| v.as_bool()) == Some(true) {
        Ok(tr!("Removed add-on '{module}'.", "'{module}' 애드온을 삭제했습니다."))
    } else {
        Err(parsed
            .get("error")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| tr!("Failed to remove", "삭제 실패")))
    }
}

/// Open an add-on's installation directory or file in the OS file manager.
pub fn open_path_in_explorer(raw_path: &str) -> Result<String, String> {
    let path = Path::new(raw_path);
    if !path.exists() {
        return Err(tr!("Path not found: {raw_path}", "경로를 찾을 수 없습니다: {raw_path}"));
    }

    #[cfg(target_os = "windows")]
    {
        if path.is_file() {
            Command::new("explorer")
                .args([format!("/select,{}", path.display())])
                .spawn()
                .map_err(|e| tr!("Failed to open Explorer: {e}", "탐색기 열기 실패: {e}"))?;
        } else {
            Command::new("explorer")
                .arg(path)
                .spawn()
                .map_err(|e| tr!("Failed to open Explorer: {e}", "탐색기 열기 실패: {e}"))?;
        }
    }
    #[cfg(target_os = "macos")]
    {
        if path.is_file() {
            Command::new("open")
                .args(["-R", &path.to_string_lossy()])
                .spawn()
                .map_err(|e| tr!("Failed to open Finder: {e}", "Finder 열기 실패: {e}"))?;
        } else {
            Command::new("open")
                .arg(path)
                .spawn()
                .map_err(|e| tr!("Failed to open Finder: {e}", "Finder 열기 실패: {e}"))?;
        }
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let dir = if path.is_file() {
            path.parent().unwrap_or(path)
        } else {
            path
        };
        Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| tr!("Failed to open the file manager: {e}", "파일 관리자 열기 실패: {e}"))?;
    }

    Ok(tr!("Opened folder: {}", "폴더를 열었습니다: {}", path.display()))
}

fn query_blender_user_dirs(
    blender: &BlenderInstallation,
) -> Result<(PathBuf, PathBuf, PathBuf), String> {
    let exe = Path::new(&blender.executable_path);
    if !exe.exists() {
        return Err(tr!("Blender executable not found: {}", "블렌더 실행 파일을 찾을 수 없습니다: {}", exe.display()));
    }
    let expr = r#"
import bpy, json, os
cfg = bpy.utils.user_resource('CONFIG', create=True) or ''
scripts = bpy.utils.user_resource('SCRIPTS', path='addons', create=True) or ''
exts = ''
if hasattr(bpy.utils, 'extension_path_user'):
    try:
        exts = bpy.utils.extension_path_user('user_default', create=True) or ''
    except Exception:
        exts = ''
if not exts and cfg:
    exts = os.path.join(os.path.dirname(cfg), 'extensions', 'user_default')
print('__DIRS_MARKER__' + json.dumps({'config': cfg, 'addons': scripts, 'extensions': exts}, ensure_ascii=True))
"#.replace("__DIRS_MARKER__", DIRS_MARKER);

    let output = run_blender_python_script(exe, "dirs", &expr)?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let parsed: Value = stdout
        .lines()
        .find_map(|line| line.strip_prefix(DIRS_MARKER))
        .and_then(|s| serde_json::from_str(s).ok())
        .ok_or_else(|| tr!("Could not find the user folder for Blender {}.", "Blender {} 사용자 경로를 찾지 못했습니다.", blender.version))?;

    let config_dir = parsed
        .get("config")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let addons_dir = parsed
        .get("addons")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let ext_dir = parsed
        .get("extensions")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    Ok((
        PathBuf::from(config_dir),
        PathBuf::from(addons_dir),
        PathBuf::from(ext_dir),
    ))
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| tr!("Failed to create folder ({}): {e}", "폴더 생성 실패 ({}): {e}", dst.display()))?;
    let entries = fs::read_dir(src).map_err(|e| tr!("Failed to read folder ({}): {e}", "폴더 읽기 실패 ({}): {e}", src.display()))?;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str == "__pycache__" || name_str.starts_with('.') {
            continue;
        }
        let src_path = entry.path();
        let dst_path = dst.join(&name);
        if src_path.is_dir() {
            copy_dir_recursive(&src_path, &dst_path)?;
        } else if src_path.is_file() {
            fs::copy(&src_path, &dst_path)
                .map_err(|e| tr!("Failed to copy file ({}): {e}", "파일 복사 실패 ({}): {e}", src_path.display()))?;
        }
    }
    Ok(())
}

/// Migrate user-installed add-ons & extensions from one Blender version to another.
pub fn migrate_addons_between_blenders(
    source: &BlenderInstallation,
    target: &BlenderInstallation,
) -> Result<MigrationResult, String> {
    ensure_blender_closed()?;
    if source.executable_path == target.executable_path {
        return Err(tr!("Source and target Blender versions are the same.", "원본과 대상 블렌더 버전이 같습니다."));
    }

    let enabled_modules: Option<HashSet<String>> = list_installed_addons(source).ok().map(|addons| {
        addons
            .into_iter()
            .filter(|addon| addon.enabled)
            .map(|addon| addon.module)
            .collect()
    });
    let (_, src_addons, src_exts) = query_blender_user_dirs(source)?;
    let (_, dst_addons, dst_exts) = query_blender_user_dirs(target)?;

    let mut copied_count: usize = 0;
    let mut skipped_count: usize = 0;
    let mut failed: Vec<String> = Vec::new();
    let mut modules_to_enable: Vec<String> = Vec::new();

    if src_addons.is_dir() && !dst_addons.as_os_str().is_empty() {
        let _ = fs::create_dir_all(&dst_addons);
        if let Ok(entries) = fs::read_dir(&src_addons) {
            for entry in entries.flatten() {
                let name = entry.file_name();
                let name_str = name.to_string_lossy().to_string();
                if name_str.starts_with('.') || name_str == "__pycache__" || name_str == "modules" {
                    continue;
                }
                let src_path = entry.path();
                let dst_path = dst_addons.join(&name);
                if dst_path.exists() {
                    skipped_count += 1;
                    continue;
                }
                let res = if src_path.is_dir() {
                    copy_dir_recursive(&src_path, &dst_path)
                } else if src_path.is_file() && name_str.to_lowercase().ends_with(".py") {
                    fs::copy(&src_path, &dst_path)
                        .map(|_| ())
                        .map_err(|e| format!("{name_str}: {e}"))
                } else {
                    continue;
                };
                match res {
                    Ok(_) => {
                        copied_count += 1;
                        let mod_name = name_str.strip_suffix(".py").unwrap_or(&name_str).to_string();
                        if enabled_modules.as_ref().is_some_and(|enabled| enabled.contains(&mod_name)) {
                            modules_to_enable.push(mod_name);
                        }
                    }
                    Err(e) => failed.push(e),
                }
            }
        }
    }

    if src_exts.is_dir() && !dst_exts.as_os_str().is_empty() {
        let _ = fs::create_dir_all(&dst_exts);
        if let Ok(entries) = fs::read_dir(&src_exts) {
            for entry in entries.flatten() {
                let name = entry.file_name();
                let name_str = name.to_string_lossy().to_string();
                if name_str.starts_with('.') || name_str == "__pycache__" {
                    continue;
                }
                let src_path = entry.path();
                if !src_path.is_dir() {
                    continue;
                }
                let dst_path = dst_exts.join(&name);
                if dst_path.exists() {
                    skipped_count += 1;
                    continue;
                }
                match copy_dir_recursive(&src_path, &dst_path) {
                    Ok(_) => {
                        copied_count += 1;
                        let module = format!("bl_ext.user_default.{name_str}");
                        if enabled_modules.as_ref().is_some_and(|enabled| enabled.contains(&module)) {
                            modules_to_enable.push(module);
                        }
                    }
                    Err(e) => failed.push(e),
                }
            }
        }
    }

    if let (Some(src_root), Some(dst_root)) = (src_exts.parent(), dst_exts.parent()) {
        if let Ok(repos) = fs::read_dir(src_root) {
            for repo in repos.flatten() {
                let repo_name = repo.file_name().to_string_lossy().to_string();
                if repo_name == "user_default" || repo_name.starts_with('.') || !repo.path().is_dir() {
                    continue;
                }
                let dst_repo = dst_root.join(&repo_name);
                let _ = fs::create_dir_all(&dst_repo);
                if let Ok(pkgs) = fs::read_dir(repo.path()) {
                    for pkg in pkgs.flatten() {
                        let pkg_name = pkg.file_name().to_string_lossy().to_string();
                        if pkg_name.starts_with('.') || !pkg.path().is_dir() {
                            continue;
                        }
                        let dst_pkg = dst_repo.join(&pkg_name);
                        if dst_pkg.exists() {
                            skipped_count += 1;
                            continue;
                        }
                        match copy_dir_recursive(&pkg.path(), &dst_pkg) {
                            Ok(_) => {
                                copied_count += 1;
                                let module = format!("bl_ext.{repo_name}.{pkg_name}");
                                if enabled_modules.as_ref().is_some_and(|enabled| enabled.contains(&module)) {
                                    modules_to_enable.push(module);
                                }
                            }
                            Err(e) => failed.push(e),
                        }
                    }
                }
            }
        }
    }

    if !modules_to_enable.is_empty() {
        if let Ok(mods_json) = serde_json::to_string(&modules_to_enable) {
            let expr = r#"
import addon_utils, bpy, json
addon_utils.modules(refresh=True)
mods = __MODS__
for m in mods:
    try:
        bpy.ops.preferences.addon_enable(module=m)
    except Exception:
        pass
try:
    bpy.ops.wm.save_userpref()
except Exception:
    pass
"#.replace("__MODS__", &mods_json);

            let _ = run_blender_python_script(Path::new(&target.executable_path), "migrate", &expr);
        }
    }

    let message = tr!(
        "Migrated add-ons from Blender {} to {}: {} copied, {} already present (skipped){}", "Blender {} → {} 애드온 마이그레이션 완료: {}개 복사, {}개 이미 존재(건너뜀){}",
        source.version,
        target.version,
        copied_count,
        skipped_count,
        if failed.is_empty() {
            String::new()
        } else {
            tr!(", {} failed", ", {}개 실패", failed.len())
        }
    );
    let message = if enabled_modules.is_none() {
        format!(
            "{message} {}",
            tr!(
                "The source add-on list could not be read, so copied add-ons were left disabled.",
                "원본 애드온 목록을 읽지 못해 복사한 애드온은 꺼 둔 상태로 두었습니다."
            )
        )
    } else {
        message
    };

    Ok(MigrationResult {
        copied_count,
        skipped_count,
        failed,
        message,
    })
}

fn add_dir_to_zip(
    writer: &mut ZipWriter<File>,
    base_dir: &Path,
    prefix: &str,
    options: SimpleFileOptions,
    count: &mut usize,
) -> Result<(), String> {
    if !base_dir.is_dir() {
        return Ok(());
    }
    let mut stack = vec![base_dir.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let p = entry.path();
            let fname = entry.file_name();
            let fstr = fname.to_string_lossy();
            if fstr == "__pycache__" || fstr.starts_with('.') {
                continue;
            }
            if p.is_dir() {
                stack.push(p);
            } else if p.is_file() {
                let rel = p
                    .strip_prefix(base_dir)
                    .map_err(|e| e.to_string())?
                    .to_string_lossy()
                    .replace('\\', "/");
                let arc_name = format!("{prefix}/{rel}");
                writer
                    .start_file(&arc_name, options)
                    .map_err(|e| tr!("Failed to create ZIP entry: {e}", "ZIP 엔트리 생성 실패: {e}"))?;
                let mut f = File::open(&p).map_err(|e| tr!("Failed to read file: {e}", "파일 읽기 실패: {e}"))?;
                io::copy(&mut f, writer).map_err(|e| tr!("Failed to write ZIP: {e}", "ZIP 쓰기 실패: {e}"))?;
                *count += 1;
            }
        }
    }
    Ok(())
}

/// Create a dated backup ZIP containing userpref.blend, user scripts/addons, and extensions/user_default.
pub fn backup_blender_profile(
    blender: &BlenderInstallation,
    dest_dir: &Path,
) -> Result<BackupResult, String> {
    ensure_blender_closed()?;
    let (config_dir, addons_dir, ext_dir) = query_blender_user_dirs(blender)?;
    fs::create_dir_all(dest_dir).map_err(|e| tr!("Failed to create backup folder: {e}", "백업 폴더 생성 실패: {e}"))?;

    let stamp = Local::now().format("%Y%m%d-%H%M%S");
    let safe_ver = blender.version.replace(|c: char| !c.is_ascii_alphanumeric() && c != '.', "_");
    let zip_path = dest_dir.join(format!("blender-{safe_ver}-backup-{stamp}.zip"));

    let file = File::create(&zip_path).map_err(|e| tr!("Failed to create backup ZIP: {e}", "백업 ZIP 생성 실패: {e}"))?;
    let mut writer = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let mut file_count: usize = 0;

    // 1. userpref.blend (and startup.blend if present)
    for cfg_name in ["userpref.blend", "startup.blend"] {
        let cfg_file = config_dir.join(cfg_name);
        if cfg_file.is_file() {
            writer
                .start_file(format!("config/{cfg_name}"), options)
                .map_err(|e| tr!("Failed to back up settings: {e}", "설정 백업 실패: {e}"))?;
            let mut f = File::open(&cfg_file).map_err(|e| e.to_string())?;
            io::copy(&mut f, &mut writer).map_err(|e| e.to_string())?;
            file_count += 1;
        }
    }

    // 2. scripts/addons
    add_dir_to_zip(&mut writer, &addons_dir, "scripts/addons", options, &mut file_count)?;

    // 3. every user extension repository, not only user_default
    let ext_root = ext_dir.parent().map(Path::to_path_buf).unwrap_or(ext_dir.clone());
    add_dir_to_zip(&mut writer, &ext_root, "extensions", options, &mut file_count)?;

    writer.finish().map_err(|e| tr!("Failed to finalize ZIP: {e}", "ZIP 마무리 실패: {e}"))?;

    let total_bytes = fs::metadata(&zip_path).map(|m| m.len()).unwrap_or(0);
    let mb = (total_bytes as f64) / (1024.0 * 1024.0);
    let zip_str = normalize_display_path(&zip_path);
    Ok(BackupResult {
        zip_path: zip_str.clone(),
        file_count,
        total_bytes,
        message: tr!(
            "Backed up Blender {} ({file_count} files, {mb:.1} MB): {zip_str}", "Blender {} 백업 완료 ({file_count}개 파일, {mb:.1} MB): {zip_str}",
            blender.version
        ),
    })
}

fn safe_relative_subpath(rel: &str) -> Option<PathBuf> {
    let mut out = PathBuf::new();
    for comp in Path::new(rel).components() {
        match comp {
            Component::Normal(p) => out.push(p),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if out.as_os_str().is_empty() {
        None
    } else {
        Some(out)
    }
}

/// Restore userpref.blend, scripts/addons, and extensions/user_default from a backup ZIP.
pub fn restore_blender_profile(
    blender: &BlenderInstallation,
    backup_zip: &Path,
) -> Result<String, String> {
    ensure_blender_closed()?;
    if !backup_zip.is_file() {
        return Err(tr!("Backup ZIP not found: {}", "백업 ZIP 파일을 찾을 수 없습니다: {}", backup_zip.display()));
    }
    let (config_dir, addons_dir, ext_dir) = query_blender_user_dirs(blender)?;
    let ext_root = ext_dir.parent().map(Path::to_path_buf).unwrap_or_else(|| ext_dir.clone());
    let file = File::open(backup_zip).map_err(|e| tr!("Failed to open backup ZIP: {e}", "백업 ZIP 열기 실패: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| tr!("Not a valid ZIP file: {e}", "유효한 ZIP 파일이 아닙니다: {e}"))?;

    const MAX_RESTORE_FILES: usize = 20_000;
    const MAX_RESTORE_BYTES: u64 = 500 * 1024 * 1024;
    if archive.len() > MAX_RESTORE_FILES {
        return Err(tr!("The backup ZIP has too many files (max {MAX_RESTORE_FILES}).", "백업 ZIP 파일 수가 너무 많습니다(최대 {MAX_RESTORE_FILES}개)."));
    }
    let mut preview_bytes: u64 = 0;
    let mut preview_files: usize = 0;
    let mut backup_repos: HashSet<String> = HashSet::new();
    for i in 0..archive.len() {
        let entry = archive.by_index(i).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        preview_bytes = preview_bytes.saturating_add(entry.size());
        if preview_bytes > MAX_RESTORE_BYTES {
            return Err(tr!("Stopped: the backup is larger than the 500 MB safety limit when extracted.", "백업 압축 해제 용량이 안전 상한(500 MB)을 초과하여 중단되었습니다."));
        }
        let name = entry.name().replace('\\', "/");
        if name.starts_with("config/") || name.starts_with("scripts/addons/") || name.starts_with("extensions/") {
            preview_files += 1;
        }
        if let Some(rest) = name.strip_prefix("extensions/") {
            if let Some(repo) = rest.split('/').next().filter(|repo| !repo.is_empty()) {
                backup_repos.insert(repo.to_string());
            }
        }
    }
    if preview_files == 0 {
        return Err(tr!("No restorable Blender backup data (config / scripts / extensions) was found in the selected ZIP.", "선택한 ZIP에서 복원 가능한 블렌더 백업 데이터(config / scripts / extensions)를 찾지 못했습니다."));
    }
    let safety_dir = backup_zip
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| config_dir.clone());
    let safety = backup_blender_profile(blender, &safety_dir)?;
    if addons_dir.is_dir() {
        for entry in fs::read_dir(&addons_dir).into_iter().flatten().flatten() {
            let path = entry.path();
            let removed = if path.is_dir() { fs::remove_dir_all(&path) } else { fs::remove_file(&path) };
            removed.map_err(|e| tr!("Failed to clear the current add-ons before restore: {e}", "복원 전에 현재 애드온을 비우지 못했습니다: {e}"))?;
        }
    }
    let repos_to_clear: Vec<String> = if backup_repos.iter().any(|repo| repo != "user_default") {
        fs::read_dir(&ext_root)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|entry| entry.path().is_dir())
            .map(|entry| entry.file_name().to_string_lossy().to_string())
            .collect()
    } else {
        backup_repos.iter().cloned().collect()
    };
    for repo in repos_to_clear {
        let path = ext_root.join(repo);
        if path.is_dir() {
            fs::remove_dir_all(&path).map_err(|e| tr!("Failed to clear the current extensions before restore: {e}", "복원 전에 현재 확장을 비우지 못했습니다: {e}"))?;
        }
    }
    let mut restored: usize = 0;
    let mut total_written: u64 = 0;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        total_written = total_written.saturating_add(entry.size());
        if total_written > MAX_RESTORE_BYTES {
            return Err(tr!("Stopped: the backup is larger than the 500 MB safety limit when extracted.", "백업 압축 해제 용량이 안전 상한(500 MB)을 초과하여 중단되었습니다."));
        }
        let name = entry.name().replace('\\', "/");
        let (base_dir, sub_str) = if let Some(s) = name.strip_prefix("config/") {
            (&config_dir, s)
        } else if let Some(s) = name.strip_prefix("scripts/addons/") {
            (&addons_dir, s)
        } else if let Some(s) = name.strip_prefix("extensions/") {
            (&ext_root, s)
        } else {
            continue;
        };

        let Some(safe_rel) = safe_relative_subpath(sub_str) else {
            continue;
        };
        let target = base_dir.join(safe_rel);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| tr!("Failed to create folder: {e}", "폴더 생성 실패: {e}"))?;
        }
        let mut out_file = File::create(&target).map_err(|e| tr!("Failed to write restored file: {e}", "복원 파일 쓰기 실패: {e}"))?;
        io::copy(&mut entry, &mut out_file).map_err(|e| tr!("Failed to copy restored file: {e}", "복원 복사 실패: {e}"))?;
        restored += 1;
    }

    if restored == 0 {
        return Err(tr!("No restorable Blender backup data (config / scripts / extensions) was found in the selected ZIP.", "선택한 ZIP에서 복원 가능한 블렌더 백업 데이터(config / scripts / extensions)를 찾지 못했습니다."));
    }
    Ok(tr!(
        "Restored Blender {} backup ({restored} files). The previous setup was saved to {}",
        "Blender {} 백업 복원 완료 ({restored}개 파일 복원됨). 이전 설정은 {}에 저장했습니다.",
        blender.version,
        safety.zip_path
    ))
}

fn zip_has_addon_at_root(archive: &mut ZipArchive<File>) -> bool {
    for i in 0..archive.len() {
        let Ok(entry) = archive.by_index(i) else { continue };
        let name = entry.name().replace('\\', "/");
        if name.starts_with("__MACOSX/") {
            continue;
        }
        if name == "blender_manifest.toml" || name == "__init__.py" || name.ends_with(".py") && !name.contains('/') {
            return true;
        }
    }
    false
}

/// GitHub source archives wrap the add-on in one top folder. Strip that folder so Blender can install the ZIP.
fn flatten_github_source_zip(zip_path: &Path) -> Result<PathBuf, String> {
    let file = File::open(zip_path).map_err(|e| tr!("Failed to open ZIP file: {e}", "ZIP 파일 열기 실패: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| tr!("Not a valid ZIP archive: {e}", "유효한 ZIP 압축 파일이 아닙니다: {e}"))?;
    if zip_has_addon_at_root(&mut archive) {
        return Ok(zip_path.to_path_buf());
    }
    let mut root: Option<String> = None;
    let mut names = Vec::new();
    for i in 0..archive.len() {
        let entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().replace('\\', "/");
        if name.starts_with("__MACOSX/") || name.is_empty() {
            continue;
        }
        let first = name.split('/').next().unwrap_or("").to_string();
        if first.is_empty() {
            return Ok(zip_path.to_path_buf());
        }
        match &root {
            None => root = Some(first),
            Some(existing) if existing != &first => return Ok(zip_path.to_path_buf()),
            _ => {}
        }
        names.push(name);
    }
    let Some(prefix) = root else { return Ok(zip_path.to_path_buf()) };
    let nested_addon = names.iter().any(|name| {
        let rest = name.strip_prefix(&format!("{prefix}/")).unwrap_or(name);
        rest == "blender_manifest.toml" || rest == "__init__.py" || rest.ends_with("/__init__.py") || rest.ends_with("/blender_manifest.toml")
    });
    if !nested_addon {
        return Ok(zip_path.to_path_buf());
    }
    let tmp = zip_path.with_extension("flat.zip");
    {
        let out = File::create(&tmp).map_err(|e| e.to_string())?;
        let mut writer = ZipWriter::new(out);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
            let name = entry.name().replace('\\', "/");
            let Some(rest) = name.strip_prefix(&format!("{prefix}/")) else { continue };
            if rest.is_empty() {
                continue;
            }
            if entry.is_dir() {
                writer.add_directory(rest, options).map_err(|e| e.to_string())?;
            } else {
                writer.start_file(rest, options).map_err(|e| e.to_string())?;
                io::copy(&mut entry, &mut writer).map_err(|e| e.to_string())?;
            }
        }
        writer.finish().map_err(|e| e.to_string())?;
    }
    Ok(tmp)
}

pub fn validate_addon_zip(zip_path: &Path) -> Result<bool, String> {
    if !zip_path.exists() || !zip_path.is_file() {
        return Err(tr!("ZIP file not found: {}", "ZIP 파일을 찾을 수 없습니다: {}", zip_path.display()));
    }
    let file = File::open(zip_path).map_err(|e| tr!("Failed to open ZIP file: {e}", "ZIP 파일 열기 실패: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| tr!("Not a valid ZIP archive: {e}", "유효한 ZIP 압축 파일이 아닙니다: {e}"))?;

    if archive.is_empty() {
        return Err(tr!("The ZIP file is empty.", "ZIP 파일이 비어 있습니다."));
    }

    let mut has_manifest = false;
    let mut has_python = false;
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index(i) {
            let name = entry.name();
            if name.starts_with("__MACOSX/") {
                continue;
            }
            if name.ends_with("blender_manifest.toml") {
                has_manifest = true;
            }
            if name.to_lowercase().ends_with(".py") {
                has_python = true;
            }
        }
    }

    if !has_manifest && !has_python {
        return Err(tr!(
            "This ZIP has no Python script (.py) or blender_manifest.toml, so it can't be installed as a Blender add-on.",
            "ZIP 내부에 Python 스크립트(.py) 또는 blender_manifest.toml이 없어 블렌더 애드온으로 설치할 수 없습니다."
        ));
    }
    Ok(has_manifest)
}

pub fn install_addon_zip(
    blender: &BlenderInstallation,
    zip_path: &Path,
    enable: bool,
) -> InstallResult {
    if let Err(message) = ensure_blender_closed() {
        let mut result = blender_closed_install_error(blender, zip_path);
        result.message = message;
        return result;
    }
    let exe = Path::new(&blender.executable_path);
    if !exe.exists() {
        return InstallResult {
            success: false,
            message: tr!("Blender executable not found: {}", "블렌더 실행 파일을 찾을 수 없습니다: {}", exe.display()),
            blender_version: blender.version.clone(),
            zip_path: zip_path.to_string_lossy().to_string(),
            installed_modules: Vec::new(),
            stdout: String::new(),
            stderr: String::new(),
            returncode: -1,
        };
    }

    let install_zip = match flatten_github_source_zip(zip_path) {
        Ok(path) => path,
        Err(err) => {
            return InstallResult {
                success: false,
                message: err,
                blender_version: blender.version.clone(),
                zip_path: zip_path.to_string_lossy().to_string(),
                installed_modules: Vec::new(),
                stdout: String::new(),
                stderr: String::new(),
                returncode: -3,
            };
        }
    };

    let has_manifest = match validate_addon_zip(&install_zip) {
        Ok(m) => m,
        Err(err) => {
            return InstallResult {
                success: false,
                message: err,
                blender_version: blender.version.clone(),
                zip_path: zip_path.to_string_lossy().to_string(),
                installed_modules: Vec::new(),
                stdout: String::new(),
                stderr: String::new(),
                returncode: -2,
            };
        }
    };

    let abs_zip_str = normalize_display_path(&install_zip);
    let escaped_zip = serde_json::to_string(&abs_zip_str)
        .unwrap_or_else(|_| "\"\"".to_string());
    let enable_flag = if enable { "True" } else { "False" };
    let is_ext_flag = if has_manifest { "True" } else { "False" };

    let expr = r#"
import addon_utils, bpy, json, traceback
zip_path = __ZIP__
enable_addon = __ENABLE__
is_extension = __IS_EXT__
result = {'ok': False, 'modules': [], 'error': ''}
try:
    before = {m.__name__ for m in addon_utils.modules(refresh=True)}
    used_ext_api = False
    if is_extension and hasattr(bpy.ops, 'extensions') and hasattr(bpy.ops.extensions, 'package_install_files'):
        try:
            ext_result = bpy.ops.extensions.package_install_files(repo='user_default', filepath=zip_path, enable_on_install=enable_addon)
            used_ext_api = 'FINISHED' in ext_result
        except Exception:
            used_ext_api = False
    if not used_ext_api:
        install_result = bpy.ops.preferences.addon_install(overwrite=True, filepath=zip_path)
        if 'FINISHED' not in install_result:
            raise RuntimeError('Blender did not finish installing the add-on: ' + str(install_result))
    after = {m.__name__ for m in addon_utils.modules(refresh=True)}
    new_mods = sorted(after - before)
    if enable_addon and not used_ext_api:
        for mod in new_mods:
            enable_result = bpy.ops.preferences.addon_enable(module=mod)
            if 'FINISHED' not in enable_result:
                raise RuntimeError('Blender did not finish enabling ' + mod + ': ' + str(enable_result))
    bpy.ops.wm.save_userpref()
    result['ok'] = True
    result['modules'] = new_mods
except Exception as exc:
    result['error'] = str(exc) + chr(10) + traceback.format_exc()
print('__RESULT_MARKER__' + json.dumps(result, ensure_ascii=True))
"#
        .replace("__ZIP__", &escaped_zip)
        .replace("__ENABLE__", enable_flag)
        .replace("__IS_EXT__", is_ext_flag)
        .replace("__RESULT_MARKER__", RESULT_MARKER);

    let output = match run_blender_python_script(exe, "install", &expr) {
        Ok(o) => o,
        Err(err) => {
            return InstallResult {
                success: false,
                message: tr!("OS error while running Blender: {err}", "블렌더 실행 중 OS 오류가 발생했습니다: {err}"),
                blender_version: blender.version.clone(),
                zip_path: zip_path.to_string_lossy().to_string(),
                installed_modules: Vec::new(),
                stdout: String::new(),
                stderr: err.to_string(),
                returncode: -4,
            };
        }
    };

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    let returncode = output.status.code().unwrap_or(-1);

    let parsed: Option<Value> = stdout
        .lines()
        .find_map(|line| line.strip_prefix(RESULT_MARKER))
        .and_then(|json_str| serde_json::from_str(json_str).ok());

    if let Some(ref val) = parsed {
        if val.get("ok").and_then(|v| v.as_bool()) == Some(true) {
            let modules: Vec<String> = val
                .get("modules")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|m| m.as_str().map(|s| s.to_string()))
                        .collect()
                })
                .unwrap_or_default();
            let mod_label = if modules.is_empty() {
                tr!("replaced existing module", "기존 모듈 덮어쓰기 완료")
            } else {
                modules.join(", ")
            };
            return InstallResult {
                success: true,
                message: tr!(
                    "Installed add-on in Blender {} ({mod_label})", "Blender {}에 애드온 설치 완료 ({mod_label})",
                    blender.version
                ),
                blender_version: blender.version.clone(),
                zip_path: zip_path.to_string_lossy().to_string(),
                installed_modules: modules,
                stdout,
                stderr,
                returncode,
            };
        }
    }

    let err_detail = parsed
        .and_then(|v| v.get("error")?.as_str().map(|s| s.to_string()))
        .filter(|s| !s.is_empty())
        .or_else(|| {
            let s = stderr.trim();
            if s.is_empty() {
                None
            } else {
                Some(s.to_string())
            }
        })
        .unwrap_or_else(|| tr!("Unknown installation error", "알 수 없는 설치 오류"));

    let first_line = err_detail.lines().next().unwrap_or(&err_detail);
    InstallResult {
        success: false,
        message: tr!("Installation failed in Blender {}: {first_line}", "Blender {} 설치 실패: {first_line}", blender.version),
        blender_version: blender.version.clone(),
        zip_path: zip_path.to_string_lossy().to_string(),
        installed_modules: Vec::new(),
        stdout,
        stderr: err_detail,
        returncode,
    }
}

/// Launch the selected local Blender GUI application detached.
pub fn launch_blender(blender: &BlenderInstallation) -> Result<String, String> {
    let exe = Path::new(&blender.executable_path);
    if !exe.exists() {
        return Err(tr!("Blender executable not found: {}", "블렌더 실행 파일을 찾을 수 없습니다: {}", exe.display()));
    }
    Command::new(exe)
        .spawn()
        .map_err(|e| tr!("Failed to launch Blender: {e}", "블렌더 실행 실패: {e}"))?;
    Ok(tr!("Launched Blender {}.", "Blender {}을(를) 실행했습니다.", blender.version))
}

pub fn ensure_blender_closed() -> Result<(), String> {
    match blender_is_running() {
        Ok(true) => Err(tr!(
            "Blender is running. Close Blender, then try again.",
            "블렌더가 실행 중입니다. 블렌더를 종료한 뒤 다시 시도해 주세요."
        )),
        Ok(false) => Ok(()),
        Err(err) => Err(err),
    }
}

fn blender_closed_install_error(blender: &BlenderInstallation, zip_path: &Path) -> InstallResult {
    InstallResult {
        success: false,
        message: tr!(
            "Blender is running. Close Blender, then try again.",
            "블렌더가 실행 중입니다. 블렌더를 종료한 뒤 다시 시도해 주세요."
        ),
        blender_version: blender.version.clone(),
        zip_path: zip_path.to_string_lossy().to_string(),
        installed_modules: Vec::new(),
        stdout: String::new(),
        stderr: String::new(),
        returncode: -5,
    }
}

fn windows_process_pids(image: &str) -> Result<Vec<u32>, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let out = Command::new("tasklist")
            .args(["/FI", &format!("IMAGENAME eq {image}"), "/FO", "CSV", "/NH"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| {
                tr!(
                    "Could not check whether Blender is running: {e}",
                    "블렌더 실행 여부를 확인하지 못했습니다: {e}"
                )
            })?;
        if !out.status.success() {
            return Err(tr!(
                "Could not check whether Blender is running.",
                "블렌더 실행 여부를 확인하지 못했습니다."
            ));
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        let mut pids = Vec::new();
        for line in stdout.lines() {
            let cols: Vec<&str> = line.split(',').collect();
            if cols.len() < 2 {
                continue;
            }
            let name = cols[0].trim_matches('"');
            if !name.eq_ignore_ascii_case(image) {
                continue;
            }
            if let Ok(pid) = cols[1].trim_matches('"').parse::<u32>() {
                pids.push(pid);
            }
        }
        Ok(pids)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = image;
        Ok(Vec::new())
    }
}

fn blender_is_running() -> Result<bool, String> {
    let helpers = helper_pids();
    #[cfg(target_os = "windows")]
    {
        let mut pids = windows_process_pids("blender.exe")?;
        pids.extend(windows_process_pids("blender-launcher.exe")?);
        Ok(pids.into_iter().any(|pid| !helpers.contains(&pid)))
    }
    #[cfg(not(target_os = "windows"))]
    {
        let out = Command::new("pgrep")
            .args(["-i", "blender"])
            .output()
            .map_err(|e| {
                tr!(
                    "Could not check whether Blender is running: {e}",
                    "블렌더 실행 여부를 확인하지 못했습니다: {e}"
                )
            })?;
        let running = String::from_utf8_lossy(&out.stdout).lines().any(|line| {
            line.trim()
                .parse::<u32>()
                .map(|pid| !helpers.contains(&pid))
                .unwrap_or(false)
        });
        Ok(running)
    }
}

pub fn is_blender_running() -> Result<bool, String> {
    blender_is_running()
}
