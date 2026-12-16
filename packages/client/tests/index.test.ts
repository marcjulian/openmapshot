import { describe, expect, it } from 'vitest';

import {
  ATTRIBUTION_POSITIONS,
  IMAGE_FORMATS,
  MapStyle,
  automatic,
  bounded,
  centered,
  createOpenMapShot,
  type AttributionOption,
  type ImageFormat,
  type MapStyleName,
} from '../src/index';

describe('centered', () => {
  it('builds a default static map URL with sensible defaults', () => {
    const url = centered([9.9937, 53.5511], 13, {
      baseUrl: 'https://maps.example.com',
    });

    expect(url).toBe('https://maps.example.com/v1/static/liberty/9.9937,53.5511,13/800x600.png');
  });

  it('normalizes trailing slashes and preserves base path prefixes', () => {
    expect(
      centered([2.2945, 48.8584], 14, {
        baseUrl: 'https://maps.example.com///',
      }),
    ).toBe('https://maps.example.com/v1/static/liberty/2.2945,48.8584,14/800x600.png');

    expect(
      centered([2.2945, 48.8584], 14, {
        baseUrl: 'http://localhost:3000/static-maps/',
      }),
    ).toBe('http://localhost:3000/static-maps/v1/static/liberty/2.2945,48.8584,14/800x600.png');
  });

  it.each(Object.values(MapStyle))('supports style %s', (style) => {
    expect(
      centered([9.9937, 53.5511], 13, {
        baseUrl: 'https://maps.example.com',
        style,
      }),
    ).toBe(`https://maps.example.com/v1/static/${style}/9.9937,53.5511,13/800x600.png`);
  });

  it.each(IMAGE_FORMATS)('supports format %s', (format) => {
    expect(
      centered([9.9937, 53.5511], 13, {
        baseUrl: 'https://maps.example.com',
        format,
      }),
    ).toBe(`https://maps.example.com/v1/static/liberty/9.9937,53.5511,13/800x600.${format}`);
  });

  it('supports hiDPI (@2x), custom dimensions, bearing, pitch, latlng, and attribution', () => {
    const url = centered([53.5511, 9.9937], 13.5, {
      baseUrl: 'https://maps.example.com',
      style: MapStyle.BRIGHT,
      width: 600,
      height: 400,
      hiDPI: true,
      format: 'webp',
      bearing: 30,
      pitch: 45,
      latlng: true,
      attribution: 'topleft',
    });

    expect(url).toBe(
      'https://maps.example.com/v1/static/bright/53.5511,9.9937,13.5,30,45/600x400@2x.webp?latlng=true&attribution=topleft',
    );
  });

  it('supports attribution=false and all attribution corners', () => {
    const base = { baseUrl: 'https://maps.example.com' };

    expect(centered([0, 0], 5, { ...base, attribution: false })).toBe(
      'https://maps.example.com/v1/static/liberty/0,0,5/800x600.png?attribution=false',
    );

    for (const pos of ATTRIBUTION_POSITIONS) {
      const url = centered([0, 0], 5, { ...base, attribution: pos });
      const expected =
        pos === 'bottomright'
          ? 'https://maps.example.com/v1/static/liberty/0,0,5/800x600.png'
          : `https://maps.example.com/v1/static/liberty/0,0,5/800x600.png?attribution=${pos}`;
      expect(url).toBe(expected);
    }
  });

  it('validates lat/lon properly when latlng is true', () => {
    const base = { baseUrl: 'https://maps.example.com', latlng: true };

    expect(() => centered([95, 10], 5, base)).toThrow(RangeError);
    expect(centered([53.55, 130], 5, base)).toBe(
      'https://maps.example.com/v1/static/liberty/53.55,130,5/800x600.png?latlng=true',
    );
  });

  it('throws on invalid baseUrl or out-of-range options', () => {
    const base = { baseUrl: 'https://maps.example.com' };

    expect(() => centered([0, 0], 5, { baseUrl: '' })).toThrow(TypeError);
    expect(() => centered([0, 0], 5, { baseUrl: 'not-a-url' })).toThrow(TypeError);
    expect(() => centered([0, 0], 5, { baseUrl: 'ftp://maps.example.com' })).toThrow(TypeError);
    expect(() => centered([0, 0], 5, { baseUrl: 'https://maps.example.com?foo=bar' })).toThrow(
      TypeError,
    );

    expect(() => centered([181, 0], 5, base)).toThrow(RangeError);
    expect(() => centered([0, 86], 5, base)).toThrow(RangeError);
    expect(() => centered([0, 0], 21, base)).toThrow(RangeError);
    expect(() => centered([0, 0], 5, { ...base, bearing: 361 })).toThrow(RangeError);
    expect(() => centered([0, 0], 5, { ...base, pitch: 61 })).toThrow(RangeError);
    expect(() => centered([0, 0], 5, { ...base, width: 32 })).toThrow(RangeError);
    expect(() => centered([0, 0], 5, { ...base, height: 2049 })).toThrow(RangeError);
    expect(() => centered([0, 0], 5, { ...base, width: 400.5 })).toThrow(RangeError);
    expect(() => centered([0, 0], 5, { ...base, style: 'satellite' as MapStyleName })).toThrow(
      RangeError,
    );
    expect(() => centered([0, 0], 5, { ...base, format: 'gif' as ImageFormat })).toThrow(
      RangeError,
    );
    expect(() =>
      centered([0, 0], 5, { ...base, attribution: 'middle' as AttributionOption }),
    ).toThrow(RangeError);
  });
});

