use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct DocumentIdentifiers {
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
}

pub fn extract_doi(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut i = 0;

    while i + 8 <= bytes.len() {
        if bytes[i] == b'1' && bytes[i + 1] == b'0' && bytes[i + 2] == b'.' {
            // Must not be embedded inside a larger number or word
            let valid_before = i == 0 || {
                let prev = text[..i].chars().next_back().unwrap_or(' ');
                !prev.is_alphanumeric() && prev != '.'
            };

            if valid_before {
                let mut reg_end = i + 3;
                while reg_end < bytes.len() && bytes[reg_end].is_ascii_digit() {
                    reg_end += 1;
                }
                let reg_len = reg_end - (i + 3);
                if (4..=9).contains(&reg_len) && reg_end < bytes.len() && bytes[reg_end] == b'/' {
                    let suffix_start = reg_end + 1;
                    let mut suffix_end = suffix_start;
                    for (off, ch) in text[suffix_start..].char_indices() {
                        if ch.is_whitespace()
                            || ch.is_control()
                            || matches!(ch, '"' | '\'' | '<' | '>' | '{' | '}' | '|' | '\\' | '^' | '`')
                        {
                            break;
                        }
                        suffix_end = suffix_start + off + ch.len_utf8();
                    }
                    let cleaned = trim_doi_suffix(&text[suffix_start..suffix_end]);
                    if !cleaned.is_empty() {
                        return Some(format!("{}/{}", &text[i..reg_end], cleaned).to_ascii_lowercase());
                    }
                }
            }
        }
        i += 1;
    }

    None
}

fn trim_doi_suffix(mut suffix: &str) -> &str {
    loop {
        if let Some(s) = suffix.strip_suffix(['.', ',', ';', ':']) {
            suffix = s;
            continue;
        }
        if suffix.ends_with(')') && suffix.matches(')').count() > suffix.matches('(').count() {
            suffix = &suffix[..suffix.len() - 1];
            continue;
        }
        if suffix.ends_with(']') && suffix.matches(']').count() > suffix.matches('[').count() {
            suffix = &suffix[..suffix.len() - 1];
            continue;
        }
        break;
    }
    suffix
}

pub fn extract_arxiv_id(text: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    let prefixes = ["arxiv:", "arxiv.org/abs/", "arxiv.org/pdf/", "10.48550/arxiv."];

    let mut best: Option<(usize, String)> = None;
    for prefix in prefixes {
        let mut search_from = 0;
        while let Some(rel) = lower[search_from..].find(prefix) {
            let start = search_from + rel;
            let mut body_start = start + prefix.len();
            if prefix == "arxiv:" {
                while body_start < lower.len() && lower.as_bytes()[body_start].is_ascii_whitespace() {
                    body_start += 1;
                }
            }
            if let Some(id) = parse_arxiv_body(&lower[body_start..]) {
                if best.as_ref().is_none_or(|(pos, _)| start < *pos) {
                    best = Some((start, id));
                }
                break;
            }
            search_from = start + prefix.len();
        }
    }

    best.map(|(_, id)| id)
}

// Parse either modern (YYMM.NNNN[N][vN]) or legacy (archive[.sub]/YYMMNNN[vN]) arXiv ID at the start of `s`.
pub fn normalize_arxiv_id(input: &str) -> Option<String> {
    let trimmed = input.trim();
    extract_arxiv_id(trimmed).or_else(|| parse_arxiv_body(&trimmed.to_ascii_lowercase()))
}

fn parse_arxiv_body(s: &str) -> Option<String> {
    if let Some(id) = parse_modern_arxiv(s) {
        return Some(id);
    }
    parse_legacy_arxiv(s)
}

fn parse_modern_arxiv(s: &str) -> Option<String> {
    let b = s.as_bytes();
    if b.len() < 9 {
        return None;
    }
    if !b[0..4].iter().all(|c| c.is_ascii_digit()) || b[4] != b'.' {
        return None;
    }
    let yy: u8 = s[0..2].parse().ok()?;
    let mm: u8 = s[2..4].parse().ok()?;
    if yy < 7 || !(1..=12).contains(&mm) {
        return None;
    }
    let mut digits_end = 5;
    while digits_end < b.len() && b[digits_end].is_ascii_digit() {
        digits_end += 1;
    }
    let frac_len = digits_end - 5;
    if !(4..=5).contains(&frac_len) {
        return None;
    }
    let after = skip_version_suffix(&s[digits_end..]);
    if !valid_arxiv_boundary(after) {
        return None;
    }
    Some(s[..digits_end].to_string())
}

fn parse_legacy_arxiv(s: &str) -> Option<String> {
    let slash = s.find('/')?;
    let archive = &s[..slash];
    if archive.is_empty()
        || archive.len() > 24
        || !archive
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c == b'-' || c == b'.')
    {
        return None;
    }
    let rest = &s[slash + 1..];
    let b = rest.as_bytes();
    if b.len() < 7 || !b[0..7].iter().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let mm: u8 = rest[2..4].parse().ok()?;
    if !(1..=12).contains(&mm) {
        return None;
    }
    let after = skip_version_suffix(&rest[7..]);
    if !valid_arxiv_boundary(after) {
        return None;
    }
    Some(format!("{}/{}", archive, &rest[..7]))
}

