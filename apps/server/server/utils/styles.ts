import env from './env';
import type { MapStyle } from './validation';

export type StyleJSON = Record<string, unknown>;

const styleCache = new Map<string, StyleJSON>();
const inFlightRequests = new Map<string, Promise<StyleJSON>>();

export async function getStyleJson(style: MapStyle): Promise<StyleJSON> {
  const url = `${env.OPENFREEMAP_BASE_URL}/styles/${style}`;

  const cached = styleCache.get(url);
  if (cached) {
    return cached;
  }

  const pending = inFlightRequests.get(url);
  if (pending) {
    return pending;
  }

  const fetchPromise = (async () => {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(
        `Failed to fetch style "${style}" from ${url}: HTTP ${response.status} ${response.statusText}`,
      );
    }

    const data: unknown = await response.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error(`Invalid style JSON returned from ${url}`);
    }

    const styleJson = data as StyleJSON;
    styleCache.set(url, styleJson);
    return styleJson;
  })();

  inFlightRequests.set(url, fetchPromise);

  try {
    return await fetchPromise;
  } finally {
    inFlightRequests.delete(url);
  }
}
