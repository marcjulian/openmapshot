import { MapStyle, createOpenMapShot } from '@openmapshot/client';
import type { ImageFormat, MapStyleName, MarkerOption, PathOption } from '@openmapshot/client';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { Check, Copy } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

const STYLES: readonly MapStyleName[] = [
  MapStyle.LIBERTY,
  MapStyle.BRIGHT,
  MapStyle.POSITRON,
  MapStyle.DARK,
  MapStyle.FIORD,
];

const FORMATS: readonly ImageFormat[] = ['png', 'webp', 'jpeg', 'avif'];

type ViewportMode = 'centered' | 'bounded' | 'automatic';

const VIEWPORT_MODES: readonly ViewportMode[] = ['centered', 'bounded', 'automatic'];

const DEFAULT_BASE_URL = 'http://localhost:3000';
const DEFAULT_STYLE: MapStyleName = MapStyle.LIBERTY;
const DEFAULT_MODE: ViewportMode = 'centered';
const DEFAULT_LON = 9.9937;
const DEFAULT_LAT = 53.5511;
const DEFAULT_ZOOM = 13;
const DEFAULT_WIDTH = 800;
const DEFAULT_HEIGHT = 500;
const DEFAULT_FORMAT: ImageFormat = 'png';

interface BuilderState {
  baseUrl: string;
  style: MapStyleName;
  mode: ViewportMode;
  lon: string;
  lat: string;
  zoom: string;
  width: string;
  height: string;
  hiDPI: boolean;
  format: ImageFormat;
  includeMarkers: boolean;
  includeRoute: boolean;
}

function parseNumberInput(raw: string, fallback: number): number {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return fallback;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : fallback;
}

