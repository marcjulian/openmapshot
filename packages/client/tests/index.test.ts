import { describe, expect, it } from 'vitest';
import {
  IMAGE_FORMATS,
  MapStyle,
  centered,
  createOpenMapShot,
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
    const rootSlash = centered([2.2945, 48.8584], 14, {
      baseUrl: 'https://maps.example.com///',
    });
    expect(rootSlash).toBe(
      'https://maps.example.com/v1/static/liberty/2.2945,48.8584,14/800x600.png',
    );

    const subpath = centered([2.2945, 48.8584], 14, {
      baseUrl: 'http://localhost:3000/static-maps/',
    });
    expect(subpath).toBe(
      'http://localhost:3000/static-maps/v1/static/liberty/2.2945,48.8584,14/800x600.png',
    );
  });

  it.each(Object.values(MapStyle))('supports style %s', (style) => {
    const url = centered([9.9937, 53.5511], 13, {
      baseUrl: 'https://maps.example.com',
      style,
    });

    expect(url).toBe(`https://maps.example.com/v1/static/${style}/9.9937,53.5511,13/800x600.png`);
  });

  it.each(IMAGE_FORMATS)('supports format %s', (format) => {
    const url = centered([9.9937, 53.5511], 13, {
      baseUrl: 'https://maps.example.com',
      format,
    });

    expect(url).toBe(
      `https://maps.example.com/v1/static/liberty/9.9937,53.5511,13/800x600.${format}`,
    );
  });

  it('supports hiDPI (@2x), custom dimensions, bearing, and pitch', () => {
    const url = centered([-73.9857, 40.7484], 13.5, {
      baseUrl: 'https://maps.example.com',
      style: MapStyle.BRIGHT,
      width: 600,
      height: 400,
      hiDPI: true,
      format: 'webp',
      bearing: 30,
      pitch: 45,
    });

    expect(url).toBe(
      'https://maps.example.com/v1/static/bright/-73.9857,40.7484,13.5,30,45/600x400@2x.webp',
    );
  });

  it('includes bearing and pitch when only one of them is non-zero', () => {
    const bearingOnly = centered([0, 0], 5, {
      baseUrl: 'https://maps.example.com',
      bearing: 90,
    });
    expect(bearingOnly).toBe('https://maps.example.com/v1/static/liberty/0,0,5,90,0/800x600.png');

    const pitchOnly = centered([0, 0], 5, {
      baseUrl: 'https://maps.example.com',
      pitch: 25,
    });
    expect(pitchOnly).toBe('https://maps.example.com/v1/static/liberty/0,0,5,0,25/800x600.png');
  });

  it('throws on invalid baseUrl values', () => {
    expect(() => centered([0, 0], 5, { baseUrl: '' })).toThrow(TypeError);
    expect(() => centered([0, 0], 5, { baseUrl: 'not-a-url' })).toThrow(TypeError);
    expect(() => centered([0, 0], 5, { baseUrl: 'ftp://maps.example.com' })).toThrow(TypeError);
    expect(() => centered([0, 0], 5, { baseUrl: 'https://maps.example.com?foo=bar' })).toThrow(
      TypeError,
    );
  });

  it('throws on out-of-range coordinates, zoom, camera angles, dimensions, style, or format', () => {
    const base = { baseUrl: 'https://maps.example.com' };

    expect(() => centered([181, 0], 5, base)).toThrow(RangeError);
    expect(() => centered([0, 86], 5, base)).toThrow(RangeError);
    expect(() => centered([0, 0], 21, base)).toThrow(RangeError);
    expect(() => centered([0, 0], 5, { ...base, bearing: 361 })).toThrow(RangeError);
    expect(() => centered([0, 0], 5, { ...base, pitch: 61 })).toThrow(RangeError);
    expect(() => centered([0, 0], 5, { ...base, width: 32 })).toThrow(RangeError);
    expect(() => centered([0, 0], 5, { ...base, height: 1281 })).toThrow(RangeError);
    expect(() => centered([0, 0], 5, { ...base, width: 400.5 })).toThrow(RangeError);
    expect(() => centered([0, 0], 5, { ...base, style: 'satellite' as MapStyleName })).toThrow(
      RangeError,
    );
    expect(() => centered([0, 0], 5, { ...base, format: 'gif' as ImageFormat })).toThrow(
      RangeError,
    );
  });
});

describe('createOpenMapShot', () => {
  it('binds a domain and optional defaults for repeated calls', () => {
    const client = createOpenMapShot({
      baseUrl: 'https://maps.example.com/',
      defaultStyle: MapStyle.FIORD,
      defaultFormat: 'avif',
    });

    expect(client.baseUrl).toBe('https://maps.example.com');

    expect(client.centered([9.9937, 53.5511], 13)).toBe(
      'https://maps.example.com/v1/static/fiord/9.9937,53.5511,13/800x600.avif',
    );

    expect(
      client.centered([9.9937, 53.5511], 13, {
        style: MapStyle.POSITRON,
        format: 'png',
        width: 800,
        height: 500,
        hiDPI: true,
      }),
    ).toBe('https://maps.example.com/v1/static/positron/9.9937,53.5511,13/800x500@2x.png');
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
  });
});
