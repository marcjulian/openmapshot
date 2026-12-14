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

const HEX6_COLOR_PATTERN = /^[0-9a-f]{6}$/i;
const HEX8_COLOR_PATTERN = /^[0-9a-f]{8}$/i;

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
