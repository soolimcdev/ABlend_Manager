use std::fs::File;
use std::io::Read;
use std::path::Path;

use sha2::{Digest, Sha256};

/// Normalize `sha256:<hex>` or bare hex into lowercase hex. Returns None when the value is not SHA-256.
pub fn normalize_sha256(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let hex = trimmed
        .strip_prefix("sha256:")
        .or_else(|| trimmed.strip_prefix("SHA256:"))
        .unwrap_or(trimmed)
        .trim();
    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(hex.to_ascii_lowercase())
    } else {
        None
    }
}

/// Official extension downloads embed the digest in the URL: `/download/sha256:<hex>/...`.
pub fn sha256_from_download_url(url: &str) -> Option<String> {
    let lower = url.to_ascii_lowercase();
    let marker = "sha256:";
    let idx = lower.find(marker)?;
    let rest = &url[idx + marker.len()..];
    let hex: String = rest.chars().take_while(|c| c.is_ascii_hexdigit()).collect();
    normalize_sha256(&hex)
}

pub fn expected_sha256(content_hash: Option<&str>, download_url: &str) -> Option<String> {
    content_hash
        .and_then(normalize_sha256)
        .or_else(|| sha256_from_download_url(download_url))
}

fn hex_lower(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn file_sha256_hex(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| {
        tr!(
            "Failed to read the downloaded file for hash check: {e}",
            "해시 확인을 위해 다운로드 파일을 읽지 못했습니다: {e}"
        )
    })?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf).map_err(|e| {
            tr!(
                "Failed to read the downloaded file for hash check: {e}",
                "해시 확인을 위해 다운로드 파일을 읽지 못했습니다: {e}"
            )
        })?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex_lower(&hasher.finalize()))
}

pub fn verify_file_sha256(path: &Path, expected: &str) -> Result<(), String> {
    let Some(want) = normalize_sha256(expected) else {
        return Err(tr!(
            "The published download hash is not a valid SHA-256 value.",
            "공개된 다운로드 해시가 올바른 SHA-256 값이 아닙니다."
        ));
    };
    let got = file_sha256_hex(path)?;
    if got != want {
        return Err(tr!(
            "Downloaded file hash does not match the published SHA-256. The file was discarded.",
            "다운로드한 파일의 해시가 공개된 SHA-256과 다릅니다. 파일을 삭제했습니다."
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn normalizes_prefixed_and_bare_hashes() {
        let hex = "a".repeat(64);
        assert_eq!(normalize_sha256(&format!("sha256:{hex}")), Some(hex.clone()));
        assert_eq!(normalize_sha256(&hex.to_uppercase()), Some(hex));
        assert_eq!(normalize_sha256("sha256:abcd"), None);
    }

    #[test]
    fn reads_hash_from_official_download_url() {
        let hex = "1d558f56d34221c192f437844ddf6e8d9e306e061d0fac79a90995ff2ae22499";
        let url = format!("https://extensions.blender.org/download/sha256:{hex}/addon.zip");
        assert_eq!(sha256_from_download_url(&url).as_deref(), Some(hex));
        assert_eq!(
            expected_sha256(None, &url).as_deref(),
            Some(hex)
        );
    }

    #[test]
    fn verifies_matching_file_and_rejects_mismatch() {
        let dir = std::env::temp_dir();
        let path = dir.join("ablend-hash-test.bin");
        {
            let mut file = File::create(&path).unwrap();
            file.write_all(b"ablend").unwrap();
        }
        let digest = file_sha256_hex(&path).unwrap();
        assert!(verify_file_sha256(&path, &digest).is_ok());
        assert!(verify_file_sha256(&path, &"0".repeat(64)).is_err());
        let _ = std::fs::remove_file(&path);
    }
}
