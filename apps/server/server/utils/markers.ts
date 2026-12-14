import iconNodesData from 'lucide-static/icon-nodes.json' with { type: 'json' };
import sharp from 'sharp';

import type { MarkerAnchor, MarkerSize, ParsedMarker } from './validation';

type LucideNode = [tag: string, attrs: Record<string, string>];

const LUCIDE_ICONS = iconNodesData as unknown as Record<string, LucideNode[]>;

const ICON_NAME_PATTERN = /^[a-z0-9-]+$/;

// Teardrop aspect ratio is 36:46 (w:h)
const PIN_DIMENSIONS: Record<
  Exclude<MarkerSize, 'xs' | 'dot'>,
  { width: number; height: number }
> = {
  sm: { width: 19, height: 24 },
  md: { width: 25, height: 32 },
  lg: { width: 34, height: 44 },
};

// Circular badge dimensions (square canvas)
const CIRCLE_DIMENSIONS: Record<Exclude<MarkerSize, 'xs' | 'dot'>, number> = {
  sm: 22,
  md: 28,
  lg: 36,
};

// Bare icon/label dimensions (square canvas, 24x24 icon + 2px margin each side)
const BARE_DIMENSIONS: Record<Exclude<MarkerSize, 'xs' | 'dot'>, number> = {
  sm: 20,
  md: 26,
  lg: 34,
};

// 12px circle + subtle 2px shadow/padding margin -> 14px canvas
const DOT_DIMENSION = 14;
const MAX_RASTER_CACHE_SIZE = 512;

export interface RasterizedMarkerImage {
  id: string;
  data: Buffer;
  width: number;
  height: number;
  pixelRatio: 1 | 2;
}

const rasterCache = new Map<string, RasterizedMarkerImage>();

export function isValidLucideIcon(name: string): boolean {
  return ICON_NAME_PATTERN.test(name) && Object.hasOwn(LUCIDE_ICONS, name);
}

export function isDotMarker(size: MarkerSize): boolean {
  return size === 'xs' || size === 'dot';
}

