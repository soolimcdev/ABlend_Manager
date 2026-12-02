<img width="1500" height="500" alt="Untitled-1" src="https://github.com/user-attachments/assets/1fea3353-0895-4831-93e6-0f1f63e87c59" />

# ABlend Manager

**English** | [한국어](README.ko.md)

**Store-style Add-on Manager for Blender**

Browse, install, update, and back up Blender add-ons, all in one app.

> ABlend Manager is an unofficial community tool and is not affiliated with or endorsed by the Blender Foundation.

## Features

- **Add-on catalog**: Search 1,400+ add-ons from awesome-blender and the official Blender Extensions.
- **One-click install & update**: Install, batch-update, or drag and drop a `.zip`. Works with Blender 4.2+ extensions and legacy add-ons.
- **Library management**: Enable, disable, or remove add-ons and switch between work profiles.
- **Backup & migration**: Back up and restore your setup including `userpref.blend`, and copy add-ons between Blender versions.
- **7-language UI**: English, Korean, Japanese, Chinese, Spanish, German, and French.

## Installation

Download the `-setup.exe` or `.msi` file from [Releases](https://github.com/soolimcdev/ABlend_Manager/releases/latest) and run it.

The app is not code-signed, so Windows may show a "Windows protected your PC" screen on first launch. Click **More info → Run anyway** to continue.

## Build from source

Requires Node.js 20+ and Rust (MSVC).

```powershell
npm install
npm run tauri build
```

## Credits & License

- Catalog data: [agmmnn/awesome-blender](https://github.com/agmmnn/awesome-blender) (CC0-1.0), [Blender Extensions](https://extensions.blender.org/add-ons/)
- App source: [MIT License](LICENSE)
