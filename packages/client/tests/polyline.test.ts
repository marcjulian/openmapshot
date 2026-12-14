import { describe, expect, it } from 'vitest';

import { encodePolyline, simplifyPath, type CoordinatePair } from '../src/polyline';

describe('encodePolyline', () => {
  it('matches the official Google Encoded Polyline reference output', () => {
    const encoded = encodePolyline([
      [-120.2, 38.5],
      [-120.95, 40.7],
      [-126.453, 43.252],
    ]);
    expect(encoded).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  });
});

describe('simplifyPath (iterative RDP)', () => {
  it('removes collinear intermediate vertices while preserving corners', () => {
    const line: CoordinatePair[] = [
      [0, 0],
      [1, 0.001],
      [2, 0],
      [3, 0.001],
      [4, 0],
      [4, 4],
    ];

    const simplified = simplifyPath(line, 0.01);
    expect(simplified).toEqual([
      [0, 0],
      [4, 0],
      [4, 4],
    ]);
  });

  it('handles very large GPS tracks iteratively without stack overflow', () => {
    const track: CoordinatePair[] = Array.from({ length: 20_000 }, (_, i) => [
      9.9 + i * 0.00001,
      53.5 + Math.sin(i / 500) * 0.01,
    ]);

    const simplified = simplifyPath(track, 0.0005);
    expect(simplified.length).toBeGreaterThan(2);
    expect(simplified.length).toBeLessThan(200);
    expect(simplified[0]).toEqual(track[0]);
    expect(simplified.at(-1)).toEqual(track.at(-1));
  });
});
