//! Picks English or Korean for user-facing messages, following the app language
//! saved in settings. Other UI languages fall back to English.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Once;

static KOREAN: AtomicBool = AtomicBool::new(false);
static INIT: Once = Once::new();

/// Called whenever settings are saved, so messages follow a language change at once.
pub fn set_language(lang: &str) {
    INIT.call_once(|| {});
    KOREAN.store(lang.trim().eq_ignore_ascii_case("ko"), Ordering::Relaxed);
}

pub fn is_korean() -> bool {
    INIT.call_once(|| {
        let lang = crate::cache::load_settings().language;
        KOREAN.store(lang.trim().eq_ignore_ascii_case("ko"), Ordering::Relaxed);
    });
    KOREAN.load(Ordering::Relaxed)
}

/// `tr!("English {x}", "한국어 {x}", args...)` formats whichever matches the app
/// language. Both strings take the same arguments.
macro_rules! tr {
    ($en:literal, $ko:literal $(, $arg:expr)* $(,)?) => {
        if $crate::i18n::is_korean() {
            format!($ko $(, $arg)*)
        } else {
            format!($en $(, $arg)*)
        }
    };
}