describe('bounded', () => {
  it('builds a bbox URL with default and custom padding', () => {
    expect(
      bounded([9.85, 53.48, 10.12, 53.62], {
        baseUrl: 'https://maps.example.com',
      }),
    ).toBe('https://maps.example.com/v1/static/liberty/9.85,53.48,10.12,53.62/800x600.png');

    expect(
      bounded([9.85, 53.48, 10.12, 53.62], {
        baseUrl: 'https://maps.example.com',
        style: MapStyle.POSITRON,
        padding: 20,
        hiDPI: true,
        format: 'webp',
      }),
    ).toBe(
      'https://maps.example.com/v1/static/positron/9.85,53.48,10.12,53.62/800x600@2x.webp?padding=20',
    );

    expect(
      bounded([9.85, 53.48, 10.12, 53.62], {
        baseUrl: 'https://maps.example.com',
        padding: [10, 20, 30, 40],
      }),
    ).toBe(
      'https://maps.example.com/v1/static/liberty/9.85,53.48,10.12,53.62/800x600.png?padding=10%2C20%2C30%2C40',
    );
  });

  it('supports latlng=true bounds ordering', () => {
    expect(
      bounded([53.48, 9.85, 53.62, 10.12], {
        baseUrl: 'https://maps.example.com',
        latlng: true,
      }),
    ).toBe(
      'https://maps.example.com/v1/static/liberty/53.48,9.85,53.62,10.12/800x600.png?latlng=true',
    );
  });

  it('rejects inverted bounds and oversized or negative padding', () => {
    const base = { baseUrl: 'https://maps.example.com' };

    expect(() => bounded([10.12, 53.48, 9.85, 53.62], base)).toThrow(RangeError);
    expect(() => bounded([9.85, 53.62, 10.12, 53.48], base)).toThrow(RangeError);
    expect(() => bounded([9.85, 53.48, 10.12, 53.62], { ...base, padding: -1 })).toThrow(
      RangeError,
    );
    expect(() =>
      bounded([9.85, 53.48, 10.12, 53.62], { ...base, width: 200, height: 200, padding: 100 }),
    ).toThrow(RangeError);
  });
});

