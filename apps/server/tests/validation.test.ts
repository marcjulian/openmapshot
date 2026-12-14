import { describe, expect, it } from 'vitest';

import { getMarkerAnchor } from '../server/utils/markers';
import {
  ALLOWED_STYLES,
  ATTRIBUTION_POSITIONS,
  createStaticMapParamsSchema,
  createStaticMapPostBodySchema,
  createStaticMapQuerySchema,
  staticMapParamsSchema,
  staticMapPostBodySchema,
  staticMapQuerySchema,
} from '../server/utils/validation';

describe('staticMapParamsSchema', () => {
  it.each(ALLOWED_STYLES)('accepts valid style %s', (style) => {
    const result = staticMapParamsSchema.safeParse({
      style,
      position: '9.9937,53.5511,13',
      size: '800x500.png',
    });

    expect(result).toEqual({
      success: true,
      data: {
        style,
        position: { mode: 'center', lon: 9.9937, lat: 53.5511, zoom: 13, bearing: 0, pitch: 0 },
        size: { width: 800, height: 500, ratio: 1, format: 'png' },
      },
    });
  });

  it('parses optional bearing, pitch, @2x retina ratio, jpg alias, and webp/jpeg/avif formats', () => {
    const webp = staticMapParamsSchema.safeParse({
      style: 'bright',
      position: '-73.9857,40.7484,13.5,45,30',
      size: '600x400@2x.webp',
    });

    expect(webp).toEqual({
      success: true,
      data: {
        style: 'bright',
        position: {
          mode: 'center',
          lon: -73.9857,
          lat: 40.7484,
          zoom: 13.5,
          bearing: 45,
          pitch: 30,
        },
        size: { width: 600, height: 400, ratio: 2, format: 'webp' },
      },
    });

    const jpg = staticMapParamsSchema.safeParse({
      style: 'dark',
      position: '0,0,0',
      size: '64x2048.jpg',
    });

    expect(jpg).toEqual({
      success: true,
      data: {
        style: 'dark',
        position: { mode: 'center', lon: 0, lat: 0, zoom: 0, bearing: 0, pitch: 0 },
        size: { width: 64, height: 2048, ratio: 1, format: 'jpeg' },
      },
    });

    const avif = staticMapParamsSchema.safeParse({
      style: 'fiord',
      position: '9.9937,53.5511,13',
      size: '400x250@2x.avif',
    });

    expect(avif).toEqual({
      success: true,
      data: {
        style: 'fiord',
        position: { mode: 'center', lon: 9.9937, lat: 53.5511, zoom: 13, bearing: 0, pitch: 0 },
        size: { width: 400, height: 250, ratio: 2, format: 'avif' },
      },
    });
  });

  it('parses bbox (4 numbers) and auto position modes', () => {
    expect(
      staticMapParamsSchema.safeParse({
        style: 'liberty',
        position: '9.85,53.48,10.12,53.62',
        size: '800x500.png',
      }),
    ).toEqual({
      success: true,
      data: {
        style: 'liberty',
        position: { mode: 'bbox', minLon: 9.85, minLat: 53.48, maxLon: 10.12, maxLat: 53.62 },
        size: { width: 800, height: 500, ratio: 1, format: 'png' },
      },
    });

    expect(
      staticMapParamsSchema.safeParse({
        style: 'positron',
        position: 'auto',
        size: '800x500.png',
      }),
    ).toEqual({
      success: true,
      data: {
        style: 'positron',
        position: { mode: 'auto' },
        size: { width: 800, height: 500, ratio: 1, format: 'png' },
      },
    });
  });

  it('rejects invalid bbox ordering (min >= max)', () => {
    const inverted = staticMapParamsSchema.safeParse({
      style: 'liberty',
      position: '10.12,53.62,9.85,53.48',
      size: '800x500.png',
    });

    expect(inverted).toMatchObject({ success: false });
    const fields = inverted.success
      ? []
      : inverted.error.issues.map((issue) => issue.path.join('.'));
    expect(fields).toEqual(expect.arrayContaining(['position.minLon', 'position.minLat']));
  });

  it('swaps lat and lon for center and bbox when latlng is true', () => {
    const schema = createStaticMapParamsSchema({ latlng: true });
    expect(
      schema.safeParse({
        style: 'liberty',
        position: '53.5511,9.9937,13',
        size: '800x500.png',
      }),
    ).toEqual({
      success: true,
      data: {
        style: 'liberty',
        position: { mode: 'center', lon: 9.9937, lat: 53.5511, zoom: 13, bearing: 0, pitch: 0 },
        size: { width: 800, height: 500, ratio: 1, format: 'png' },
      },
    });

    expect(
      schema.safeParse({
        style: 'liberty',
        position: '53.48,9.85,53.62,10.12',
        size: '800x500.png',
      }),
    ).toEqual({
      success: true,
      data: {
        style: 'liberty',
        position: { mode: 'bbox', minLon: 9.85, minLat: 53.48, maxLon: 10.12, maxLat: 53.62 },
        size: { width: 800, height: 500, ratio: 1, format: 'png' },
      },
    });

    const invalidLat = schema.safeParse({
      style: 'liberty',
      position: '95,10,13',
      size: '800x500.png',
    });
    expect(invalidLat).toMatchObject({ success: false });
  });

  it('respects custom maxDimension option', () => {
    const schema = createStaticMapParamsSchema({ maxDimension: 4096 });
    expect(
      schema.safeParse({
        style: 'liberty',
        position: '9.9937,53.5511,13',
        size: '3000x2500.png',
      }),
    ).toMatchObject({ success: true });
  });

  it('rejects unsupported styles, out-of-range coordinates, and invalid sizes', () => {
    const result = staticMapParamsSchema.safeParse({
      style: 'satellite',
      position: '181,-86,21,361,61',
      size: '32x3000.gif',
    });

    expect(result).toMatchObject({ success: false });
    const fields = result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
    expect(fields).toEqual(
      expect.arrayContaining([
        'style',
        'position.lon',
        'position.lat',
        'position.zoom',
        'position.bearing',
        'position.pitch',
        'size.width',
        'size.height',
        'size.format',
      ]),
    );
  });

  it('rejects malformed position and unsupported retina multiplier', () => {
    const result = staticMapParamsSchema.safeParse({
      style: 'liberty',
      position: '9.99,abc,13',
      size: '800x600@3x.png',
    });

    expect(result).toMatchObject({ success: false });
    const fields = result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
    expect(fields).toEqual(expect.arrayContaining(['position.lat', 'size']));
  });
});

