import { MapStyle, createOpenMapShot } from '@openmapshot/client';
import type { ImageFormat, MapStyleName, MarkerOption, PathOption } from '@openmapshot/client';
import { Check, Copy } from 'lucide-react';
import { useMemo, useState } from 'react';

const STYLES: readonly MapStyleName[] = [
  MapStyle.LIBERTY,
  MapStyle.BRIGHT,
  MapStyle.POSITRON,
  MapStyle.DARK,
  MapStyle.FIORD,
];

const FORMATS: readonly ImageFormat[] = ['png', 'webp', 'jpeg', 'avif'];

type ViewportMode = 'centered' | 'bounded' | 'automatic';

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
  const [baseUrl, setBaseUrl] = useState('http://localhost:3000');
  const [style, setStyle] = useState<MapStyleName>('liberty');
  const [mode, setMode] = useState<ViewportMode>('centered');
  const [lon, setLon] = useState('9.9937');
  const [lat, setLat] = useState('53.5511');
  const [zoom, setZoom] = useState('13');
  const [width, setWidth] = useState('800');
  const [height, setHeight] = useState('500');
  const [hiDPI, setHiDPI] = useState(false);
  const [format, setFormat] = useState<ImageFormat>('png');
  const [includeMarkers, setIncludeMarkers] = useState(false);
  const [includeRoute, setIncludeRoute] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'url' | 'ts' | null>(null);

  const parsedWidth = Math.max(64, Math.min(2048, Number(width) || 800));
  const parsedHeight = Math.max(64, Math.min(2048, Number(height) || 500));
  const parsedLon = Number.isFinite(Number(lon)) ? Number(lon) : 9.9937;
  const parsedLat = Number.isFinite(Number(lat)) ? Number(lat) : 53.5511;
  const parsedZoom = Math.max(0, Math.min(20, Number(zoom) || 13));

  const { url, tsCode, error } = useMemo(() => {
    try {
      const client = createOpenMapShot({
        baseUrl: baseUrl.trim() || 'http://localhost:3000',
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
  baseUrl: '${baseUrl.trim() || 'http://localhost:3000'}',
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
  baseUrl: '${baseUrl.trim() || 'http://localhost:3000'}',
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
  baseUrl: '${baseUrl.trim() || 'http://localhost:3000'}',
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
    baseUrl,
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
    <div className="not-prose my-6 rounded-xl border border-fd-border bg-fd-card p-5 space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-fd-foreground">Base URL</span>
          <input
            type="text"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            className="rounded-lg border border-fd-border bg-fd-background px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-fd-ring"
          />
        </label>

        <div className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-fd-foreground">Viewport Mode</span>
          <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-fd-border bg-fd-background p-1">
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

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {STYLES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStyle(s)}
            className={`rounded-lg border px-3 py-2 text-xs font-mono transition-colors ${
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
              className="rounded-lg border border-fd-border bg-fd-background px-2.5 py-1.5 font-mono text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-fd-muted-foreground">Latitude</span>
            <input
              type="text"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              className="rounded-lg border border-fd-border bg-fd-background px-2.5 py-1.5 font-mono text-sm"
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
              className="rounded-lg border border-fd-border bg-fd-background px-2.5 py-1.5 font-mono text-sm"
            />
          </label>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-fd-muted-foreground">Width (px)</span>
          <input
            type="number"
            min={64}
            max={2048}
            value={width}
            onChange={(e) => setWidth(e.target.value)}
            className="rounded-lg border border-fd-border bg-fd-background px-2.5 py-1.5 font-mono text-sm"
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
            className="rounded-lg border border-fd-border bg-fd-background px-2.5 py-1.5 font-mono text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-fd-muted-foreground">Format</span>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as ImageFormat)}
            className="rounded-lg border border-fd-border bg-fd-background px-2.5 py-1.5 font-mono text-sm"
          >
            {FORMATS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>
        <label className="inline-flex items-center gap-2 py-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={hiDPI}
            onChange={(e) => setHiDPI(e.target.checked)}
            className="rounded border-fd-border"
          />
          <span>Retina (@2x)</span>
        </label>
      </div>

      <div className="flex flex-wrap gap-4 text-sm">
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={includeMarkers || mode === 'automatic'}
            disabled={mode === 'automatic'}
            onChange={(e) => setIncludeMarkers(e.target.checked)}
          />
          <span>Include 3 Hamburg markers</span>
        </label>
        <label className="inline-flex items-center gap-2 cursor-pointer">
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
              <span className="text-xs font-medium uppercase tracking-wide text-fd-muted-foreground">
                Generated Static Map URL
              </span>
              <button
                type="button"
                onClick={() => copy(url, 'url')}
                className="inline-flex items-center gap-1.5 rounded-md border border-fd-border px-2.5 py-1 text-xs font-medium hover:bg-fd-accent transition-colors"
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
            <pre className="overflow-x-auto rounded-lg border border-fd-border bg-fd-background p-3 text-xs font-mono leading-relaxed break-all whitespace-pre-wrap">
              {url}
            </pre>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wide text-fd-muted-foreground">
                @openmapshot/client TypeScript
              </span>
              <button
                type="button"
                onClick={() => copy(tsCode, 'ts')}
                className="inline-flex items-center gap-1.5 rounded-md border border-fd-border px-2.5 py-1 text-xs font-medium hover:bg-fd-accent transition-colors"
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
            <pre className="overflow-x-auto rounded-lg border border-fd-border bg-fd-background p-3 text-xs font-mono leading-relaxed">
              {tsCode}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
