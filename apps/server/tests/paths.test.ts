import { describe, expect, it } from 'vitest';

import {
  buildPathsFillGeoJson,
  buildPathsLineGeoJson,
  decodePolyline,
} from '../server/utils/paths';
import { createStaticMapQuerySchema, staticMapQuerySchema } from '../server/utils/validation';

describe('decodePolyline', () => {
  it('decodes Google reference polyline containing "|" character into [lon, lat] pairs', () => {
    // Google Polyline Algorithm reference example:
    // (38.5, -120.2), (40.7, -120.95), (43.252, -126.453)
    const coords = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(coords).toHaveLength(3);
    expect(coords[0]![0]).toBeCloseTo(-120.2, 5);
    expect(coords[0]![1]).toBeCloseTo(38.5, 5);
    expect(coords[1]![0]).toBeCloseTo(-120.95, 5);
    expect(coords[1]![1]).toBeCloseTo(40.7, 5);
    expect(coords[2]![0]).toBeCloseTo(-126.453, 5);
    expect(coords[2]![1]).toBeCloseTo(43.252, 5);
  });

  it('rejects empty, truncated, or out-of-range polylines', () => {
    expect(() => decodePolyline('')).toThrow(/empty/);
    expect(() => decodePolyline('_p~i')).toThrow(/Truncated/);
    expect(() => decodePolyline('!!!')).toThrow(/Invalid character/);
  });

  it('enforces maxVertices limit', () => {
    expect(() => decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 2)).toThrow(/exceeds maximum/);
  });
});

describe('GeoJSON path builders', () => {
  it('builds LineString and closed Polygon GeoJSON features', () => {
    const paths = [
      {
        coordinates: [[9.99, 53.55] as [number, number], [10.0, 53.56] as [number, number]],
        stroke: '#2563eb',
        strokeOpacity: 1,
        width: 4,
      },
      {
        coordinates: [
          [9.99, 53.55] as [number, number],
          [10.0, 53.55] as [number, number],
          [10.0, 53.56] as [number, number],
        ],
        stroke: '#16a34a',
        strokeOpacity: 0.8,
        width: 2,
        fill: '#16a34a',
        fillOpacity: 0.2,
      },
    ];

    const lines = buildPathsLineGeoJson(paths);
    expect(lines.features).toHaveLength(2);
    expect(lines.features[0]?.properties).toEqual({
      stroke: '#2563eb',
      strokeOpacity: 1,
      width: 4,
    });
    // Filled polygon path also closes its LineString border ring
    expect(lines.features[1]?.geometry.coordinates).toHaveLength(4);
    expect(lines.features[1]?.geometry.coordinates[0]).toEqual(
      lines.features[1]?.geometry.coordinates[3],
    );

    const fills = buildPathsFillGeoJson(paths);
    expect(fills.features).toHaveLength(1);
    const ring = fills.features[0]?.geometry.coordinates[0];
    expect(ring).toHaveLength(4);
    expect(ring?.[0]).toEqual(ring?.[3]);
    expect(fills.features[0]?.properties).toEqual({ fill: '#16a34a', fillOpacity: 0.2 });
  });
});

describe('path query validation', () => {
  it('parses raw coordinates, options, alpha hex colors, and enc: polylines containing "|"', () => {
    const res = staticMapQuerySchema.safeParse({
      path: [
        'stroke:2563eb|width:4|9.99,53.55|10.00,53.56|10.01,53.55',
        'stroke:ef4444cc|width:2.5|fill:ef444433|enc:_p~iF~ps|U_ulLnnqC_mqNvxq`@',
      ],
    });

    expect(res.success).toBe(true);
    const paths = res.success ? res.data.paths : [];
    expect(paths).toHaveLength(2);
    expect(paths[0]).toEqual({
      coordinates: [
        [9.99, 53.55],
        [10, 53.56],
        [10.01, 53.55],
      ],
      stroke: '#2563eb',
      strokeOpacity: 1,
      width: 4,
    });
    expect(paths[1]?.stroke).toBe('#ef4444');
    expect(paths[1]?.strokeOpacity).toBeCloseTo(0xcc / 255, 3);
    expect(paths[1]?.fill).toBe('#ef4444');
    expect(paths[1]?.fillOpacity).toBeCloseTo(0x33 / 255, 3);
    expect(paths[1]?.width).toBe(2.5);
    expect(paths[1]?.coordinates).toHaveLength(3);
    expect(paths[1]?.coordinates[0]?.[0]).toBeCloseTo(-120.2, 5);
  });

  it('respects latlng=true for raw path coordinates while keeping enc: as lat/lng', () => {
    const res = staticMapQuerySchema.safeParse({
      latlng: 'true',
      path: ['53.55,9.99|53.56,10.00', 'enc:_p~iF~ps|U_ulLnnqC'],
    });

    expect(res.success).toBe(true);
    const paths = res.success ? res.data.paths : [];
    expect(paths[0]?.coordinates).toEqual([
      [9.99, 53.55],
      [10, 53.56],
    ]);
    expect(paths[1]?.coordinates[0]?.[0]).toBeCloseTo(-120.2, 5);
    expect(paths[1]?.coordinates[0]?.[1]).toBeCloseTo(38.5, 5);
  });

  it('uses custom defaultPathColor when stroke is omitted and allows per-path stroke override', () => {
    const schema = createStaticMapQuerySchema({
      defaultPathColor: { color: '#f97316', opacity: 0.75 },
    });
    const res = schema.safeParse({
      path: ['9.99,53.55|10.0,53.56', 'stroke:green|9.99,53.55|10.0,53.56'],
    });

    expect(res.success).toBe(true);
    const paths = res.success ? res.data.paths : [];
    expect(paths[0]?.stroke).toBe('#f97316');
    expect(paths[0]?.strokeOpacity).toBe(0.75);
    expect(paths[1]?.stroke).toBe('#16a34a');
    expect(paths[1]?.strokeOpacity).toBe(1);
  });

  it('rejects invalid paths (too few vertices, invalid options, >20 paths)', () => {
    expect(staticMapQuerySchema.safeParse({ path: '9.99,53.55' })).toMatchObject({
      success: false,
    });
    expect(
      staticMapQuerySchema.safeParse({ path: 'stroke:#2563eb|9.99,53.55|10.0,53.56' }),
    ).toMatchObject({ success: false });
    expect(
      staticMapQuerySchema.safeParse({ path: 'width:25|9.99,53.55|10.0,53.56' }),
    ).toMatchObject({ success: false });
    expect(
      staticMapQuerySchema.safeParse({ path: 'unknown:1|9.99,53.55|10.0,53.56' }),
    ).toMatchObject({ success: false });
    expect(staticMapQuerySchema.safeParse({ path: 'enc:' })).toMatchObject({ success: false });
    expect(
      staticMapQuerySchema.safeParse({
        path: Array.from({ length: 21 }, () => '9.99,53.55|10.0,53.56'),
      }),
    ).toMatchObject({ success: false });
  });
});
