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
        DEFAULT_PATH_COLOR: { color: '#2563eb', opacity: 1 },
        ALLOWED_ORIGINS: [],
        API_KEY: undefined,
        RATE_LIMIT_MAX: 0,
        RATE_LIMIT_WINDOW_MS: 60_000,
        TRUST_PROXY: false,
        MAX_CONCURRENT_RENDERS: 4,
      },
    });

    expect(
      envSchema.safeParse({
        OPENFREEMAP_BASE_URL: '',
        MAX_DIMENSION: '',
        DEFAULT_MARKER_COLOR: '',
        DEFAULT_PATH_COLOR: '',
        ALLOWED_ORIGINS: '',
        API_KEY: '   ',
        RATE_LIMIT_MAX: '',
        RATE_LIMIT_WINDOW_MS: '',
        TRUST_PROXY: '',
        MAX_CONCURRENT_RENDERS: '',
      }),
    ).toEqual({
      success: true,
      data: {
        OPENFREEMAP_BASE_URL: 'https://tiles.openfreemap.org',
        MAX_DIMENSION: 2048,
        DEFAULT_MARKER_COLOR: '#ef4444',
        DEFAULT_PATH_COLOR: { color: '#2563eb', opacity: 1 },
        ALLOWED_ORIGINS: [],
        API_KEY: undefined,
        RATE_LIMIT_MAX: 0,
        RATE_LIMIT_WINDOW_MS: 60_000,
        TRUST_PROXY: false,
        MAX_CONCURRENT_RENDERS: 4,
      },
    });
  });

  it('parses and normalizes valid environment overrides', () => {
    expect(
      envSchema.safeParse({
        OPENFREEMAP_BASE_URL: 'https://tiles.example.com///',
        MAX_DIMENSION: '4096',
        DEFAULT_MARKER_COLOR: '2563eb',
        DEFAULT_PATH_COLOR: 'ef4444cc',
        ALLOWED_ORIGINS: 'kiek.co, *.kiek.co, https://localhost:4200',
        API_KEY: 'my-secret-key',
        RATE_LIMIT_MAX: '60',
        RATE_LIMIT_WINDOW_MS: '30000',
        TRUST_PROXY: 'true',
        MAX_CONCURRENT_RENDERS: '8',
      }),
    ).toEqual({
      success: true,
      data: {
        OPENFREEMAP_BASE_URL: 'https://tiles.example.com',
        MAX_DIMENSION: 4096,
        DEFAULT_MARKER_COLOR: '#2563eb',
        DEFAULT_PATH_COLOR: { color: '#ef4444', opacity: 0.8 },
        ALLOWED_ORIGINS: ['kiek.co', '*.kiek.co', 'localhost'],
        API_KEY: 'my-secret-key',
        RATE_LIMIT_MAX: 60,
        RATE_LIMIT_WINDOW_MS: 30_000,
        TRUST_PROXY: true,
        MAX_CONCURRENT_RENDERS: 8,
      },
    });

    expect(
      envSchema.safeParse({
        DEFAULT_MARKER_COLOR: 'green',
        DEFAULT_PATH_COLOR: 'orange',
      }),
    ).toEqual({
      success: true,
      data: {
        OPENFREEMAP_BASE_URL: 'https://tiles.openfreemap.org',
        MAX_DIMENSION: 2048,
        DEFAULT_MARKER_COLOR: '#16a34a',
        DEFAULT_PATH_COLOR: { color: '#f97316', opacity: 1 },
        ALLOWED_ORIGINS: [],
        API_KEY: undefined,
        RATE_LIMIT_MAX: 0,
        RATE_LIMIT_WINDOW_MS: 60_000,
        TRUST_PROXY: false,
        MAX_CONCURRENT_RENDERS: 4,
      },
    });
  });

  it('rejects invalid OPENFREEMAP_BASE_URL, MAX_DIMENSION, DEFAULT_MARKER_COLOR, and DEFAULT_PATH_COLOR', () => {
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
    expect(envSchema.safeParse({ DEFAULT_PATH_COLOR: '#2563eb' })).toMatchObject({
      success: false,
    });
    expect(envSchema.safeParse({ DEFAULT_PATH_COLOR: 'magenta' })).toMatchObject({
      success: false,
    });
    expect(envSchema.safeParse({ ALLOWED_ORIGINS: '*' })).toMatchObject({ success: false });
    expect(envSchema.safeParse({ ALLOWED_ORIGINS: '*.localhost' })).toMatchObject({
      success: false,
    });
    expect(envSchema.safeParse({ RATE_LIMIT_MAX: '-1' })).toMatchObject({ success: false });
    expect(envSchema.safeParse({ RATE_LIMIT_WINDOW_MS: '500' })).toMatchObject({ success: false });
    expect(envSchema.safeParse({ TRUST_PROXY: 'yes' })).toMatchObject({ success: false });
    expect(envSchema.safeParse({ MAX_CONCURRENT_RENDERS: '0' })).toMatchObject({ success: false });
    expect(envSchema.safeParse({ MAX_CONCURRENT_RENDERS: '100' })).toMatchObject({
      success: false,
    });
  });
});