describe('staticMapQuerySchema', () => {
  it('applies defaults when query params are omitted', () => {
    expect(staticMapQuerySchema.safeParse({})).toEqual({
      success: true,
      data: {
        latlng: false,
        attribution: 'bottomright',
        padding: { top: 40, right: 40, bottom: 40, left: 40 },
        markerColor: '#ef4444',
        markers: [],
        paths: [],
      },
    });
  });

  it('parses valid latlng, attribution, and padding values', () => {
    expect(
      staticMapQuerySchema.safeParse({
        latlng: 'true',
        attribution: 'false',
        padding: '20',
      }),
    ).toEqual({
      success: true,
      data: {
        latlng: true,
        attribution: false,
        padding: { top: 20, right: 20, bottom: 20, left: 20 },
        markerColor: '#ef4444',
        markers: [],
        paths: [],
      },
    });

    expect(staticMapQuerySchema.safeParse({ padding: '10,20,30,40' })).toEqual({
      success: true,
      data: {
        latlng: false,
        attribution: 'bottomright',
        padding: { top: 10, right: 20, bottom: 30, left: 40 },
        markerColor: '#ef4444',
        markers: [],
        paths: [],
      },
    });

    for (const pos of ATTRIBUTION_POSITIONS) {
      expect(staticMapQuerySchema.safeParse({ attribution: pos })).toEqual({
        success: true,
        data: {
          latlng: false,
          attribution: pos,
          padding: { top: 40, right: 40, bottom: 40, left: 40 },
          markerColor: '#ef4444',
          markers: [],
          paths: [],
        },
      });
    }
  });

  it('applies marker_color as fallback and allows per-marker color overrides', () => {
    expect(
      staticMapQuerySchema.safeParse({
        marker_color: '2563eb',
        marker: ['9.9937,53.5511', '9.9841,53.5413,color:orange,label:A'],
      }),
    ).toEqual({
      success: true,
      data: {
        latlng: false,
        attribution: 'bottomright',
        padding: { top: 40, right: 40, bottom: 40, left: 40 },
        markerColor: '#2563eb',
        markers: [
          { lon: 9.9937, lat: 53.5511, color: '#2563eb', size: 'md', shape: 'pin' },
          { lon: 9.9841, lat: 53.5413, color: '#f97316', size: 'md', shape: 'pin', label: 'A' },
        ],
        paths: [],
      },
    });

    const customDefaultSchema = createStaticMapQuerySchema({ defaultMarkerColor: '#16a34a' });
    expect(
      customDefaultSchema.safeParse({
        marker: ['9.9937,53.5511', '9.9841,53.5413,color:purple'],
      }),
    ).toEqual({
      success: true,
      data: {
        latlng: false,
        attribution: 'bottomright',
        padding: { top: 40, right: 40, bottom: 40, left: 40 },
        markerColor: '#16a34a',
        markers: [
          { lon: 9.9937, lat: 53.5511, color: '#16a34a', size: 'md', shape: 'pin' },
          { lon: 9.9841, lat: 53.5413, color: '#9333ea', size: 'md', shape: 'pin' },
        ],
        paths: [],
      },
    });
  });

  it('parses single and repeatable markers with defaults, hex/named colors, labels, sizes, and Lucide icons', () => {
    expect(
      staticMapQuerySchema.safeParse({
        marker: '10.367,53.437',
      }),
    ).toEqual({
      success: true,
      data: {
        latlng: false,
        attribution: 'bottomright',
        padding: { top: 40, right: 40, bottom: 40, left: 40 },
        markerColor: '#ef4444',
        markers: [{ lon: 10.367, lat: 53.437, color: '#ef4444', size: 'md', shape: 'pin' }],
        paths: [],
      },
    });

    expect(
      staticMapQuerySchema.safeParse({
        marker: [
          '10.367,53.437,color:2563eb,label:A,size:lg',
          '9.9937,53.5511,color:16a34a,icon:coffee',
          '9.9841,53.5413,color:orange,size:dot,label:X',
        ],
      }),
    ).toEqual({
      success: true,
      data: {
        latlng: false,
        attribution: 'bottomright',
        padding: { top: 40, right: 40, bottom: 40, left: 40 },
        markerColor: '#ef4444',
        markers: [
          { lon: 10.367, lat: 53.437, color: '#2563eb', size: 'lg', shape: 'pin', label: 'A' },
          { lon: 9.9937, lat: 53.5511, color: '#16a34a', size: 'md', shape: 'pin', icon: 'coffee' },
          { lon: 9.9841, lat: 53.5413, color: '#f97316', size: 'dot', shape: 'pin' },
        ],
        paths: [],
      },
    });
  });

  it('swaps marker coordinates when latlng=true', () => {
    expect(
      staticMapQuerySchema.safeParse({
        latlng: 'true',
        marker: '53.5511,9.9937,color:blue,icon:shopping-bag',
      }),
    ).toEqual({
      success: true,
      data: {
        latlng: true,
        attribution: 'bottomright',
        padding: { top: 40, right: 40, bottom: 40, left: 40 },
        markerColor: '#ef4444',
        markers: [
          {
            lon: 9.9937,
            lat: 53.5511,
            color: '#2563eb',
            size: 'md',
            shape: 'pin',
            icon: 'shopping-bag',
          },
        ],
        paths: [],
      },
    });
  });

  it('parses marker shape (pin, circle, none) and fg foreground color overrides', () => {
    expect(
      staticMapQuerySchema.safeParse({
        marker: [
          '9.9924,53.5503,color:111827,fg:facc15,size:lg,icon:landmark',
          '9.9978,53.5446,shape:circle,color:white,fg:2563eb,icon:coffee',
          '9.9841,53.5413,shape:none,color:e11d48,size:lg,icon:heart,anchor:bottom',
          '9.9699,53.5459,shape:none,label:HH,color:green,anchor:center',
        ],
      }),
    ).toEqual({
      success: true,
      data: {
        latlng: false,
        attribution: 'bottomright',
        padding: { top: 40, right: 40, bottom: 40, left: 40 },
        markerColor: '#ef4444',
        markers: [
          {
            lon: 9.9924,
            lat: 53.5503,
            color: '#111827',
            fg: '#facc15',
            size: 'lg',
            shape: 'pin',
            icon: 'landmark',
          },
          {
            lon: 9.9978,
            lat: 53.5446,
            color: '#ffffff',
            fg: '#2563eb',
            size: 'md',
            shape: 'circle',
            icon: 'coffee',
          },
          {
            lon: 9.9841,
            lat: 53.5413,
            color: '#e11d48',
            size: 'lg',
            shape: 'none',
            anchor: 'bottom',
            icon: 'heart',
          },
          {
            lon: 9.9699,
            lat: 53.5459,
            color: '#16a34a',
            size: 'md',
            shape: 'none',
            anchor: 'center',
            label: 'HH',
          },
        ],
        paths: [],
      },
    });
  });

  it('rejects invalid marker syntax, colors, marker_color, icons, conflicting label+icon, and >50 markers', () => {
    expect(staticMapQuerySchema.safeParse({ marker_color: '#2563eb' })).toMatchObject({
      success: false,
    });
    expect(staticMapQuerySchema.safeParse({ marker_color: 'magenta' })).toMatchObject({
      success: false,
    });
    expect(staticMapQuerySchema.safeParse({ marker: '9.99' })).toMatchObject({ success: false });
    expect(staticMapQuerySchema.safeParse({ marker: '9.99,53.55,color:#ef4444' })).toMatchObject({
      success: false,
    });
    expect(staticMapQuerySchema.safeParse({ marker: '9.99,53.55,color:magenta' })).toMatchObject({
      success: false,
    });
    expect(
      staticMapQuerySchema.safeParse({ marker: '9.99,53.55,icon:../etc/passwd' }),
    ).toMatchObject({ success: false });
    expect(
      staticMapQuerySchema.safeParse({ marker: '9.99,53.55,icon:not-a-real-lucide-icon' }),
    ).toMatchObject({ success: false });
    expect(
      staticMapQuerySchema.safeParse({ marker: '9.99,53.55,label:A,icon:coffee' }),
    ).toMatchObject({ success: false });
    expect(staticMapQuerySchema.safeParse({ marker: '9.99,53.55,label:ABC' })).toMatchObject({
      success: false,
    });
    expect(staticMapQuerySchema.safeParse({ marker: '9.99,53.55,size:xl' })).toMatchObject({
      success: false,
    });
    expect(staticMapQuerySchema.safeParse({ marker: '9.99,53.55,shape:square' })).toMatchObject({
      success: false,
    });
    expect(staticMapQuerySchema.safeParse({ marker: '9.99,53.55,shape:none' })).toMatchObject({
      success: false,
    });
    expect(
      staticMapQuerySchema.safeParse({ marker: '9.99,53.55,shape:none,size:dot,icon:coffee' }),
    ).toMatchObject({
      success: false,
    });
    expect(staticMapQuerySchema.safeParse({ marker: '9.99,53.55,fg:#ffffff' })).toMatchObject({
      success: false,
    });
    expect(staticMapQuerySchema.safeParse({ marker: '9.99,53.55,anchor:top' })).toMatchObject({
      success: false,
    });
    expect(
      staticMapQuerySchema.safeParse({
        marker: Array.from({ length: 51 }, () => '9.99,53.55'),
      }),
    ).toMatchObject({ success: false });
  });

  it('rejects invalid latlng, attribution, and padding values', () => {
    expect(staticMapQuerySchema.safeParse({ latlng: 'yes' })).toMatchObject({ success: false });
    expect(staticMapQuerySchema.safeParse({ attribution: 'center' })).toMatchObject({
      success: false,
    });
    expect(staticMapQuerySchema.safeParse({ padding: '-5' })).toMatchObject({ success: false });
    expect(staticMapQuerySchema.safeParse({ padding: '10,20' })).toMatchObject({ success: false });
    expect(staticMapQuerySchema.safeParse({ padding: '10,abc,30,40' })).toMatchObject({
      success: false,
    });
  });
});

