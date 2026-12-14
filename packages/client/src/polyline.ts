export type CoordinatePair = readonly [lon: number, lat: number];

function squaredSegmentDistance(
  point: CoordinatePair,
  start: CoordinatePair,
  end: CoordinatePair,
): number {
  let x = start[0];
  let y = start[1];
  let dx = end[0] - x;
  let dy = end[1] - y;

  if (dx !== 0 || dy !== 0) {
    const t = ((point[0] - x) * dx + (point[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = end[0];
      y = end[1];
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }

  dx = point[0] - x;
  dy = point[1] - y;
  return dx * dx + dy * dy;
}

/**
 * Iterative (stack-based) Ramer-Douglas-Peucker path simplification.
 * Safe for arbitrarily large GPS/GeoJSON tracks without call-stack overflow.
 */
export function simplifyPath(
  points: readonly CoordinatePair[],
  tolerance: number,
): CoordinatePair[] {
  if (points.length <= 2 || tolerance <= 0) {
    return [...points];
  }

  const sqTolerance = tolerance * tolerance;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: number[] = [0, points.length - 1];

  while (stack.length > 0) {
    const last = stack.pop()!;
    const first = stack.pop()!;

    let maxSqDist = 0;
    let index = -1;

    for (let i = first + 1; i < last; i++) {
      const sqDist = squaredSegmentDistance(points[i]!, points[first]!, points[last]!);
      if (sqDist > maxSqDist) {
        index = i;
        maxSqDist = sqDist;
      }
    }

    if (maxSqDist > sqTolerance && index !== -1) {
      keep[index] = 1;
      stack.push(first, index, index, last);
    }
  }

  const simplified: CoordinatePair[] = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i] === 1) {
      simplified.push(points[i]!);
    }
  }
  return simplified;
}

function encodeSignedValue(value: number): string {
  let encoded = value < 0 ? ~(value << 1) : value << 1;
  let output = '';

  while (encoded >= 0x20) {
    output += String.fromCharCode((0x20 | (encoded & 0x1f)) + 63);
    encoded >>= 5;
  }

  output += String.fromCharCode(encoded + 63);
  return output;
}

/**
 * Encode [lon, lat] coordinates into a Google Encoded Polyline string (precision 1e5, lat/lng order).
 */
export function encodePolyline(points: readonly CoordinatePair[]): string {
  let prevLat = 0;
  let prevLon = 0;
  let output = '';

  for (const [lon, lat] of points) {
    const latInt = Math.round(lat * 1e5);
    const lonInt = Math.round(lon * 1e5);
    output += encodeSignedValue(latInt - prevLat);
    output += encodeSignedValue(lonInt - prevLon);
    prevLat = latInt;
    prevLon = lonInt;
  }

  return output;
}
