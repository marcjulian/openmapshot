export const DEFAULT_MARKER_COLOR_HEX = '#ef4444';
export const DEFAULT_PATH_STROKE_HEX = '#2563eb';

export const NAMED_COLORS: Record<string, string> = {
  red: '#ef4444',
  blue: '#2563eb',
  green: '#16a34a',
  orange: '#f97316',
  purple: '#9333ea',
  black: '#111827',
  white: '#ffffff',
};

export interface ColorWithOpacity {
  color: string;
  opacity: number;
}

const HEX3_COLOR_PATTERN = /^[0-9a-f]{3}$/i;
const HEX6_COLOR_PATTERN = /^[0-9a-f]{6}$/i;
const HEX8_COLOR_PATTERN = /^[0-9a-f]{8}$/i;

function expandHex3(hex3: string): string {
  return `${hex3[0]}${hex3[0]}${hex3[1]}${hex3[1]}${hex3[2]}${hex3[2]}`;
}

export function normalizeColor(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (Object.hasOwn(NAMED_COLORS, trimmed)) {
    return NAMED_COLORS[trimmed]!;
  }
  if (!HEX6_COLOR_PATTERN.test(trimmed)) {
    return null;
  }
  return `#${trimmed}`;
}

/**
 * Normalize a color from JSON / GeoJSON simplestyle-spec:
 * accepts named presets, `#RRGGBB`, `RRGGBB`, `#RGB`, or `RGB`.
 */
export function normalizeFlexibleColor(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (Object.hasOwn(NAMED_COLORS, trimmed)) {
    return NAMED_COLORS[trimmed]!;
  }
  const withoutHash = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (HEX6_COLOR_PATTERN.test(withoutHash)) {
    return `#${withoutHash}`;
  }
  if (HEX3_COLOR_PATTERN.test(withoutHash)) {
    return `#${expandHex3(withoutHash)}`;
  }
  return null;
}

export function normalizeColorWithAlpha(raw: string): ColorWithOpacity | null {
  const trimmed = raw.trim().toLowerCase();
  if (Object.hasOwn(NAMED_COLORS, trimmed)) {
    return { color: NAMED_COLORS[trimmed]!, opacity: 1 };
  }
  if (HEX6_COLOR_PATTERN.test(trimmed)) {
    return { color: `#${trimmed}`, opacity: 1 };
  }
  if (HEX8_COLOR_PATTERN.test(trimmed)) {
    const alpha = Number.parseInt(trimmed.slice(6, 8), 16) / 255;
    return { color: `#${trimmed.slice(0, 6)}`, opacity: Number(alpha.toFixed(4)) };
  }
  return null;
}

/**
 * Normalize a color with optional alpha from JSON / GeoJSON:
 * accepts named presets, optional leading `#`, 3/6/8-char hex.
 */
export function normalizeFlexibleColorWithAlpha(raw: string): ColorWithOpacity | null {
  const trimmed = raw.trim().toLowerCase();
  if (Object.hasOwn(NAMED_COLORS, trimmed)) {
    return { color: NAMED_COLORS[trimmed]!, opacity: 1 };
  }
  const withoutHash = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (HEX6_COLOR_PATTERN.test(withoutHash)) {
    return { color: `#${withoutHash}`, opacity: 1 };
  }
  if (HEX3_COLOR_PATTERN.test(withoutHash)) {
    return { color: `#${expandHex3(withoutHash)}`, opacity: 1 };
  }
  if (HEX8_COLOR_PATTERN.test(withoutHash)) {
    const alpha = Number.parseInt(withoutHash.slice(6, 8), 16) / 255;
    return { color: `#${withoutHash.slice(0, 6)}`, opacity: Number(alpha.toFixed(4)) };
  }
  return null;
}
