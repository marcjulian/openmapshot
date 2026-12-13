import { describe, expect, it } from 'vitest';
import { ALLOWED_STYLES, staticMapParamsSchema } from '../server/utils/validation';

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
        position: { lon: 9.9937, lat: 53.5511, zoom: 13, bearing: 0, pitch: 0 },
        size: { width: 800, height: 500, ratio: 1, format: 'png' },
      },
    });
  });

  it('parses optional bearing, pitch, @2x retina ratio, and webp/jpeg/avif formats', () => {
    const webp = staticMapParamsSchema.safeParse({
      style: 'bright',
      position: '-73.9857,40.7484,13.5,45,30',
      size: '600x400@2x.webp',
    });

    expect(webp).toEqual({
      success: true,
      data: {
        style: 'bright',
        position: { lon: -73.9857, lat: 40.7484, zoom: 13.5, bearing: 45, pitch: 30 },
        size: { width: 600, height: 400, ratio: 2, format: 'webp' },
      },
    });

    const jpeg = staticMapParamsSchema.safeParse({
      style: 'dark',
      position: '0,0,0',
      size: '64x1280.jpeg',
    });

    expect(jpeg).toEqual({
      success: true,
      data: {
        style: 'dark',
        position: { lon: 0, lat: 0, zoom: 0, bearing: 0, pitch: 0 },
        size: { width: 64, height: 1280, ratio: 1, format: 'jpeg' },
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
        position: { lon: 9.9937, lat: 53.5511, zoom: 13, bearing: 0, pitch: 0 },
        size: { width: 400, height: 250, ratio: 2, format: 'avif' },
      },
    });
  });

  it('rejects unsupported styles, out-of-range coordinates, and invalid sizes', () => {
    const result = staticMapParamsSchema.safeParse({
      style: 'satellite',
      position: '181,-86,21,361,61',
      size: '32x2000.gif',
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