fn skip_version_suffix(s: &str) -> &str {
    let b = s.as_bytes();
    if b.first() == Some(&b'v') && b.get(1).is_some_and(|c| c.is_ascii_digit()) {
        let mut i = 2;
        while i < b.len() && b[i].is_ascii_digit() {
            i += 1;
        }
        return &s[i..];
    }
    s
}

fn valid_arxiv_boundary(after: &str) -> bool {
    after.is_empty()
        || after.starts_with(".pdf")
        || !after.chars().next().unwrap_or(' ').is_alphanumeric()
}

// Only scan the first two pages so cited DOIs/arXiv IDs in References are never mistaken for this paper.
pub fn extract_from_pages(pages: &[(u32, &str)]) -> DocumentIdentifiers {
    let mut first_pages: Vec<(u32, &str)> = pages
        .iter()
        .copied()
        .filter(|(n, _)| *n >= 1 && *n <= 2)
        .collect();
    first_pages.sort_by_key(|(n, _)| *n);

    let mut out = DocumentIdentifiers::default();
    for (_, text) in first_pages {
        if out.doi.is_none() {
            out.doi = extract_doi(text);
        }
        if out.arxiv_id.is_none() {
            out.arxiv_id = extract_arxiv_id(text);
        }
        if out.doi.is_some() && out.arxiv_id.is_some() {
            break;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_standard_and_url_dois_normalized_lowercase() {
        assert_eq!(
            extract_doi("DOI: 10.1145/3292500.3330701."),
            Some("10.1145/3292500.3330701".into())
        );
        assert_eq!(
            extract_doi("Available at https://doi.org/10.1038/Nature14539,"),
            Some("10.1038/nature14539".into())
        );
        assert_eq!(
            extract_doi("(https://dx.doi.org/10.1000/xyz123)"),
            Some("10.1000/xyz123".into())
        );
    }

    #[test]
    fn preserves_balanced_parentheses_inside_doi_suffix() {
        assert_eq!(
            extract_doi("See 10.1016/S0140-6736(20)30183-5."),
            Some("10.1016/s0140-6736(20)30183-5".into())
        );
        assert_eq!(
            extract_doi("(10.1016/S0140-6736(20)30183-5)"),
            Some("10.1016/s0140-6736(20)30183-5".into())
        );
    }

    #[test]
    fn rejects_invalid_or_embedded_doi_lookalikes() {
        assert_eq!(extract_doi("version 110.1234/abc"), None);
        assert_eq!(extract_doi("ratio 10.12/abc"), None);
        assert_eq!(extract_doi("10.1234/"), None);
        assert_eq!(extract_doi("no identifier here"), None);
    }

    #[test]
    fn extracts_modern_and_legacy_arxiv_ids_without_version() {
        assert_eq!(
            extract_arxiv_id("arXiv:1706.03762v7 [cs.CL] 2 Aug 2023"),
            Some("1706.03762".into())
        );
        assert_eq!(
            extract_arxiv_id("arXiv: 2301.0001"),
            Some("2301.0001".into())
        );
        assert_eq!(
            extract_arxiv_id("https://arxiv.org/abs/2405.12345v2"),
            Some("2405.12345".into())
        );
        assert_eq!(
            extract_arxiv_id("https://arxiv.org/pdf/2405.12345.pdf"),
            Some("2405.12345".into())
        );
        assert_eq!(
            extract_arxiv_id("10.48550/arXiv.1706.03762"),
            Some("1706.03762".into())
        );
        assert_eq!(
            extract_arxiv_id("arXiv:hep-th/9901001v1"),
            Some("hep-th/9901001".into())
        );
        assert_eq!(
            extract_arxiv_id("arXiv:math.GT/0309136"),
            Some("math.gt/0309136".into())
        );
    }

    #[test]
    fn rejects_arxiv_false_positives() {
        assert_eq!(extract_arxiv_id("Date 2405.12345 without prefix"), None);
        assert_eq!(extract_arxiv_id("arXiv:2413.12345"), None); // month 13 invalid
        assert_eq!(extract_arxiv_id("arXiv:0601.12345"), None); // modern format started 0704
    }

    #[test]
    fn extract_from_pages_ignores_references_after_page_two() {
        let pages = vec![
            (1, "Title page with arXiv:1706.03762v5"),
            (2, "Copyright 10.1145/3292500.3330701"),
            (10, "References: 10.1000/cited-paper and arXiv:2401.99999"),
        ];
        assert_eq!(
            extract_from_pages(&pages),
            DocumentIdentifiers {
                doi: Some("10.1145/3292500.3330701".into()),
                arxiv_id: Some("1706.03762".into()),
            }
        );

        let only_refs = vec![
            (1, "Abstract without identifiers"),
            (8, "References: 10.1000/cited-paper"),
        ];
        assert_eq!(extract_from_pages(&only_refs), DocumentIdentifiers::default());
    }
}
