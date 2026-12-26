use serde::{Deserialize, Serialize};

const CONTEXT_CHARS: usize = 32;

// Offsets count Unicode scalar values (chars), not bytes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Anchor {
    pub page: u32,
    pub exact: String,
    pub prefix: String,
    pub suffix: String,
    pub start: usize,
    pub end: usize,
}

pub fn make_anchor(page: u32, page_text: &str, start: usize, end: usize) -> Option<Anchor> {
    let chars: Vec<char> = page_text.chars().collect();
    if start >= end || end > chars.len() {
        return None;
    }
    Some(Anchor {
        page,
        exact: chars[start..end].iter().collect(),
        prefix: chars[start.saturating_sub(CONTEXT_CHARS)..start].iter().collect(),
        suffix: chars[end..(end + CONTEXT_CHARS).min(chars.len())].iter().collect(),
        start,
        end,
    })
}

// Finds the passage again after the page text changed (re-import, other extractor).
pub fn resolve(page_text: &str, anchor: &Anchor) -> Option<(usize, usize)> {
    let chars: Vec<char> = page_text.chars().collect();
    let exact: Vec<char> = anchor.exact.chars().collect();
    let prefix: Vec<char> = anchor.prefix.chars().collect();
    let suffix: Vec<char> = anchor.suffix.chars().collect();
    let n = exact.len();
    if n == 0 || n > chars.len() {
        return None;
    }

    // best context overlap wins; the old position breaks ties
    (0..=chars.len() - n)
        .filter(|&i| chars[i..i + n] == exact[..])
        .max_by_key(|&i| {
            let before = common_suffix_len(&chars[..i], &prefix);
            let after = common_prefix_len(&chars[i + n..], &suffix);
            (before + after, std::cmp::Reverse(i.abs_diff(anchor.start)))
        })
        .map(|i| (i, i + n))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AnchorMatchKind {
    Exact,
    Normalized,
    PageShifted,
    FuzzyDrift,
    Orphaned,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResolvedAnchor {
    pub status: AnchorMatchKind,
    pub page: Option<u32>,
    pub start: Option<usize>,
    pub end: Option<usize>,
    pub matched_text: Option<String>,
}

pub fn make_anchor_from_quote(page: u32, page_text: &str, quote: &str) -> Option<Anchor> {
    let trimmed = quote.trim();
    if trimmed.is_empty() {
        return None;
    }

    if let Some(byte_start) = page_text.find(trimmed) {
        let start = page_text[..byte_start].chars().count();
        let end = start + trimmed.chars().count();
        return make_anchor(page, page_text, start, end);
    }

    let (start, end) =
        resolve_normalized(page_text, trimmed, "", "", 0).or_else(|| find_without_spaces(page_text, trimmed))?;
    make_anchor(page, page_text, start, end)
}

// The text of a PDF can have spaces where the selection has none: "BERT ,", "B idirectional".
// Without them words run together, so only a single match counts.
fn find_without_spaces(page_text: &str, quote: &str) -> Option<(usize, usize)> {
    let dense = |text: &str| -> (Vec<char>, Vec<usize>) {
        let (chars, map) = normalize_with_map(text);
        chars.into_iter().zip(map).filter(|(c, _)| *c != ' ').unzip()
    };
    let (chars, map) = dense(page_text);
    let (exact, _) = dense(quote);
    if exact.is_empty() {
        return None;
    }
    let mut found = chars.windows(exact.len()).enumerate().filter(|(_, part)| *part == exact);
    let (i, _) = found.next()?;
    match found.next() {
        Some(_) => None,
        None => Some((map[i], map[i + exact.len() - 1] + 1)),
    }
}

pub fn resolve_across_pages(pages: &[(u32, &str)], anchor: &Anchor) -> ResolvedAnchor {
    // Step 1: exact, then ligature/whitespace-normalized match on anchor.page
    if let Some((_, page_text)) = pages.iter().find(|(p, _)| *p == anchor.page) {
        if let Some((start, end)) = resolve(page_text, anchor) {
            return make_resolved(AnchorMatchKind::Exact, anchor.page, page_text, start, end);
        }
        if let Some((start, end)) = resolve_normalized(
            page_text,
            &anchor.exact,
            &anchor.prefix,
            &anchor.suffix,
            anchor.start,
        ) {
            return make_resolved(AnchorMatchKind::Normalized, anchor.page, page_text, start, end);
        }
    }

    // Step 2: page-shift lookup (nearby pages first, then remaining pages)
    let mut other_pages: Vec<(u32, &str)> = pages
        .iter()
        .copied()
        .filter(|(p, _)| *p != anchor.page)
        .collect();
    other_pages.sort_by_key(|(p, _)| p.abs_diff(anchor.page));

    for (page, page_text) in &other_pages {
        if let Some((start, end)) = resolve(page_text, anchor).or_else(|| {
            resolve_normalized(
                page_text,
                &anchor.exact,
                &anchor.prefix,
                &anchor.suffix,
                anchor.start,
            )
        }) {
            return make_resolved(AnchorMatchKind::PageShifted, *page, page_text, start, end);
        }
    }

    // Step 3: bounded fuzzy match on anchor.page and page +/- 2 for Passage Drift
    let mut fuzzy_pages: Vec<(u32, &str)> = pages
        .iter()
        .copied()
        .filter(|(p, _)| p.abs_diff(anchor.page) <= 2)
        .collect();
    fuzzy_pages.sort_by_key(|(p, _)| p.abs_diff(anchor.page));

    for (page, page_text) in fuzzy_pages {
        if let Some((start, end)) = resolve_fuzzy(page_text, anchor) {
            return make_resolved(AnchorMatchKind::FuzzyDrift, page, page_text, start, end);
        }
    }

    ResolvedAnchor {
        status: AnchorMatchKind::Orphaned,
        page: None,
        start: None,
        end: None,
        matched_text: None,
    }
}

fn make_resolved(
    status: AnchorMatchKind,
    page: u32,
    page_text: &str,
    start: usize,
    end: usize,
) -> ResolvedAnchor {
    let matched_text: String = page_text.chars().skip(start).take(end - start).collect();
    ResolvedAnchor {
        status,
        page: Some(page),
        start: Some(start),
        end: Some(end),
        matched_text: Some(matched_text),
    }
}

fn expand_ligature(c: char) -> Option<&'static str> {
    match c {
        '\u{FB00}' => Some("ff"),
        '\u{FB01}' => Some("fi"),
        '\u{FB02}' => Some("fl"),
        '\u{FB03}' => Some("ffi"),
        '\u{FB04}' => Some("ffl"),
        '\u{FB05}' => Some("ft"),
        '\u{FB06}' => Some("st"),
        _ => None,
    }
}

// Normalizes whitespace, soft hyphens, and PDF ligatures while mapping each normalized char
// back to its original char index in `text`.
fn normalize_with_map(text: &str) -> (Vec<char>, Vec<usize>) {
    let mut norm = Vec::with_capacity(text.len());
    let mut map = Vec::with_capacity(text.len());
    let mut prev_space = true;

    for (orig_idx, c) in text.chars().enumerate() {
        if c == '\u{00AD}' {
            continue;
        }
        if c.is_whitespace() {
            if !prev_space {
                norm.push(' ');
                map.push(orig_idx);
                prev_space = true;
            }
            continue;
        }
        prev_space = false;
        if let Some(expanded) = expand_ligature(c) {
            for ec in expanded.chars() {
                norm.push(ec);
                map.push(orig_idx);
            }
        } else {
            norm.push(c);
            map.push(orig_idx);
        }
    }

    while norm.last() == Some(&' ') {
        norm.pop();
        map.pop();
    }

    (norm, map)
}

fn resolve_normalized(
    page_text: &str,
    exact_str: &str,
    prefix_str: &str,
    suffix_str: &str,
    hint_start: usize,
) -> Option<(usize, usize)> {
    let (chars, map) = normalize_with_map(page_text);
    let (exact, _) = normalize_with_map(exact_str);
    let (prefix, _) = normalize_with_map(prefix_str);
    let (suffix, _) = normalize_with_map(suffix_str);

    let n = exact.len();
    if n == 0 || n > chars.len() {
        return None;
    }

    let best_i = (0..=chars.len() - n)
        .filter(|&i| chars[i..i + n] == exact[..])
        .max_by_key(|&i| {
            let before = common_suffix_len(&chars[..i], &prefix);
            let after = common_prefix_len(&chars[i + n..], &suffix);
            (before + after, std::cmp::Reverse(map[i].abs_diff(hint_start)))
        })?;

    let orig_start = map[best_i];
    let orig_end = map[best_i + n - 1] + 1;
    Some((orig_start, orig_end))
}

fn word_spans(norm: &[char]) -> Vec<(usize, usize)> {
    let mut spans = Vec::new();
    let mut start: Option<usize> = None;
    for (i, &c) in norm.iter().enumerate() {
        if c == ' ' {
            if let Some(s) = start.take() {
                spans.push((s, i));
            }
        } else if start.is_none() {
            start = Some(i);
        }
    }
    if let Some(s) = start {
        spans.push((s, norm.len()));
    }
    spans
}

fn bounded_levenshtein(a: &[char], b: &[char], max_dist: usize) -> Option<usize> {
    let m = a.len();
    let n = b.len();
    if m.abs_diff(n) > max_dist {
        return None;
    }
    let mut prev: Vec<usize> = (0..=n).collect();
    let mut curr = vec![0; n + 1];

    for i in 1..=m {
        curr[0] = i;
        let mut row_min = curr[0];
        for j in 1..=n {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            let val = (prev[j] + 1).min(curr[j - 1] + 1).min(prev[j - 1] + cost);
            curr[j] = val;
            row_min = row_min.min(val);
        }
        if row_min > max_dist {
            return None;
        }
        std::mem::swap(&mut prev, &mut curr);
    }

    (prev[n] <= max_dist).then_some(prev[n])
}

fn resolve_fuzzy(page_text: &str, anchor: &Anchor) -> Option<(usize, usize)> {
    let (norm_page, map) = normalize_with_map(page_text);
    let (norm_exact, _) = normalize_with_map(&anchor.exact);
    if norm_exact.len() < 8 {
        return None;
    }
    let max_dist = (norm_exact.len() / 4).max(1);
    let (norm_prefix, _) = normalize_with_map(&anchor.prefix);
    let (norm_suffix, _) = normalize_with_map(&anchor.suffix);

    let spans = word_spans(&norm_page);
    let exact_words = word_spans(&norm_exact).len().max(1);
    if spans.is_empty() {
        return None;
    }

    let min_w = exact_words.saturating_sub(1).max(1);
    let max_w = (exact_words + 1).min(spans.len());

    let mut best: Option<(usize, usize, usize, usize)> = None; // (dist, context, norm_s, norm_e)
    for w in min_w..=max_w {
        for start_w in 0..=spans.len() - w {
            let ns = spans[start_w].0;
            let ne = spans[start_w + w - 1].1;
            if let Some(dist) = bounded_levenshtein(&norm_exact, &norm_page[ns..ne], max_dist) {
                let ctx = common_suffix_len(&norm_page[..ns], &norm_prefix)
                    + common_prefix_len(&norm_page[ne..], &norm_suffix);
                let better = match best {
                    None => true,
                    Some((bd, bc, _, _)) => dist < bd || (dist == bd && ctx > bc),
                };
                if better {
                    best = Some((dist, ctx, ns, ne));
                }
            }
        }
    }

    let (_, _, ns, ne) = best?;
    Some((map[ns], map[ne - 1] + 1))
}

fn common_prefix_len(a: &[char], b: &[char]) -> usize {
    a.iter().zip(b).take_while(|(x, y)| x == y).count()
}

fn common_suffix_len(a: &[char], b: &[char]) -> usize {
    a.iter().rev().zip(b.iter().rev()).take_while(|(x, y)| x == y).count()
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: &str = "Attention is all you need. The model uses attention heads. Attention is cheap.";

    fn span_of(text: &str, needle: &str, nth: usize) -> (usize, usize) {
        let byte = text.match_indices(needle).nth(nth).unwrap().0;
        let start = text[..byte].chars().count();
        (start, start + needle.chars().count())
    }

    #[test]
    fn make_captures_exact_and_context() {
        let (s, e) = span_of(TEXT, "attention heads", 0);
        let a = make_anchor(3, TEXT, s, e).unwrap();
        assert_eq!(a.exact, "attention heads");
        assert_eq!(a.prefix, "is all you need. The model uses ");
        assert_eq!(a.suffix, ". Attention is cheap.");
        assert_eq!((a.page, a.start, a.end), (3, s, e));
    }

    #[test]
    fn context_is_capped() {
        let long = "x".repeat(100) + "NEEDLE" + &"y".repeat(100);
        let a = make_anchor(1, &long, 100, 106).unwrap();
        assert_eq!(a.prefix.chars().count(), 32);
        assert_eq!(a.suffix.chars().count(), 32);
    }

    #[test]
    fn make_rejects_bad_ranges() {
        assert!(make_anchor(1, "abc", 2, 2).is_none());
        assert!(make_anchor(1, "abc", 2, 1).is_none());
        assert!(make_anchor(1, "abc", 1, 9).is_none());
    }

    #[test]
    fn resolve_same_text_returns_original_span() {
        let (s, e) = span_of(TEXT, "Attention", 1);
        let a = make_anchor(1, TEXT, s, e).unwrap();
        assert_eq!(resolve(TEXT, &a), Some((s, e)));
    }

    #[test]
    fn resolve_follows_the_passage_when_text_shifts() {
        let (s, e) = span_of(TEXT, "Attention", 1);
        let a = make_anchor(1, TEXT, s, e).unwrap();
        let shifted = format!("Header line added by another extractor. {TEXT}");
        let (ns, ne) = resolve(&shifted, &a).unwrap();
        assert_eq!(shifted.chars().skip(ns).take(ne - ns).collect::<String>(), "Attention");
        assert_eq!((ns, ne), span_of(&shifted, "Attention", 1));
    }

    #[test]
    fn resolve_uses_context_to_pick_between_repeats() {
        let (s, e) = span_of(TEXT, "Attention", 0);
        let a = make_anchor(1, TEXT, s, e).unwrap();
        let shifted = format!("Intro. {TEXT}");
        assert_eq!(resolve(&shifted, &a), Some(span_of(&shifted, "Attention", 0)));
    }

    #[test]
    fn resolve_returns_none_when_passage_is_gone() {
        let (s, e) = span_of(TEXT, "attention heads", 0);
        let a = make_anchor(1, TEXT, s, e).unwrap();
        assert_eq!(resolve("Completely different page.", &a), None);
    }

    #[test]
    fn works_with_multibyte_text() {
        let text = "Mô hình dùng cơ chế chú ý để dịch. Chú ý là tất cả.";
        let (s, e) = span_of(text, "cơ chế chú ý", 0);
        let a = make_anchor(2, text, s, e).unwrap();
        assert_eq!(a.exact, "cơ chế chú ý");
        let shifted = format!("Lời mở đầu. {text}");
        let (ns, ne) = resolve(&shifted, &a).unwrap();
        assert_eq!(shifted.chars().skip(ns).take(ne - ns).collect::<String>(), "cơ chế chú ý");
    }

    #[test]
    fn a_quote_matches_text_with_other_spaces() {
        let page_text = "Abstract\nWe call it BERT , which stands for\nB idirectional E ncoder [ 13 ] and more";
        let anchor = make_anchor_from_quote(1, page_text, "BERT, which stands for\nBidirectional Encoder [13]").unwrap();
        assert_eq!(anchor.exact, "BERT , which stands for\nB idirectional E ncoder [ 13 ]");
        assert_eq!(anchor.start, 20);
    }

    #[test]
    fn a_quote_that_fits_two_places_without_spaces_has_no_anchor() {
        assert_eq!(make_anchor_from_quote(1, "B ERT here and B ERT there", "BERT"), None);
        assert_eq!(make_anchor_from_quote(1, "some text", "\u{00AD} \u{00AD}"), None);
    }

    #[test]
    fn make_anchor_from_quote_handles_whitespace_and_ligatures() {
        let page_text = "We study ef\u{FB01}cient\nattention   mechanisms in transformers.";
        let anchor = make_anchor_from_quote(2, page_text, "efficient attention mechanisms").unwrap();
        assert_eq!(anchor.page, 2);
        assert_eq!(anchor.exact, "ef\u{FB01}cient\nattention   mechanisms");
        assert!(anchor.prefix.contains("We study"));
        assert!(anchor.suffix.contains("in transformers"));
    }

    #[test]
    fn resolve_across_pages_step1_exact_and_normalized() {
        let page_text = "The model uses efficient attention heads for translation.";
        let (s, e) = span_of(page_text, "efficient attention heads", 0);
        let anchor = make_anchor(2, page_text, s, e).unwrap();

        let exact = resolve_across_pages(&[(2, page_text)], &anchor);
        assert_eq!(exact.status, AnchorMatchKind::Exact);
        assert_eq!(exact.page, Some(2));
        assert_eq!((exact.start, exact.end), (Some(s), Some(e)));

        let ligature_page = "The model uses ef\u{FB01}cient\nattention  heads for translation.";
        let norm = resolve_across_pages(&[(2, ligature_page)], &anchor);
        assert_eq!(norm.status, AnchorMatchKind::Normalized);
        assert_eq!(norm.page, Some(2));
        assert_eq!(norm.matched_text.as_deref(), Some("ef\u{FB01}cient\nattention  heads"));
    }

    #[test]
    fn resolve_across_pages_step2_finds_shifted_page() {
        let orig = "The model uses multi-head attention to attend jointly to subspaces.";
        let (s, e) = span_of(orig, "multi-head attention", 0);
        let anchor = make_anchor(2, orig, s, e).unwrap();

        let pages = vec![
            (1, "Abstract"),
            (2, "New figure pushed previous content onto the next page."),
            (3, "Intro paragraph. The model uses multi-head attention to attend jointly to subspaces."),
        ];
        let res = resolve_across_pages(&pages, &anchor);
        assert_eq!(res.status, AnchorMatchKind::PageShifted);
        assert_eq!(res.page, Some(3));
        assert_eq!(res.matched_text.as_deref(), Some("multi-head attention"));
    }

    #[test]
    fn resolve_across_pages_step3_detects_fuzzy_drift_and_orphans() {
        let orig = "Transformers achieve state of the art results on translation benchmarks.";
        let (s, e) = span_of(orig, "achieve state of the art results on translation", 0);
        let anchor = make_anchor(1, orig, s, e).unwrap();

        // Published version edited one word ("results" -> "scores")
        let edited = "Transformers achieve state of the art scores on translation benchmarks.";
        let drifted = resolve_across_pages(&[(1, edited)], &anchor);
        assert_eq!(drifted.status, AnchorMatchKind::FuzzyDrift);
        assert_eq!(drifted.page, Some(1));
        assert!(drifted.matched_text.as_deref().unwrap_or("").contains("scores"));

        // Completely rewritten section becomes Orphaned
        let rewritten = "Our empirical ablation focuses exclusively on vision backbones.";
        let orphaned = resolve_across_pages(&[(1, rewritten)], &anchor);
        assert_eq!(orphaned.status, AnchorMatchKind::Orphaned);
        assert_eq!(orphaned.page, None);
    }
}
