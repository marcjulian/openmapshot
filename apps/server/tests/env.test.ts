import { describe, expect, it } from 'vitest';

import { envSchema } from '../server/utils/env';

describe('envSchema', () => {
  it('applies defaults when environment variables are unset or empty', () => {
    expect(envSchema.safeParse({})).toEqual({
      success: true,
      data: {
        OPENFREEMAP_BASE_URL: 'https://tiles.openfreemap.org',
        MAX_DIMENSION: 2048,
        DEFAULT_MARKER_COLOR: '#ef4444',
      },
    });

    expect(
      envSchema.safeParse({
        OPENFREEMAP_BASE_URL: '',
        MAX_DIMENSION: '',
        DEFAULT_MARKER_COLOR: '',
      }),
    ).toEqual({
      success: true,
      data: {
        OPENFREEMAP_BASE_URL: 'https://tiles.openfreemap.org',
        MAX_DIMENSION: 2048,
        DEFAULT_MARKER_COLOR: '#ef4444',
      },
    });
  });

  it('parses and normalizes valid environment overrides', () => {
    expect(
      envSchema.safeParse({
        OPENFREEMAP_BASE_URL: 'https://tiles.example.com///',
        MAX_DIMENSION: '4096',
        DEFAULT_MARKER_COLOR: '2563eb',
      }),
    ).toEqual({
      success: true,
      data: {
        OPENFREEMAP_BASE_URL: 'https://tiles.example.com',
        MAX_DIMENSION: 4096,
        DEFAULT_MARKER_COLOR: '#2563eb',
      },
    });

    expect(
      envSchema.safeParse({
        DEFAULT_MARKER_COLOR: 'green',
      }),
    ).toEqual({
      success: true,
      data: {
        OPENFREEMAP_BASE_URL: 'https://tiles.openfreemap.org',
        MAX_DIMENSION: 2048,
        DEFAULT_MARKER_COLOR: '#16a34a',
      },
    });
  });

  it('rejects invalid OPENFREEMAP_BASE_URL, MAX_DIMENSION, and DEFAULT_MARKER_COLOR', () => {
    expect(envSchema.safeParse({ OPENFREEMAP_BASE_URL: 'not-a-url' })).toMatchObject({
      success: false,
    });
    expect(envSchema.safeParse({ OPENFREEMAP_BASE_URL: 'ftp://tiles.example.com' })).toMatchObject({
      success: false,
    });
    expect(envSchema.safeParse({ MAX_DIMENSION: '32' })).toMatchObject({ success: false });
    expect(envSchema.safeParse({ MAX_DIMENSION: 'abc' })).toMatchObject({ success: false });
    expect(envSchema.safeParse({ DEFAULT_MARKER_COLOR: '#ef4444' })).toMatchObject({
      success: false,
    });
    expect(envSchema.safeParse({ DEFAULT_MARKER_COLOR: 'magenta' })).toMatchObject({
      success: false,
    });
  });
});