describe('staticMapPostBodySchema', () => {
  it('parses center, bbox (object & tuple), and auto POST bodies with defaults', () => {
    expect(
      staticMapPostBodySchema.safeParse({
        position: { lon: 9.9937, lat: 53.5511, zoom: 13 },
      }),
    ).toEqual({
      success: true,
      data: {
        style: 'liberty',
        position: { mode: 'center', lon: 9.9937, lat: 53.5511, zoom: 13, bearing: 0, pitch: 0 },
        size: { width: 800, height: 600, ratio: 1, format: 'png' },
        attribution: 'bottomright',
        padding: { top: 40, right: 40, bottom: 40, left: 40 },
        markerColor: '#ef4444',
        markers: [],
        paths: [],
      },
    });

    expect(
      staticMapPostBodySchema.safeParse({
        style: 'dark',
        position: [9.85, 53.48, 10.12, 53.62],
        width: 1200,
        height: 630,
        ratio: 2,
        format: 'jpg',
        attribution: false,
        padding: [10, 20, 30, 40],
      }),
    ).toEqual({
      success: true,
      data: {
        style: 'dark',
        position: { mode: 'bbox', minLon: 9.85, minLat: 53.48, maxLon: 10.12, maxLat: 53.62 },
        size: { width: 1200, height: 630, ratio: 2, format: 'jpeg' },
        attribution: false,
        padding: { top: 10, right: 20, bottom: 30, left: 40 },
        markerColor: '#ef4444',
        markers: [],
        paths: [],
      },
    });
  });

  it('parses markers (with optional # hex) and paths in POST body', () => {
    const result = staticMapPostBodySchema.safeParse({
      position: 'auto',
      markerColor: '#e11d48',
      markers: [
        { lon: 9.9924, lat: 53.5503, icon: 'landmark', fg: '#facc15', size: 'lg' },
        {
          lon: 9.9841,
          lat: 53.5413,
          shape: 'none',
          color: '2563eb',
          icon: 'heart',
          anchor: 'bottom',
        },
      ],
      paths: [
        {
          coordinates: [
            [9.97, 53.545],
            [9.99, 53.55],
          ],
          stroke: '#2563eb',
          width: 4,
        },
      ],
    });

    expect(result).toEqual({
      success: true,
      data: {
        style: 'liberty',
        position: { mode: 'auto' },
        size: { width: 800, height: 600, ratio: 1, format: 'png' },
        attribution: 'bottomright',
        padding: { top: 40, right: 40, bottom: 40, left: 40 },
        markerColor: '#e11d48',
        markers: [
          {
            lon: 9.9924,
            lat: 53.5503,
            color: '#e11d48',
            fg: '#facc15',
            size: 'lg',
            shape: 'pin',
            icon: 'landmark',
          },
          {
            lon: 9.9841,
            lat: 53.5413,
            color: '#2563eb',
            size: 'md',
            shape: 'none',
            anchor: 'bottom',
            icon: 'heart',
          },
        ],
        paths: [
          {
            coordinates: [
              [9.97, 53.545],
              [9.99, 53.55],
            ],
            stroke: '#2563eb',
            strokeOpacity: 1,
            width: 4,
          },
        ],
      },
    });
  });

  it('rejects invalid POST payloads, conflicting path fields, invalid shape:none, and oversized dimensions', () => {
    const schema = createStaticMapPostBodySchema({ maxDimension: 1024 });
    expect(schema.safeParse({ position: 'auto', width: 2048 })).toMatchObject({ success: false });
    expect(
      staticMapPostBodySchema.safeParse({
        position: 'auto',
        markers: [{ lon: 9.99, lat: 53.55, shape: 'none' }],
      }),
    ).toMatchObject({ success: false });
    expect(
      staticMapPostBodySchema.safeParse({
        position: 'auto',
        paths: [
          {
            coordinates: [
              [9.99, 53.55],
              [10.0, 53.56],
            ],
            encoded: '_p~iF~ps|U',
          },
        ],
      }),
    ).toMatchObject({ success: false });
  });
});

