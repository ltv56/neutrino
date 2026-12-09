// Prefix query for FTS5; quotes each token so FTS5 keywords (OR/AND/NOT/NEAR)
// and punctuation can never break query syntax. Punctuation splits words the way
// the unicode61 tokenizer does ("self-attention" -> self, attention).
pub fn to_prefix_query(query: &str) -> String {
    query
        .split(|c: char| !(c.is_alphanumeric() || c == '_'))
        .filter(|w| !w.is_empty())
        .map(token_query)
        .collect::<Vec<_>>()
        // explicit AND: FTS5 rejects implicit AND next to a parenthesized OR group
        .join(" AND ")
}

// remove_diacritics folds tone marks but not đ (no Unicode decomposition), so a
// typed "d" also tries "đ": "dinh" -> ("dinh"* OR "đinh"*). Only the first 3 d's vary.
fn token_query(word: &str) -> String {
    let d_positions: Vec<usize> = word
        .char_indices()
        .filter(|(_, c)| *c == 'd' || *c == 'D')
        .map(|(i, _)| i)
        .take(3)
        .collect();
    if d_positions.is_empty() {
        return format!("\"{}\"*", word);
    }
    let variants: Vec<String> = (0..1u32 << d_positions.len())
        .map(|mask| {
            let mut out = String::with_capacity(word.len() + 2);
            let mut last = 0;
            for (bit, &pos) in d_positions.iter().enumerate() {
                out.push_str(&word[last..pos]);
                out.push(if mask & (1 << bit) != 0 { 'đ' } else { word[pos..].chars().next().unwrap_or('d') });
                last = pos + 1;
            }
            out.push_str(&word[last..]);
            format!("\"{}\"*", out)
        })
        .collect();
    format!("({})", variants.join(" OR "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefixes_each_word() {
        assert_eq!(to_prefix_query("hello there"), "\"hello\"* AND \"there\"*");
    }

    #[test]
    fn strips_fts_operators() {
        assert_eq!(to_prefix_query("foo-bar \"baz\" (x)"), "\"foo\"* AND \"bar\"* AND \"baz\"* AND \"x\"*");
        assert_eq!(to_prefix_query("OR AND NOT"), "\"OR\"* AND (\"AND\"* OR \"ANđ\"*) AND \"NOT\"*");
    }

    #[test]
    fn empty_and_symbol_only_input() {
        assert_eq!(to_prefix_query("   "), "");
        assert_eq!(to_prefix_query("-- ** \"\""), "");
    }

    #[test]
    fn typed_d_also_matches_d_with_stroke() {
        assert_eq!(to_prefix_query("dinh"), "(\"dinh\"* OR \"đinh\"*)");
    }

    #[test]
    fn keeps_unicode_and_underscore() {
        assert_eq!(to_prefix_query("café_1 Việt"), "\"café_1\"* AND \"Việt\"*");
    }
}
