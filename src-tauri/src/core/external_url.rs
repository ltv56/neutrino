use url::Url;

/// The address to hand to the system, or None when it must not be opened. It comes from a PDF, so it is untrusted.
pub fn openable_url(raw: &str) -> Option<String> {
    let url = Url::parse(raw).ok()?;
    let clean = String::from(url.clone());
    // the parser leaves quotes and spaces in mailto, where a mail app could read them as more arguments
    let is_split = clean.contains(|c: char| c == '"' || c.is_whitespace() || c.is_control());
    (matches!(url.scheme(), "http" | "https" | "mailto") && !is_split).then_some(clean)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_web_and_mail_addresses() {
        assert_eq!(openable_url("https://arxiv.org/abs/1810.04805").as_deref(), Some("https://arxiv.org/abs/1810.04805"));
        assert_eq!(openable_url("HTTP://Example.com/A?b=c#d").as_deref(), Some("http://example.com/A?b=c#d"));
        assert_eq!(openable_url("mailto:a@b.vn").as_deref(), Some("mailto:a@b.vn"));
    }

    #[test]
    fn refuses_what_could_run_or_read_something() {
        for raw in [
            "file:///C:/Windows/System32/calc.exe",
            "C:\\Windows\\System32\\calc.exe",
            "\\\\host\\share\\x.exe",
            "javascript:alert(1)",
            "data:text/html,x",
            "ms-settings:",
            "search-ms:query=x",
            "ftp://a.vn/",
            "  file:///C:/x.exe",
            "java\nscript:alert(1)",
        ] {
            assert_eq!(openable_url(raw), None, "{raw}");
        }
    }

    #[test]
    fn refuses_what_is_not_an_address() {
        for raw in ["", " ", "arxiv.org", "/select,C:\\x", "-flag", "https://", "http:"] {
            assert_eq!(openable_url(raw), None, "{raw}");
        }
    }

    #[test]
    fn leaves_nothing_a_command_line_could_split() {
        let url = openable_url("https://a.vn/x\" & calc \r\n y").unwrap();
        assert!(!url.contains(['"', ' ', '\r', '\n']), "{url}");
        assert_eq!(openable_url("mailto:a@b.vn\" -attach C:\\x"), None);
        assert_eq!(openable_url("mailto:a@b.vn /x"), None);
    }
}
