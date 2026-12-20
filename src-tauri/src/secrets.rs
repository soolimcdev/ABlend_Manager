const SERVICE: &str = "ABlend Manager";
const TOKEN_USER: &str = "github-token";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TokenState {
    Missing,
    Present(String),
    Unreadable,
}

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, TOKEN_USER)
        .map_err(|e| format!("Could not open the Windows credential store: {e}"))
}

pub fn read_github_token() -> TokenState {
    let Ok(item) = entry() else {
        return TokenState::Unreadable;
    };
    match item.get_password() {
        Ok(token) => {
            let token = token.trim().to_string();
            if token.is_empty() {
                TokenState::Missing
            } else {
                TokenState::Present(token)
            }
        }
        Err(keyring::Error::NoEntry) => TokenState::Missing,
        Err(_) => TokenState::Unreadable,
    }
}

pub fn write_github_token(token: Option<&str>) -> Result<(), String> {
    let item = entry()?;
    match token.map(str::trim).filter(|value| !value.is_empty()) {
        Some(value) => item
            .set_password(value)
            .map_err(|e| format!("Could not save the GitHub token: {e}")),
        None => match item.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("Could not remove the GitHub token: {e}")),
        },
    }
}
