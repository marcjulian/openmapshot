import sharp, { type Gravity, type OverlayOptions } from 'sharp';

import type { AttributionPosition } from './validation';

const GRAVITY_MAP: Record<AttributionPosition, Gravity> = {
  bottomright: 'southeast',
  bottomleft: 'southwest',
  topleft: 'northwest',
  topright: 'northeast',
};

const BASE_PILL_WIDTH = 166;
const BASE_PILL_HEIGHT = 18;
const BASE_MARGIN = 6;
const BASE_FONT_SIZE = 10;
const BASE_RADIUS = 3.5;
const MAX_BADGE_CACHE_SIZE = 32;

interface RasterizedBadge {
  data: Buffer;
  width: number;
  height: number;
}

const badgeCache = new Map<string, RasterizedBadge>();
const inFlightBadges = new Map<string, Promise<RasterizedBadge>>();

function buildAttributionSvg(scale: number): Buffer {
  const margin = Math.max(2, Math.round(BASE_MARGIN * scale));
  const pillWidth = Math.max(20, Math.round(BASE_PILL_WIDTH * scale));
  const pillHeight = Math.max(10, Math.round(BASE_PILL_HEIGHT * scale));
  const totalWidth = pillWidth + margin * 2;
  const totalHeight = pillHeight + margin * 2;
  const radius = (BASE_RADIUS * scale).toFixed(2);
  const fontSize = (BASE_FONT_SIZE * scale).toFixed(2);
  const textX = (totalWidth / 2).toFixed(2);
  const textY = (margin + pillHeight * 0.69).toFixed(2);

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${totalHeight}" viewBox="0 0 ${totalWidth} ${totalHeight}">`,
    `<rect x="${margin}" y="${margin}" width="${pillWidth}" height="${pillHeight}" rx="${radius}" ry="${radius}" fill="#ffffff" fill-opacity="0.78" stroke="#000000" stroke-opacity="0.1" stroke-width="${Math.max(1, Math.round(scale * 0.5))}"/>`,
    `<text x="${textX}" y="${textY}" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="500" fill="#1f2937">OpenFreeMap © OpenStreetMap</text>`,
    `</svg>`,
  ].join('');

  return Buffer.from(svg, 'utf8');
}

async function getOrRasterizeBadge(scale: number): Promise<RasterizedBadge> {
  const key = scale.toFixed(3);
  const cached = badgeCache.get(key);
  if (cached) {
    badgeCache.delete(key);
    badgeCache.set(key, cached);
    return cached;
  }

  const pending = inFlightBadges.get(key);
  if (pending) {
    return pending;
  }

  const promise = (async () => {
    try {
      const svg = buildAttributionSvg(scale);
      const { data, info } = await sharp(svg)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      const entry: RasterizedBadge = {
        data,
        width: info.width,
        height: info.height,
      };

      if (badgeCache.size >= MAX_BADGE_CACHE_SIZE) {
        const oldestKey = badgeCache.keys().next().value;
        badgeCache.delete(oldestKey!);
      }
      badgeCache.set(key, entry);
      return entry;
    } finally {
      inFlightBadges.delete(key);
    }
  })();

  inFlightBadges.set(key, promise);
  return promise;
}

export async function createAttributionOverlay(
  position: AttributionPosition,
  pixelWidth: number,
  pixelHeight: number,
  ratio: 1 | 2,
): Promise<OverlayOptions> {
  const defaultTotalWidth = (BASE_PILL_WIDTH + BASE_MARGIN * 2) * ratio;
  const defaultTotalHeight = (BASE_PILL_HEIGHT + BASE_MARGIN * 2) * ratio;

  const fitScale = Math.min(1, pixelWidth / defaultTotalWidth, pixelHeight / defaultTotalHeight);
  const effectiveScale = ratio * fitScale;
  const badge = await getOrRasterizeBadge(effectiveScale);

  return {
    input: badge.data,
    raw: {
      width: badge.width,
      height: badge.height,
      channels: 4,
    },
    gravity: GRAVITY_MAP[position],
  };
}
