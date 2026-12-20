const SERVICE: &str = "ABlend Manager";
const TOKEN_USER: &str = "github-token";

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, TOKEN_USER).map_err(|e| {
        tr!(
            "Could not open the Windows credential store: {e}",
            "Windows 자격 증명 저장소를 열지 못했습니다: {e}"
        )
    })
}

pub fn read_github_token() -> Option<String> {
    entry()
        .ok()
        .and_then(|item| item.get_password().ok())
        .map(|token| token.trim().to_string())
        .filter(|token| !token.is_empty())
}

pub fn write_github_token(token: Option<&str>) -> Result<(), String> {
    let item = entry()?;
    match token.map(str::trim).filter(|value| !value.is_empty()) {
        Some(value) => item.set_password(value).map_err(|e| {
            tr!(
                "Could not save the GitHub token: {e}",
                "GitHub 토큰을 저장하지 못했습니다: {e}"
            )
        }),
        None => match item.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(tr!(
                "Could not remove the GitHub token: {e}",
                "GitHub 토큰을 삭제하지 못했습니다: {e}"
            )),
        },
    }
}
