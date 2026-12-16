export interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Bounds {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

export interface CameraState {
  lon: number;
  lat: number;
  zoom: number;
  bearing: number;
  pitch: number;
}

export interface FitBoundsInput {
  bounds: Bounds;
  width: number;
  height: number;
  padding: Padding;
  singlePointZoom?: number;
}

const TILE_SIZE = 512;
const MAX_LAT = 85.0511;
const MIN_ZOOM = 0;
const MAX_ZOOM = 20;
const DEFAULT_SINGLE_POINT_ZOOM = 15;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function projectX(lon: number): number {
  return (lon + 180) / 360;
}

function projectY(lat: number): number {
  const clamped = clamp(lat, -MAX_LAT, MAX_LAT);
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

function unprojectLon(x: number): number {
  return x * 360 - 180;
}

function unprojectLat(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

export function computeBoundsFromPoints(
  points: readonly (readonly [number, number])[],
): Bounds | null {
  if (points.length === 0) {
    return null;
  }

  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  for (const [lon, lat] of points) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      throw new RangeError('Point coordinates must be finite numbers');
    }
    minLon = Math.min(minLon, lon);
    maxLon = Math.max(maxLon, lon);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }

  return { minLon, minLat, maxLon, maxLat };
}

export function fitBoundsToViewport({
  bounds,
  width,
  height,
  padding,
  singlePointZoom = DEFAULT_SINGLE_POINT_ZOOM,
}: FitBoundsInput): CameraState {
  if (
    !Number.isFinite(bounds.minLon) ||
    !Number.isFinite(bounds.minLat) ||
    !Number.isFinite(bounds.maxLon) ||
    !Number.isFinite(bounds.maxLat) ||
    bounds.minLon > bounds.maxLon ||
    bounds.minLat > bounds.maxLat
  ) {
    throw new RangeError('bounds must have finite coordinates with min <= max');
  }

  if (padding.top < 0 || padding.right < 0 || padding.bottom < 0 || padding.left < 0) {
    throw new RangeError('padding values must be non-negative finite numbers');
  }

  if (!Number.isFinite(singlePointZoom)) {
    throw new RangeError('singlePointZoom must be a finite number');
  }

  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;

  if (
    !Number.isFinite(innerWidth) ||
    !Number.isFinite(innerHeight) ||
    innerWidth <= 0 ||
    innerHeight <= 0
  ) {
    throw new RangeError(
      `padding (${padding.top},${padding.right},${padding.bottom},${padding.left}) exceeds image dimensions (${width}x${height})`,
    );
  }

  const xMin = projectX(bounds.minLon);
  const xMax = projectX(bounds.maxLon);
  const yMin = projectY(bounds.maxLat);
  const yMax = projectY(bounds.minLat);

  const dx = xMax - xMin;
  const dy = yMax - yMin;

  let zoom: number;
  if (dx === 0 && dy === 0) {
    zoom = clamp(singlePointZoom, MIN_ZOOM, MAX_ZOOM);
  } else {
    const zoomX = Math.log2(innerWidth / (TILE_SIZE * dx));
    const zoomY = Math.log2(innerHeight / (TILE_SIZE * dy));
    zoom = clamp(Math.min(zoomX, zoomY), MIN_ZOOM, MAX_ZOOM);
  }

  const worldSize = TILE_SIZE * 2 ** zoom;
  const midX = (xMin + xMax) / 2;
  const midY = (yMin + yMax) / 2;

  const offsetPxX = (padding.left - padding.right) / 2;
  const offsetPxY = (padding.top - padding.bottom) / 2;

  const centerX = midX - offsetPxX / worldSize;
  const centerY = clamp(midY - offsetPxY / worldSize, 0, 1);

  return {
    lon: clamp(unprojectLon(centerX), -180, 180),
    lat: clamp(unprojectLat(centerY), -MAX_LAT, MAX_LAT),
    zoom,
    bearing: 0,
    pitch: 0,
  };
}
