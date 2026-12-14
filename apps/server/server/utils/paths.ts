import type { ParsedPath } from './validation';

const MAX_LAT = 85.0511;

export const MAX_PATH_VERTICES = 10_000;

/**
 * Decode a Google Encoded Polyline (precision 1e5, lat/lng order)
 * into [lon, lat] coordinate pairs for MapLibre / GeoJSON.
 */
export function decodePolyline(
  encoded: string,
  maxVertices = MAX_PATH_VERTICES,
): [number, number][] {
  if (!encoded) {
    throw new Error('Encoded polyline must not be empty');
  }

  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    if (coords.length >= maxVertices) {
      throw new Error(`Encoded polyline exceeds maximum of ${maxVertices} vertices`);
    }

    let shift = 0;
    let result = 0;
    let byte: number;

    do {
      if (index >= encoded.length) {
        throw new Error('Truncated encoded polyline while reading latitude');
      }
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) {
        throw new Error('Invalid character in encoded polyline');
      }
      result |= (byte & 0x1f) << shift;
      shift += 5;
      if (shift > 35) {
        throw new Error('Overflow while decoding encoded polyline latitude');
      }
    } while (byte >= 0x20);

    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;

    do {
      if (index >= encoded.length) {
        throw new Error('Truncated encoded polyline while reading longitude');
      }
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) {
        throw new Error('Invalid character in encoded polyline');
      }
      result |= (byte & 0x1f) << shift;
      shift += 5;
      if (shift > 35) {
        throw new Error('Overflow while decoding encoded polyline longitude');
      }
    } while (byte >= 0x20);

    const dLon = result & 1 ? ~(result >> 1) : result >> 1;
    lon += dLon;

    const decodedLat = lat / 1e5;
    const decodedLon = lon / 1e5;

    if (
      !Number.isFinite(decodedLon) ||
      !Number.isFinite(decodedLat) ||
      decodedLon < -180 ||
      decodedLon > 180 ||
      decodedLat < -MAX_LAT ||
      decodedLat > MAX_LAT
    ) {
      throw new Error(
        `Decoded polyline coordinate [${decodedLon}, ${decodedLat}] is out of valid bounds`,
      );
    }

    coords.push([decodedLon, decodedLat]);
  }

  return coords;
}

function closeRingIfNeeded(coords: readonly [number, number][]): [number, number][] {
  const first = coords[0]!;
  const last = coords.at(-1)!;
  return first[0] === last[0] && first[1] === last[1] ? [...coords] : [...coords, first];
}

export function buildPathsLineGeoJson(paths: readonly ParsedPath[]) {
  return {
    type: 'FeatureCollection' as const,
    features: paths.map((path) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'LineString' as const,
        coordinates:
          path.fill !== undefined && path.coordinates.length >= 3
            ? closeRingIfNeeded(path.coordinates)
            : path.coordinates,
      },
      properties: {
        stroke: path.stroke,
        strokeOpacity: path.strokeOpacity,
        width: path.width,
      },
    })),
  };
}

export function buildPathsFillGeoJson(paths: readonly ParsedPath[]) {
  const features = paths
    .filter((path) => path.fill !== undefined && path.coordinates.length >= 3)
    .map((path) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'Polygon' as const,
        coordinates: [closeRingIfNeeded(path.coordinates)],
      },
      properties: {
        fill: path.fill!,
        fillOpacity: path.fillOpacity ?? 1,
      },
    }));

  return {
    type: 'FeatureCollection' as const,
    features,
  };
}
