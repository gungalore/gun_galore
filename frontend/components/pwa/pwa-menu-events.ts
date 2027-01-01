// Small event bridge between the header's More / Search actions and the one
// PwaMenuSheet owned by PwaMenuNav.
//
// A window CustomEvent (rather than React context) keeps AppShell's provider
// tree unchanged and lets the header trigger live in a sibling component while
// PwaMenuNav keeps sole ownership of the sheet, its focus trap and its
// same-URL history entry. The event names are shared constants so the trigger
// and the listener cannot drift.

/** Stable id of the Menu dialog; the More trigger points aria-controls at it. */
export const PWA_MENU_SHEET_ID = 'pwa-menu-sheet';

/** Header More button → PwaMenuNav: open the sheet. */
export const PWA_MENU_OPEN_EVENT = 'gg:open-pwa-menu';

/** PwaMenuNav → header More button: sheet open state for aria-expanded. */
export const PWA_MENU_STATE_EVENT = 'gg:pwa-menu-state';

/** Menu sheet / header Search → a mounted LiveSearch: focus the field. */
export const PWA_SEARCH_FOCUS_EVENT = 'gg:focus-search';

export interface PwaMenuOpenDetail {
  /** The control that opened the sheet, so focus returns to it on close. */
  trigger?: HTMLElement | null;
}

export interface PwaMenuStateDetail {
  open: boolean;
}

/** Ask the mounted PwaMenuNav to open its Menu sheet. */
export function requestPwaMenu(trigger?: HTMLElement | null): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<PwaMenuOpenDetail>(PWA_MENU_OPEN_EVENT, {
      detail: { trigger: trigger ?? null },
    }),
  );
}

/** Ask the visible LiveSearch to focus its input (already on a search page). */
export function requestSearchFocus(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(PWA_SEARCH_FOCUS_EVENT));
}
