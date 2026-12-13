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
  it('builds an auto-fit URL with optional padding and style', () => {
    expect(
      automatic({
        baseUrl: 'https://maps.example.com',
      }),
    ).toBe('https://maps.example.com/v1/static/liberty/auto/800x600.png');

    expect(
      automatic({
        baseUrl: 'https://maps.example.com',
        style: MapStyle.DARK,
        padding: [20, 40, 60, 40],
        attribution: 'bottomleft',
      }),
    ).toBe(
      'https://maps.example.com/v1/static/dark/auto/800x600.png?attribution=bottomleft&padding=20%2C40%2C60%2C40',
    );
  });

  it('rejects padding exceeding image dimensions', () => {
    expect(() =>
      automatic({
        baseUrl: 'https://maps.example.com',
        width: 100,
        height: 100,
        padding: 50,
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
      }),
    ).toBe('https://maps.example.com/v1/static/positron/auto/800x600.jpg');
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