describe('automatic', () => {
  it('builds an auto-fit URL with optional padding and style and rejects missing overlays', () => {
    expect(() =>
      automatic({
        baseUrl: 'https://maps.example.com',
      }),
    ).toThrow(RangeError);

    expect(
      automatic({
        baseUrl: 'https://maps.example.com',
        markers: [{ position: [9.9937, 53.5511] }],
      }),
    ).toBe('https://maps.example.com/v1/static/liberty/auto/800x600.png?marker=9.9937%2C53.5511');

    expect(
      automatic({
        baseUrl: 'https://maps.example.com',
        style: MapStyle.DARK,
        padding: [20, 40, 60, 40],
        attribution: 'bottomleft',
        markers: [{ position: [9.9937, 53.5511] }],
      }),
    ).toBe(
      'https://maps.example.com/v1/static/dark/auto/800x600.png?attribution=bottomleft&padding=20%2C40%2C60%2C40&marker=9.9937%2C53.5511',
    );
  });

  it('rejects padding exceeding image dimensions', () => {
    expect(() =>
      automatic({
        baseUrl: 'https://maps.example.com',
        width: 100,
        height: 100,
        padding: 50,
        markers: [{ position: [9.9937, 53.5511] }],
      }),
    ).toThrow(RangeError);
  });

  it('serializes repeatable markers with color, fg, size, shape, label, and icon options', () => {
    const url = automatic({
      baseUrl: 'https://maps.example.com',
      markers: [
        { position: [9.9937, 53.5511] },
        { position: [9.9841, 53.5413], color: '2563eb', size: 'lg', label: 'A' },
        { position: [10.0067, 53.5529], color: 'green', icon: 'coffee', shape: 'pin' },
        {
          position: [9.9978, 53.5446],
          color: 'white',
          fg: '2563eb',
          shape: 'circle',
          icon: 'coffee',
        },
        {
          position: [9.9699, 53.5459],
          color: 'e11d48',
          size: 'lg',
          shape: 'none',
          anchor: 'bottom',
          icon: 'heart',
        },
      ],
    });

    const parsed = new URL(url);
    expect(parsed.pathname).toBe('/v1/static/liberty/auto/800x600.png');
    expect(parsed.searchParams.getAll('marker')).toEqual([
      '9.9937,53.5511',
      '9.9841,53.5413,color:2563eb,size:lg,label:A',
      '10.0067,53.5529,color:green,icon:coffee',
      '9.9978,53.5446,color:white,fg:2563eb,shape:circle,icon:coffee',
      '9.9699,53.5459,color:e11d48,size:lg,shape:none,anchor:bottom,icon:heart',
    ]);
  });

  it('validates marker colors, fg, shapes, icons, labels, latlng, and max marker cap', () => {
    const base = { baseUrl: 'https://maps.example.com' };

    expect(() =>
      automatic({ ...base, markers: [{ position: [9.99, 53.55], color: '#ef4444' }] }),
    ).toThrow(RangeError);
    expect(() =>
      automatic({ ...base, markers: [{ position: [9.99, 53.55], fg: '#ffffff' }] }),
    ).toThrow(RangeError);
    expect(() =>
      automatic({
        ...base,
        markers: [{ position: [9.99, 53.55], shape: 'square' as 'pin' }],
      }),
    ).toThrow(RangeError);
    expect(() =>
      automatic({ ...base, markers: [{ position: [9.99, 53.55], shape: 'none' }] }),
    ).toThrow(RangeError);
    expect(() =>
      automatic({
        ...base,
        markers: [{ position: [9.99, 53.55], shape: 'none', size: 'dot', icon: 'coffee' }],
      }),
    ).toThrow(RangeError);
    expect(() =>
      automatic({
        ...base,
        markers: [{ position: [9.99, 53.55], anchor: 'top' as 'bottom' }],
      }),
    ).toThrow(RangeError);
    expect(() =>
      automatic({ ...base, markers: [{ position: [9.99, 53.55], label: 'A', icon: 'coffee' }] }),
    ).toThrow(RangeError);
    expect(() =>
      automatic({ ...base, markers: [{ position: [9.99, 53.55], icon: '../etc/passwd' }] }),
    ).toThrow(RangeError);
    expect(() => automatic({ ...base, latlng: true, markers: [{ position: [95, 10] }] })).toThrow(
      RangeError,
    );
    expect(() =>
      automatic({
        ...base,
        markers: Array.from({ length: 51 }, () => ({ position: [9.99, 53.55] as const })),
      }),
    ).toThrow(RangeError);
  });

  it('serializes repeatable paths as encoded polylines or raw coords and auto-simplifies long routes under 8 KB', () => {
    const url = automatic({
      baseUrl: 'https://maps.example.com',
      paths: [
        {
          coordinates: [
            [-120.2, 38.5],
            [-120.95, 40.7],
            [-126.453, 43.252],
          ],
          stroke: '2563eb',
          width: 4,
        },
        {
          coordinates: [
            [9.99, 53.55],
            [10.0, 53.55],
            [10.0, 53.56],
          ],
          stroke: '16a34a',
          width: 2,
          fill: '16a34a33',
          encode: false,
        },
        {
          encoded: '_p~iF~ps|U_ulLnnqC',
          stroke: 'red',
        },
      ],
    });

    const parsed = new URL(url);
    expect(parsed.searchParams.getAll('path')).toEqual([
      'stroke:2563eb|width:4|enc:_p~iF~ps|U_ulLnnqC_mqNvxq`@',
      'stroke:16a34a|width:2|fill:16a34a33|9.99,53.55|10,53.55|10,53.56',
      'stroke:red|enc:_p~iF~ps|U_ulLnnqC',
    ]);

    // Long GPS track that would exceed 8 KB raw -> auto-simplified under 8192 bytes
    const longTrack = Array.from(
      { length: 5000 },
      (_, i) => [9.9 + i * 0.0001, 53.5 + Math.sin(i / 200) * 0.02 + (i % 2) * 0.00001] as const,
    );

    const longUrl = automatic({
      baseUrl: 'https://maps.example.com',
      paths: [{ coordinates: longTrack, stroke: '2563eb', width: 4 }],
    });
    expect(longUrl.length).toBeLessThanOrEqual(8192);
    expect(new URL(longUrl).searchParams.get('path')).toMatch(/^stroke:2563eb\|width:4\|enc:/);
  });

  it('validates path options, colors, widths, and max paths cap', () => {
    const base = { baseUrl: 'https://maps.example.com' };

    expect(() => automatic({ ...base, paths: [{}] })).toThrow(RangeError);
    expect(() =>
      automatic({
        ...base,
        paths: [
          {
            coordinates: [
              [9.99, 53.55],
              [10, 53.56],
            ],
            encoded: '_p~iF~ps|U',
          },
        ],
      }),
    ).toThrow(RangeError);
    expect(() => automatic({ ...base, paths: [{ coordinates: [[9.99, 53.55]] }] })).toThrow(
      RangeError,
    );
    expect(() =>
      automatic({
        ...base,
        paths: [
          {
            coordinates: [
              [9.99, 53.55],
              [10, 53.56],
            ],
            stroke: '#2563eb',
          },
        ],
      }),
    ).toThrow(RangeError);
    expect(() =>
      automatic({
        ...base,
        paths: [
          {
            coordinates: [
              [9.99, 53.55],
              [10, 53.56],
            ],
            width: 25,
          },
        ],
      }),
    ).toThrow(RangeError);
    expect(() =>
      automatic({
        ...base,
        paths: Array.from({ length: 21 }, () => ({
          coordinates: [
            [9.99, 53.55],
            [10, 53.56],
          ] as const,
        })),
      }),
    ).toThrow(RangeError);
  });
});