export function getMarkerAnchor(marker: ParsedMarker): MarkerAnchor {
  if (marker.anchor) {
    return marker.anchor;
  }
  return !isDotMarker(marker.size) && marker.shape === 'pin' ? 'bottom' : 'center';
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getContrastingColor(hexColor: string): string {
  const hex = hexColor.replace(/^#/, '');
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.65 ? '#111827' : '#ffffff';
}

function renderLucideInnerSvg(iconName: string): string {
  const nodes = LUCIDE_ICONS[iconName];
  if (!nodes) {
    return '';
  }

  return nodes
    .map(([tag, attrs]) => {
      const attrString = Object.entries(attrs)
        .map(([key, val]) => `${key}="${escapeXml(String(val))}"`)
        .join(' ');
      return `<${tag} ${attrString} />`;
    })
    .join('');
}

export function getMarkerImageId(marker: ParsedMarker, ratio: 1 | 2): string {
  const dot = isDotMarker(marker.size);
  const shapeKey = dot ? 'dot' : marker.shape;
  const sizeKey = dot ? 'dot' : marker.size;
  const colorKey = marker.color.replace(/^#/, '').toLowerCase();
  const fgKey = !dot && marker.fg ? `-fg-${marker.fg.replace(/^#/, '').toLowerCase()}` : '';
  const contentKey = dot
    ? 'dot'
    : marker.icon
      ? `i-${marker.icon}`
      : marker.label
        ? `l-${marker.label}`
        : 'plain';
  return `oms-m-${shapeKey}-${sizeKey}-${colorKey}${fgKey}-${contentKey}-r${ratio}`;
}

export function buildMarkerSvg(marker: ParsedMarker, ratio: 1 | 2): string {
  if (isDotMarker(marker.size)) {
    const px = DOT_DIMENSION * ratio;
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 14 14">`,
      `<circle cx="7" cy="7.5" r="5.5" fill="#000000" fill-opacity="0.22"/>`,
      `<circle cx="7" cy="7" r="4.8" fill="${marker.color}" stroke="#ffffff" stroke-width="1.8"/>`,
      `</svg>`,
    ].join('');
  }

  const sizeKey = marker.size as Exclude<MarkerSize, 'xs' | 'dot'>;

  if (marker.shape === 'none') {
    const px = BARE_DIMENSIONS[sizeKey] * ratio;
    const ink = marker.fg ?? marker.color;

    if (marker.icon) {
      const paths = renderLucideInnerSvg(marker.icon);
      return [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 28 28">`,
        `<g transform="translate(2, 2.8)" fill="none" stroke="#000000" stroke-opacity="0.22" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`,
        `<g transform="translate(2, 2)" fill="none" stroke="${ink}" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`,
        `</svg>`,
      ].join('');
    }

    const label = marker.label ?? '';
    const escaped = escapeXml(label);
    const fontSize = label.length === 1 ? 16 : 13;
    const textY = label.length === 1 ? 19.5 : 18.8;
    const halo = getContrastingColor(ink);
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 28 28">`,
      `<text x="14" y="${textY}" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="700" stroke="${halo}" stroke-opacity="0.85" stroke-width="3" stroke-linejoin="round" fill="none">${escaped}</text>`,
      `<text x="14" y="${textY}" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="700" fill="${ink}">${escaped}</text>`,
      `</svg>`,
    ].join('');
  }

  const fg = marker.fg ?? getContrastingColor(marker.color);

  if (marker.shape === 'circle') {
    const px = CIRCLE_DIMENSIONS[sizeKey] * ratio;
    let inner = '';
    if (marker.icon) {
      const paths = renderLucideInnerSvg(marker.icon);
      inner = `<g transform="translate(9.84, 9.84) scale(0.68)" fill="none" stroke="${fg}" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`;
    } else if (marker.label) {
      const fontSize = marker.label.length === 1 ? 13.5 : 11;
      const textY = marker.label.length === 1 ? 22.8 : 22;
      inner = `<text x="18" y="${textY}" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="700" fill="${fg}">${escapeXml(marker.label)}</text>`;
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 36 36">`,
      `<circle cx="18" cy="19" r="14.8" fill="#000000" fill-opacity="0.22"/>`,
      `<circle cx="18" cy="18" r="14.5" fill="${marker.color}" stroke="#ffffff" stroke-width="2"/>`,
      inner,
      `</svg>`,
    ].join('');
  }

  const dims = PIN_DIMENSIONS[sizeKey];
  const pxWidth = dims.width * ratio;
  const pxHeight = dims.height * ratio;

  let inner: string;
  if (marker.icon) {
    const paths = renderLucideInnerSvg(marker.icon);
    inner = `<g transform="translate(10.2, 9.2) scale(0.65)" fill="none" stroke="${fg}" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`;
  } else if (marker.label) {
    const fontSize = marker.label.length === 1 ? 13.5 : 11;
    const textY = marker.label.length === 1 ? 21.8 : 21;
    inner = `<text x="18" y="${textY}" text-anchor="middle" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="700" fill="${fg}">${escapeXml(marker.label)}</text>`;
  } else {
    inner = `<circle cx="18" cy="17" r="5" fill="${fg}" fill-opacity="0.92"/>`;
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pxWidth}" height="${pxHeight}" viewBox="0 0 36 46">`,
    `<ellipse cx="18" cy="43.4" rx="6" ry="2" fill="#000000" fill-opacity="0.22"/>`,
    `<path d="M18 2.5 C9.992 2.5 3.5 8.992 3.5 17 C3.5 27.2 18 42.5 18 42.5 C18 42.5 32.5 27.2 32.5 17 C32.5 8.992 26.008 2.5 18 2.5 Z" fill="${marker.color}" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>`,
    inner,
    `</svg>`,
  ].join('');
}

async function getOrRasterizeMarker(
  id: string,
  marker: ParsedMarker,
  ratio: 1 | 2,
): Promise<RasterizedMarkerImage> {
  const cached = rasterCache.get(id);
  if (cached) {
    // Refresh LRU order
    rasterCache.delete(id);
    rasterCache.set(id, cached);
    return cached;
  }

  const svg = buildMarkerSvg(marker, ratio);
  const { data, info } = await sharp(Buffer.from(svg, 'utf8'))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const entry: RasterizedMarkerImage = {
    id,
    data,
    width: info.width,
    height: info.height,
    pixelRatio: ratio,
  };

  if (rasterCache.size >= MAX_RASTER_CACHE_SIZE) {
    const oldestKey = rasterCache.keys().next().value;
    if (oldestKey !== undefined) {
      rasterCache.delete(oldestKey);
    }
  }
  rasterCache.set(id, entry);

  return entry;
}

export async function rasterizeMarkerImages(
  markers: readonly ParsedMarker[],
  ratio: 1 | 2,
): Promise<RasterizedMarkerImage[]> {
  const unique = new Map<string, ParsedMarker>();

  for (const marker of markers) {
    const id = getMarkerImageId(marker, ratio);
    if (!unique.has(id)) {
      unique.set(id, marker);
    }
  }

  return Promise.all(
    Array.from(unique.entries()).map(([id, marker]) => getOrRasterizeMarker(id, marker, ratio)),
  );
}

export function buildMarkersGeoJson(markers: readonly ParsedMarker[], ratio: 1 | 2) {
  return {
    type: 'FeatureCollection' as const,
    features: markers.map((marker) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'Point' as const,
        coordinates: [marker.lon, marker.lat],
      },
      properties: {
        icon: getMarkerImageId(marker, ratio),
        anchor: getMarkerAnchor(marker),
      },
    })),
  };
}
