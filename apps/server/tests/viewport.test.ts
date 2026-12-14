import { describe, expect, it } from 'vitest';

import { computeBoundsFromPoints, fitBoundsToViewport } from '../server/utils/viewport';

describe('computeBoundsFromPoints', () => {
  it('returns null for empty point list', () => {
    expect(computeBoundsFromPoints([])).toBeNull();
  });

  it('computes min/max bounds across points', () => {
    expect(
      computeBoundsFromPoints([
        [9.9937, 53.5511],
        [9.85, 53.62],
        [10.12, 53.48],
      ]),
    ).toEqual({
      minLon: 9.85,
      minLat: 53.48,
      maxLon: 10.12,
      maxLat: 53.62,
    });
  });
});

describe('fitBoundsToViewport', () => {
  const hamburgBounds = {
    minLon: 9.85,
    minLat: 53.48,
    maxLon: 10.12,
    maxLat: 53.62,
  };

  it('centers Hamburg bounds and computes an appropriate fractional zoom', () => {
    const camera = fitBoundsToViewport({
      bounds: hamburgBounds,
      width: 800,
      height: 500,
      padding: { top: 40, right: 40, bottom: 40, left: 40 },
    });

    expect(camera.lon).toBeCloseTo(9.985, 3);
    expect(camera.lat).toBeGreaterThan(53.54);
    expect(camera.lat).toBeLessThan(53.56);
    expect(camera.zoom).toBeGreaterThan(9.5);
    expect(camera.zoom).toBeLessThan(12);
    expect(camera.bearing).toBe(0);
    expect(camera.pitch).toBe(0);
  });

  it('reduces zoom when padding increases', () => {
    const tight = fitBoundsToViewport({
      bounds: hamburgBounds,
      width: 800,
      height: 500,
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
    });
    const padded = fitBoundsToViewport({
      bounds: hamburgBounds,
      width: 800,
      height: 500,
      padding: { top: 100, right: 100, bottom: 100, left: 100 },
    });

    expect(padded.zoom).toBeLessThan(tight.zoom);
  });

  it('shifts camera center to account for asymmetric padding', () => {
    const symmetric = fitBoundsToViewport({
      bounds: hamburgBounds,
      width: 800,
      height: 500,
      padding: { top: 40, right: 40, bottom: 40, left: 40 },
    });
    const leftPadded = fitBoundsToViewport({
      bounds: hamburgBounds,
      width: 800,
      height: 500,
      padding: { top: 40, right: 0, bottom: 40, left: 200 },
    });

    // Extra padding on the left pushes the fitted box to the right,
    // which requires shifting the camera center west (smaller lon).
    expect(leftPadded.lon).toBeLessThan(symmetric.lon);
  });

  it('uses singlePointZoom fallback for zero-area bounds', () => {
    const camera = fitBoundsToViewport({
      bounds: { minLon: 9.9937, minLat: 53.5511, maxLon: 9.9937, maxLat: 53.5511 },
      width: 800,
      height: 500,
      padding: { top: 40, right: 40, bottom: 40, left: 40 },
    });

    expect(camera.lon).toBeCloseTo(9.9937, 4);
    expect(camera.lat).toBeCloseTo(53.5511, 4);
    expect(camera.zoom).toBe(15);
  });

  it('throws when padding meets or exceeds image dimensions', () => {
    expect(() =>
      fitBoundsToViewport({
        bounds: hamburgBounds,
        width: 200,
        height: 200,
        padding: { top: 100, right: 100, bottom: 100, left: 100 },
      }),
    ).toThrow(RangeError);
  });
});
