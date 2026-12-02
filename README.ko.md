# ABlend Manager

[English](README.md) | **한국어**

**Store-style Add-on Manager for Blender**

Blender 애드온을 한곳에서 찾아보고, 설치, 업데이트, 백업까지 할 수 있는 앱입니다.

> ABlend Manager is an unofficial community tool and is not affiliated with or endorsed by the Blender Foundation.

## 주요 기능

- **애드온 카탈로그**: awesome-blender와 공식 Blender Extensions의 애드온 1,400여 개를 검색할 수 있습니다.
- **원클릭 설치와 업데이트**: 설치, 일괄 업데이트, `.zip` 드래그 앤 드롭 설치를 지원합니다. Blender 4.2+ 확장과 레거시 애드온 모두 쓸 수 있습니다.
- **라이브러리 관리**: 애드온 켜기/끄기와 삭제, 작업 프로필 전환을 할 수 있습니다.
- **백업과 마이그레이션**: `userpref.blend`를 포함해 백업하고 복원할 수 있으며, 블렌더 버전 사이에 애드온을 복사할 수 있습니다.
- **7개 언어 UI**: 영어, 한국어, 일본어, 중국어, 스페인어, 독일어, 프랑스어를 지원합니다.

## 설치

[Releases](https://github.com/soolimcdev/ABlend_Manager/releases/latest)에서 `-setup.exe` 또는 `.msi` 파일을 받아 실행하세요.

코드 서명이 없어서 처음 실행할 때 "Windows의 PC 보호" 창이 뜰 수 있습니다. 이때 **추가 정보 → 실행**을 누르면 됩니다.

## 직접 빌드

Node.js 20+와 Rust(MSVC)가 필요합니다.

```powershell
npm install
npm run tauri build
```

## 출처 및 라이선스

- 카탈로그 데이터: [agmmnn/awesome-blender](https://github.com/agmmnn/awesome-blender) (CC0-1.0), [Blender Extensions](https://extensions.blender.org/add-ons/)
- 앱 소스: [MIT License](LICENSE)