describe('getMarkerAnchor', () => {
  it('derives defaults by shape/dot and respects explicit anchor overrides', () => {
    expect(
      getMarkerAnchor({ lon: 9.99, lat: 53.55, color: '#ef4444', size: 'md', shape: 'pin' }),
    ).toBe('bottom');
    expect(
      getMarkerAnchor({ lon: 9.99, lat: 53.55, color: '#ef4444', size: 'dot', shape: 'pin' }),
    ).toBe('center');
    expect(
      getMarkerAnchor({ lon: 9.99, lat: 53.55, color: '#ef4444', size: 'md', shape: 'circle' }),
    ).toBe('center');
    expect(
      getMarkerAnchor({
        lon: 9.99,
        lat: 53.55,
        color: '#ef4444',
        size: 'md',
        shape: 'none',
        icon: 'map-pin',
      }),
    ).toBe('center');
    expect(
      getMarkerAnchor({
        lon: 9.99,
        lat: 53.55,
        color: '#ef4444',
        size: 'md',
        shape: 'none',
        icon: 'map-pin',
        anchor: 'bottom',
      }),
    ).toBe('bottom');
    expect(
      getMarkerAnchor({
        lon: 9.99,
        lat: 53.55,
        color: '#ef4444',
        size: 'md',
        shape: 'pin',
        anchor: 'center',
      }),
    ).toBe('center');
  });
});
