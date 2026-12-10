export const DEFAULT_COL_WIDTH = 100;
export const MIN_COL_WIDTH = 24;
export const RESIZE_HIT = 5;
export const FILL_HANDLE_SIZE = 6;

// Shared natural-order collator — String.prototype.localeCompare with an
// options object allocates a fresh formatter per comparison.
export const NATURAL_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