function parseFlag(raw: string | null): boolean {
  return raw === '1' || raw === 'true';
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function readInitialState(searchStr: string): BuilderState {
  const params = new URLSearchParams(searchStr);
  const styleParam = params.get('style');
  const modeParam = params.get('mode');
  const formatParam = params.get('format');

  return {
    baseUrl: params.get('baseUrl') || DEFAULT_BASE_URL,
    style: STYLES.find((style) => style === styleParam) ?? DEFAULT_STYLE,
    mode: VIEWPORT_MODES.find((mode) => mode === modeParam) ?? DEFAULT_MODE,
    lon: String(parseNumberInput(params.get('lon') ?? '', DEFAULT_LON)),
    lat: String(parseNumberInput(params.get('lat') ?? '', DEFAULT_LAT)),
    zoom: String(clamp(parseNumberInput(params.get('zoom') ?? '', DEFAULT_ZOOM), 0, 20)),
    width: String(clamp(parseNumberInput(params.get('width') ?? '', DEFAULT_WIDTH), 64, 2048)),
    height: String(clamp(parseNumberInput(params.get('height') ?? '', DEFAULT_HEIGHT), 64, 2048)),
    hiDPI: parseFlag(params.get('hidpi')),
    format: FORMATS.find((format) => format === formatParam) ?? DEFAULT_FORMAT,
    includeMarkers: parseFlag(params.get('markers')),
    includeRoute: parseFlag(params.get('route')),
  };
}

const SAMPLE_MARKERS: MarkerOption[] = [
  { position: [9.9924, 53.5503], color: 'red', size: 'lg', icon: 'landmark' },
  { position: [9.9841, 53.5413], color: '2563eb', size: 'md', label: 'A' },
  { position: [9.9978, 53.5446], color: '16a34a', icon: 'coffee' },
];

const SAMPLE_PATHS: PathOption[] = [
  {
    coordinates: [
      [9.9699, 53.5459],
      [9.9841, 53.5413],
      [9.9978, 53.5446],
      [9.9924, 53.5503],
      [10.0069, 53.553],
    ],
    stroke: '2563eb',
    width: 4,
  },
];

export function UrlBuilder() {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const searchStr = useLocation({ select: (location) => location.searchStr });
  const [initial] = useState(() => readInitialState(searchStr));

  const [baseUrl, setBaseUrl] = useState(initial.baseUrl);
  const [style, setStyle] = useState<MapStyleName>(initial.style);
  const [mode, setMode] = useState<ViewportMode>(initial.mode);
  const [lon, setLon] = useState(initial.lon);
  const [lat, setLat] = useState(initial.lat);
  const [zoom, setZoom] = useState(initial.zoom);
  const [width, setWidth] = useState(initial.width);
  const [height, setHeight] = useState(initial.height);
  const [hiDPI, setHiDPI] = useState(initial.hiDPI);
  const [format, setFormat] = useState<ImageFormat>(initial.format);
  const [includeMarkers, setIncludeMarkers] = useState(initial.includeMarkers);
  const [includeRoute, setIncludeRoute] = useState(initial.includeRoute);
  const [copiedKey, setCopiedKey] = useState<'url' | 'ts' | null>(null);

  const parsedWidth = clamp(parseNumberInput(width, DEFAULT_WIDTH), 64, 2048);
  const parsedHeight = clamp(parseNumberInput(height, DEFAULT_HEIGHT), 64, 2048);
  const parsedLon = parseNumberInput(lon, DEFAULT_LON);
  const parsedLat = parseNumberInput(lat, DEFAULT_LAT);
  const parsedZoom = clamp(parseNumberInput(zoom, DEFAULT_ZOOM), 0, 20);

  const effectiveBaseUrl = baseUrl.trim() || DEFAULT_BASE_URL;

  useEffect(() => {
    const search: Record<string, string | number | boolean> = {};
    if (effectiveBaseUrl !== DEFAULT_BASE_URL) search.baseUrl = effectiveBaseUrl;
    if (style !== DEFAULT_STYLE) search.style = style;
    if (mode !== DEFAULT_MODE) search.mode = mode;
    if (parsedLon !== DEFAULT_LON) search.lon = parsedLon;
    if (parsedLat !== DEFAULT_LAT) search.lat = parsedLat;
    if (parsedZoom !== DEFAULT_ZOOM) search.zoom = parsedZoom;
    if (parsedWidth !== DEFAULT_WIDTH) search.width = parsedWidth;
    if (parsedHeight !== DEFAULT_HEIGHT) search.height = parsedHeight;
    if (hiDPI) search.hidpi = true;
    if (format !== DEFAULT_FORMAT) search.format = format;
    if (includeMarkers) search.markers = true;
    if (includeRoute) search.route = true;

    void navigate({
      to: pathname,
      search,
      replace: true,
      resetScroll: false,
    });
  }, [
    effectiveBaseUrl,
    format,
    hiDPI,
    includeMarkers,
    includeRoute,
    mode,
    navigate,
    parsedHeight,
    parsedLat,
    parsedLon,
    parsedWidth,
    parsedZoom,
    pathname,
    style,
  ]);

  const { url, tsCode, error } = useMemo(() => {
    try {
      const client = createOpenMapShot({
        baseUrl: effectiveBaseUrl,
      });
      const markers = includeMarkers || mode === 'automatic' ? SAMPLE_MARKERS : undefined;
      const paths = includeRoute ? SAMPLE_PATHS : undefined;

      if (mode === 'centered') {
        const built = client.centered([parsedLon, parsedLat], parsedZoom, {
          style,
          width: parsedWidth,
          height: parsedHeight,
          hiDPI,
          format,
          markers,
          paths,
        });
        const code = `import { createOpenMapShot } from '@openmapshot/client';

const openmapshot = createOpenMapShot({
  baseUrl: '${effectiveBaseUrl}',
});

const url = openmapshot.centered([${parsedLon}, ${parsedLat}], ${parsedZoom}, {
  style: '${style}',
  width: ${parsedWidth},
  height: ${parsedHeight},${hiDPI ? '\n  hiDPI: true,' : ''}${format !== 'png' ? `\n  format: '${format}',` : ''}${markers ? "\n  markers: [\n    { position: [9.9924, 53.5503], color: 'red', size: 'lg', icon: 'landmark' },\n    { position: [9.9841, 53.5413], color: '2563eb', size: 'md', label: 'A' },\n    { position: [9.9978, 53.5446], color: '16a34a', icon: 'coffee' },\n  ]," : ''}${paths ? "\n  paths: [\n    {\n      coordinates: [\n        [9.9699, 53.5459],\n        [9.9841, 53.5413],\n        [9.9978, 53.5446],\n        [9.9924, 53.5503],\n        [10.0069, 53.553],\n      ],\n      stroke: '2563eb',\n      width: 4,\n    },\n  ]," : ''}
});`;
        return { url: built, tsCode: code, error: null };
      }

      if (mode === 'bounded') {
        const built = client.bounded([9.85, 53.48, 10.12, 53.62], {
          style,
          width: parsedWidth,
          height: parsedHeight,
          hiDPI,
          format,
          padding: 40,
          markers,
          paths,
        });
        const code = `import { createOpenMapShot } from '@openmapshot/client';

const openmapshot = createOpenMapShot({
  baseUrl: '${effectiveBaseUrl}',
});

const url = openmapshot.bounded([9.85, 53.48, 10.12, 53.62], {
  style: '${style}',
  width: ${parsedWidth},
  height: ${parsedHeight},${hiDPI ? '\n  hiDPI: true,' : ''}${format !== 'png' ? `\n  format: '${format}',` : ''}
  padding: 40,${markers ? '\n  markers: [/* ... */],' : ''}${paths ? '\n  paths: [/* ... */],' : ''}
});`;
        return { url: built, tsCode: code, error: null };
      }

      const built = client.automatic({
        style,
        width: parsedWidth,
        height: parsedHeight,
        hiDPI,
        format,
        padding: 60,
        markers: SAMPLE_MARKERS,
        paths,
      });
      const code = `import { createOpenMapShot } from '@openmapshot/client';

const openmapshot = createOpenMapShot({
  baseUrl: '${effectiveBaseUrl}',
});

const url = openmapshot.automatic({
  style: '${style}',
  width: ${parsedWidth},
  height: ${parsedHeight},${hiDPI ? '\n  hiDPI: true,' : ''}${format !== 'png' ? `\n  format: '${format}',` : ''}
  padding: 60,
  markers: [
    { position: [9.9924, 53.5503], color: 'red', size: 'lg', icon: 'landmark' },
    { position: [9.9841, 53.5413], color: '2563eb', size: 'md', label: 'A' },
    { position: [9.9978, 53.5446], color: '16a34a', icon: 'coffee' },
  ],${paths ? '\n  paths: [/* Hamburg route */],' : ''}
});`;
      return { url: built, tsCode: code, error: null };
    } catch (err) {
      return {
        url: '',
        tsCode: '',
        error: err instanceof Error ? err.message : 'Invalid parameters',
      };
    }
  }, [
    effectiveBaseUrl,
    format,
    hiDPI,
    includeMarkers,
    includeRoute,
    mode,
    parsedHeight,
    parsedLat,
    parsedLon,
    parsedWidth,
    parsedZoom,
    style,
  ]);

  const copy = async (text: string, key: 'url' | 'ts') => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div className="not-prose border-fd-border bg-fd-card my-6 space-y-5 rounded-xl border p-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-fd-foreground font-medium">Base URL</span>
          <input
            type="text"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            className="border-fd-border bg-fd-background focus:ring-fd-ring rounded-lg border px-3 py-2 font-mono text-sm focus:ring-2 focus:outline-none"
          />
        </label>

        <div className="flex flex-col gap-1.5 text-sm">
          <span className="text-fd-foreground font-medium">Viewport Mode</span>
          <div className="border-fd-border bg-fd-background grid grid-cols-3 gap-1.5 rounded-lg border p-1">
            {(['centered', 'bounded', 'automatic'] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setMode(item)}
                className={`rounded-md px-2 py-1.5 text-xs font-medium capitalize transition-colors ${
                  mode === item
                    ? 'bg-fd-primary text-fd-primary-foreground'
                    : 'text-fd-muted-foreground hover:text-fd-foreground'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {STYLES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStyle(s)}
            className={`rounded-lg border px-3 py-2 font-mono text-xs transition-colors ${
              style === s
                ? 'border-fd-primary bg-fd-primary/10 text-fd-foreground font-semibold'
                : 'border-fd-border bg-fd-background text-fd-muted-foreground hover:text-fd-foreground'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {mode === 'centered' && (
        <div className="grid grid-cols-3 gap-3">
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-fd-muted-foreground">Longitude</span>
            <input
              type="text"
              value={lon}
              onChange={(e) => setLon(e.target.value)}
              className="border-fd-border bg-fd-background rounded-lg border px-2.5 py-1.5 font-mono text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-fd-muted-foreground">Latitude</span>
            <input
              type="text"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              className="border-fd-border bg-fd-background rounded-lg border px-2.5 py-1.5 font-mono text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-fd-muted-foreground">Zoom (0–20)</span>
            <input
              type="number"
              min={0}
              max={20}
              step={0.5}
              value={zoom}
              onChange={(e) => setZoom(e.target.value)}
              className="border-fd-border bg-fd-background rounded-lg border px-2.5 py-1.5 font-mono text-sm"
            />
          </label>
        </div>
      )}

      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-4">
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-fd-muted-foreground">Width (px)</span>
          <input
            type="number"
            min={64}
            max={2048}
            value={width}
            onChange={(e) => setWidth(e.target.value)}
            className="border-fd-border bg-fd-background rounded-lg border px-2.5 py-1.5 font-mono text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-fd-muted-foreground">Height (px)</span>
          <input
            type="number"
            min={64}
            max={2048}
            value={height}
            onChange={(e) => setHeight(e.target.value)}
            className="border-fd-border bg-fd-background rounded-lg border px-2.5 py-1.5 font-mono text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-fd-muted-foreground">Format</span>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as ImageFormat)}
            className="border-fd-border bg-fd-background rounded-lg border px-2.5 py-1.5 font-mono text-sm"
          >
            {FORMATS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>
        <label className="inline-flex cursor-pointer items-center gap-2 py-2 text-sm">
          <input
            type="checkbox"
            checked={hiDPI}
            onChange={(e) => setHiDPI(e.target.checked)}
            className="border-fd-border rounded"
          />
          <span>Retina (@2x)</span>
        </label>
      </div>

      <div className="flex flex-wrap gap-4 text-sm">
        <label className="inline-flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={includeMarkers || mode === 'automatic'}
            disabled={mode === 'automatic'}
            onChange={(e) => setIncludeMarkers(e.target.checked)}
          />
          <span>Include 3 Hamburg markers</span>
        </label>
        <label className="inline-flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={includeRoute}
            onChange={(e) => setIncludeRoute(e.target.checked)}
          />
          <span>Include polyline route</span>
        </label>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-500">
          {error}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-fd-muted-foreground text-xs font-medium tracking-wide uppercase">
                Generated Static Map URL
              </span>
              <button
                type="button"
                onClick={() => copy(url, 'url')}
                className="border-fd-border hover:bg-fd-accent inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors"
              >
                {copiedKey === 'url' ? (
                  <>
                    <Check className="size-3.5" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" /> Copy URL
                  </>
                )}
              </button>
            </div>
            <pre className="border-fd-border bg-fd-background overflow-x-auto rounded-lg border p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
              {url}
            </pre>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-fd-muted-foreground text-xs font-medium tracking-wide uppercase">
                @openmapshot/client TypeScript
              </span>
              <button
                type="button"
                onClick={() => copy(tsCode, 'ts')}
                className="border-fd-border hover:bg-fd-accent inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors"
              >
                {copiedKey === 'ts' ? (
                  <>
                    <Check className="size-3.5" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" /> Copy Code
                  </>
                )}
              </button>
            </div>
            <pre className="border-fd-border bg-fd-background overflow-x-auto rounded-lg border p-3 font-mono text-xs leading-relaxed">
              {tsCode}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