describe('createOpenMapShot', () => {
  it('binds a domain and optional defaults for centered, bounded, and automatic calls', () => {
    const openmapshot = createOpenMapShot({
      baseUrl: 'https://maps.example.com/',
      defaultStyle: MapStyle.FIORD,
      defaultFormat: 'avif',
      defaultAttribution: 'bottomleft',
      maxDimension: 4096,
    });

    expect(openmapshot.baseUrl).toBe('https://maps.example.com');

    expect(openmapshot.centered([9.9937, 53.5511], 13, { width: 3000, height: 2500 })).toBe(
      'https://maps.example.com/v1/static/fiord/9.9937,53.5511,13/3000x2500.avif?attribution=bottomleft',
    );

    expect(openmapshot.bounded([9.85, 53.48, 10.12, 53.62], { padding: 0 })).toBe(
      'https://maps.example.com/v1/static/fiord/9.85,53.48,10.12,53.62/800x600.avif?attribution=bottomleft&padding=0',
    );

    expect(
      openmapshot.automatic({
        style: MapStyle.POSITRON,
        format: 'jpg',
        attribution: 'bottomright',
        markers: [{ position: [9.9937, 53.5511] }],
      }),
    ).toBe('https://maps.example.com/v1/static/positron/auto/800x600.jpg?marker=9.9937%2C53.5511');
  });

  it('supports defaultMarkerColor and per-call markerColor (omitted when no markers)', () => {
    const openmapshot = createOpenMapShot({
      baseUrl: 'https://maps.example.com',
      defaultMarkerColor: '2563eb',
    });

    // No markers -> marker_color is omitted
    expect(openmapshot.centered([9.9937, 53.5511], 13)).toBe(
      'https://maps.example.com/v1/static/liberty/9.9937,53.5511,13/800x600.png',
    );

    // With markers -> emits marker_color=2563eb while per-marker color overrides it
    const withDefault = new URL(
      openmapshot.automatic({
        markers: [
          { position: [9.9937, 53.5511] },
          { position: [9.9841, 53.5413], color: 'orange' },
        ],
      }),
    );
    expect(withDefault.searchParams.get('marker_color')).toBe('2563eb');
    expect(withDefault.searchParams.getAll('marker')).toEqual([
      '9.9937,53.5511',
      '9.9841,53.5413,color:orange',
    ]);

    // Per-call markerColor overrides client defaultMarkerColor
    const overridden = new URL(
      openmapshot.automatic({
        markerColor: 'green',
        markers: [{ position: [9.9937, 53.5511] }],
      }),
    );
    expect(overridden.searchParams.get('marker_color')).toBe('green');

    expect(() =>
      createOpenMapShot({ baseUrl: 'https://maps.example.com', defaultMarkerColor: '#2563eb' }),
    ).toThrow(RangeError);
  });

  it('validates baseUrl and defaults eagerly when creating the client', () => {
    expect(() => createOpenMapShot({ baseUrl: 'invalid' })).toThrow(TypeError);
    expect(() =>
      createOpenMapShot({
        baseUrl: 'https://maps.example.com',
        defaultStyle: 'invalid' as MapStyleName,
      }),
    ).toThrow(RangeError);
    expect(() =>
      createOpenMapShot({
        baseUrl: 'https://maps.example.com',
        defaultFormat: 'bmp' as ImageFormat,
      }),
    ).toThrow(RangeError);
    expect(() =>
      createOpenMapShot({
        baseUrl: 'https://maps.example.com',
        defaultAttribution: 'center' as AttributionOption,
      }),
    ).toThrow(RangeError);
    expect(() =>
      createOpenMapShot({ baseUrl: 'https://maps.example.com', maxDimension: 32 }),
    ).toThrow(RangeError);
  });
});
