/** Visible tab bar body height (excluding safe-area inset). */
export const TAB_BAR_BODY_HEIGHT = 54;

/** Height of the app header's top controls row (menu · tokens · account), excluding safe-area. */
export const FLOATING_HEADER_BODY = 36;

/** Extra gap below floating header before page content (kept for older callers). */
export const FLOATING_HEADER_GAP = 10;

/**
 * The page sheet (owner, 2026-11-29): the curved green app header is part of the layout on every screen, and the
 * page rises out of it as an elevated sheet with rounded top corners that overlaps the header's bottom edge.
 */
export const SHEET_RADIUS = 24;
/** How far the sheet's rounded top rides up over the green header. */
export const SHEET_OVERLAP = 20;
/** Room a page keeps at the top of the sheet before its first content. */
export const SHEET_TOP_PAD = 14;

/** Extra space above the tab bar so ScrollView content isn't clipped. */
export const MODULE_SCROLL_BOTTOM_EXTRA = 48;

/**
 * Top inset for page content. The app header now sits above the page (not floating over it), so a page only keeps
 * the sheet's own top padding. The argument is kept so every older caller still compiles.
 */
export function floatingHeaderInset(_safeTop: number): number {
  return SHEET_TOP_PAD;
}

/** Bottom padding for module ScrollViews (safe area + tab bar + scroll clearance). */
export function moduleScrollBottomPad(safeBottom: number): number {
  return safeBottom + TAB_BAR_BODY_HEIGHT + MODULE_SCROLL_BOTTOM_EXTRA;
}
