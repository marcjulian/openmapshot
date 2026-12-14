export const DEFAULT_MARKER_COLOR_HEX = '#ef4444';

export const NAMED_COLORS: Record<string, string> = {
  red: '#ef4444',
  blue: '#2563eb',
  green: '#16a34a',
  orange: '#f97316',
  purple: '#9333ea',
  black: '#111827',
  white: '#ffffff',
};

const HEX_COLOR_PATTERN = /^[0-9a-f]{6}$/i;

export function normalizeColor(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (Object.hasOwn(NAMED_COLORS, trimmed)) {
    return NAMED_COLORS[trimmed]!;
  }
  if (!HEX_COLOR_PATTERN.test(trimmed)) {
    return null;
  }
  return `#${trimmed}`;
}
