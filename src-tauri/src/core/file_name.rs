const MAX_STEM_CHARS: usize = 120;

pub fn markdown_file_name(title: &str) -> String {
    format!("{}.md", file_stem(title))
}

/// A name for a file or folder, without extension.
pub fn file_stem(title: &str) -> String {
    let replaced: String = title
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*".contains(c) {
                ' '
            } else {
                c
            }
        })
        .take(MAX_STEM_CHARS)
        .collect();
    let trimmed = replaced.trim_matches(|c| c == ' ' || c == '.');
    if trimmed.is_empty() {
        return "Untitled".to_string();
    }
    let suffix = if is_reserved(trimmed) { "_" } else { "" };
    format!("{trimmed}{suffix}")
}

// Windows treats "con" and "con.anything" as the device
fn is_reserved(name: &str) -> bool {
    let base = name
        .split('.')
        .next()
        .unwrap_or(name)
        .trim_end()
        .to_ascii_uppercase();
    matches!(base.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || matches!(base.as_bytes(), [b'C', b'O', b'M', n] | [b'L', b'P', b'T', n] if (b'1'..=b'9').contains(n))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_a_plain_vietnamese_title() {
        assert_eq!(markdown_file_name("Ghi chú đọc bài"), "Ghi chú đọc bài.md");
    }

    #[test]
    fn replaces_characters_windows_rejects() {
        assert_eq!(
            markdown_file_name("a<b>c:d\"e/f\\g|h?i*j\tk"),
            "a b c d e f g h i j k.md"
        );
    }

    #[test]
    fn trims_dots_and_spaces_at_both_ends() {
        assert_eq!(markdown_file_name("  ..draft.. . "), "draft.md");
    }

    #[test]
    fn falls_back_when_nothing_is_left() {
        assert_eq!(markdown_file_name(" ?? . "), "Untitled.md");
    }

    #[test]
    fn avoids_reserved_device_names() {
        assert_eq!(markdown_file_name("con"), "con_.md");
        assert_eq!(markdown_file_name("LPT1.notes"), "LPT1.notes_.md");
        assert_eq!(markdown_file_name("console"), "console.md");
    }

    #[test]
    fn cuts_a_very_long_title() {
        let name = markdown_file_name(&"ă".repeat(300));
        assert_eq!(name.chars().count(), 123);
    }
}
