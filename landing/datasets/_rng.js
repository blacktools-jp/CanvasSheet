// Shared deterministic PRNG and small helpers used across all demo datasets.
// Keeping these utilities together ensures every dataset stays reproducible
// across reloads / screenshots / CI.

// Mulberry32 — small fast seeded PRNG.
export function makeRng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

export function pickWeighted(rng, items) {
  // items: [[value, weight], ...]
  let total = 0;
  for (const [, w] of items) total += w;
  let r = rng() * total;
  for (const [v, w] of items) {
    r -= w;
    if (r <= 0) return v;
  }
  return items[items.length - 1][0];
}

export function pad(n, width) {
  return String(n).padStart(width, '0');
}

export function range(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

export function rangeFloat(rng, lo, hi) {
  return lo + rng() * (hi - lo);
}

// Add `days` to a Date and return a new Date (does not mutate input).
export function addDays(d, days) {
  const r = new Date(d);
  r.setDate(r.getDate() + days);
  return r;
}

// Reference "today" used by datasets for date math. Centralised so all
// datasets agree on which dates are "overdue" vs "upcoming".
export const TODAY = new Date(2026, 4, 26);
