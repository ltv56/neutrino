//! Where to put a small card next to something on the screen. All numbers are physical pixels.

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl Rect {
    pub fn union(self, other: Self) -> Self {
        Self {
            left: self.left.min(other.left),
            top: self.top.min(other.top),
            right: self.right.max(other.right),
            bottom: self.bottom.max(other.bottom),
        }
    }

    /// The part that lies inside `area`.
    pub fn inside(self, area: Self) -> Option<Self> {
        let part = Self {
            left: self.left.max(area.left),
            top: self.top.max(area.top),
            right: self.right.min(area.right),
            bottom: self.bottom.min(area.bottom),
        };
        (part.left <= part.right && part.top <= part.bottom).then_some(part)
    }

    pub fn center(self) -> (i32, i32) {
        (self.left + (self.right - self.left) / 2, self.top + (self.bottom - self.top) / 2)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Above,
    Below,
}

/// The card goes above `anchor`, since the text below is read next, or below when there is no room.
pub fn card_side(anchor: Rect, height: i32, screen: Rect, gap: i32) -> Side {
    let fits_above = anchor.top - gap - height >= screen.top + gap;
    let fits_below = anchor.bottom + gap + height <= screen.bottom - gap;
    if !fits_above && fits_below { Side::Below } else { Side::Above }
}

/// Top left corner of the card. A card that grows keeps its side, or it would jump away from the mouse.
pub fn card_origin(anchor: Rect, side: Side, (width, height): (i32, i32), screen: Rect, gap: i32) -> (i32, i32) {
    let (highest, lowest) = (screen.top + gap, screen.bottom - gap - height);
    let (first, last) = (screen.left + gap, screen.right - gap - width);
    let y = match side {
        Side::Above => anchor.top - gap - height,
        Side::Below => anchor.bottom + gap,
    };
    (anchor.left.min(last).max(first), y.min(lowest).max(highest))
}

/// The user went from the window the card was opened over to another one. Windows are told apart by their handles.
pub fn is_elsewhere(front: isize, over: isize, card: isize) -> bool {
    // there is no front window for a moment while it changes
    front != 0 && front != over && front != card
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Rect = Rect { left: 0, top: 0, right: 1920, bottom: 1040 };
    const CARD: (i32, i32) = (200, 34);

    fn rect(left: i32, top: i32, right: i32, bottom: i32) -> Rect {
        Rect { left, top, right, bottom }
    }

    fn origin(anchor: Rect, size: (i32, i32), screen: Rect) -> (i32, i32) {
        card_origin(anchor, card_side(anchor, size.1, screen, 8), size, screen, 8)
    }

    #[test]
    fn a_growing_card_stays_on_its_side() {
        const OPEN: (i32, i32) = (300, 118);
        // room for one line above, not for the open card
        let near_the_top = rect(300, 60, 900, 90);
        let side = card_side(near_the_top, CARD.1, SCREEN, 8);
        assert_eq!((side, card_origin(near_the_top, side, CARD, SCREEN, 8)), (Side::Above, (300, 18)));
        assert_eq!(card_origin(near_the_top, side, OPEN, SCREEN, 8), (300, 8));
        // opened at once it can still choose
        assert_eq!(origin(near_the_top, OPEN, SCREEN), (300, 98));
        // its lower edge stays at the text
        let middle = rect(300, 400, 900, 480);
        assert_eq!(card_origin(middle, Side::Above, OPEN, SCREEN, 8).1 + OPEN.1, card_origin(middle, Side::Above, CARD, SCREEN, 8).1 + CARD.1);
    }

    #[test]
    fn sits_above_the_text_or_below_when_there_is_no_room() {
        assert_eq!(origin(rect(300, 400, 900, 480), CARD, SCREEN), (300, 358));
        assert_eq!(origin(rect(300, 20, 900, 90), CARD, SCREEN), (300, 98));
        // the mouse: a rectangle without size
        assert_eq!(origin(rect(500, 500, 500, 500), CARD, SCREEN), (500, 458));
    }

    #[test]
    fn never_leaves_the_screen() {
        for (anchor, screen) in [
            (rect(1900, 1030, 1919, 1039), SCREEN),
            (rect(-50, -50, 10, 10), SCREEN),
            // text that fills the screen
            (rect(0, 0, 1920, 1040), SCREEN),
            // a monitor to the left of and above the main one
            (rect(-1000, -700, -10, -650), rect(-1280, -720, 0, 0)),
            (rect(-1279, -719, -1270, -715), rect(-1280, -720, 0, 0)),
        ] {
            let (x, y) = origin(anchor, CARD, screen);
            assert!(x >= screen.left && x + CARD.0 <= screen.right, "{anchor:?} gave x {x}");
            assert!(y >= screen.top && y + CARD.1 <= screen.bottom, "{anchor:?} gave y {y}");
        }
        // a card wider than the screen keeps its start in view
        assert_eq!(origin(rect(5, 500, 9, 520), (3000, 34), SCREEN).0, 8);
    }

    #[test]
    fn another_window_in_front_means_the_user_left() {
        let (over, card) = (10, 20);
        assert!(is_elsewhere(30, over, card));
        for stays in [over, card, 0] {
            assert!(!is_elsewhere(stays, over, card), "front window {stays}");
        }
    }

    #[test]
    fn only_the_visible_part_of_a_selection_counts() {
        let window = rect(100, 100, 900, 700);
        let first = rect(120, -300, 800, -280);
        let last = rect(120, 400, 500, 420);
        assert_eq!(first.union(last).inside(window), Some(rect(120, 100, 800, 420)));
        assert_eq!(first.inside(window), None);
    }
}
