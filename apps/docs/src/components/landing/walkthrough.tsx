import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

import { SplitSection } from './split-section';

interface WalkthroughStep {
  id: string;
  label: string;
  title: string;
  description: string;
  command: string;
  fileLabel: string;
  previewImage?: string;
  previewAlt?: string;
  terminalOutput?: string;
}

const STEPS: readonly WalkthroughStep[] = [
  {
    id: 'run',
    label: 'Run',
    title: 'Start the container',
    description:
      'Pull the prebuilt Ubuntu 24.04 + Node 24 + Mesa/Xvfb image. No database, API key, or tile server required.',
    command: `docker run --rm -p 3000:3000 ghcr.io/marcjulian/openmapshot:main`,
    fileLabel: 'terminal — docker',
    terminalOutput: `$ curl -fsS http://localhost:3000/health
{"status":"ok"}

$ curl -fsS http://localhost:3000/openapi.json | jq '.paths | keys'
[
  "/health",
  "/openapi.json",
  "/v1/static",
  "/v1/static/{style}/{position}/{size}"
]`,
  },
  {
    id: 'render',
    label: 'Render',
    title: 'Request a static map URL',
    description:
      'Pick any of the 5 OpenFreeMap styles, center/bbox/auto viewport, dimensions, optional @2x retina scale, and format.',
    command: `curl -fsS \\
  "http://localhost:3000/v1/static/liberty/9.9937,53.5511,13/800x500.png" \\
  -o hamburg.png`,
    fileLabel: 'GET /v1/static/liberty/9.9937,53.5511,13/800x500.png',
    previewImage: '/images/examples/hamburg-liberty.webp',
    previewAlt: 'Hamburg rendered in liberty style',
  },
  {
    id: 'overlays',
    label: 'Overlays',
    title: 'Auto-fit markers & paths',
    description:
      'Combine repeatable markers, Lucide icons, routes, and filled polygons. Use position=auto to frame everything with padding.',
    command: `curl -fsS -G "http://localhost:3000/v1/static/liberty/auto/800x500.png" \\
  --data-urlencode "padding=55" \\
  --data-urlencode "path=stroke:2563eb|width:4|9.9699,53.5459|9.9841,53.5413|9.9978,53.5446|9.9924,53.5503|10.0069,53.5530" \\
  --data-urlencode "marker=9.9699,53.5459,color:16a34a,label:S" \\
  --data-urlencode "marker=10.0069,53.5530,color:ef4444,label:E" \\
  -o route.png`,
    fileLabel: 'GET /v1/static/liberty/auto/800x500.png',
    previewImage: '/images/examples/hamburg-path-route.webp',
    previewAlt: 'Hamburg route and filled polygon with start and end markers',
  },
  {
    id: 'client',
    label: 'Client SDK',
    title: 'Build typed URLs in TypeScript',
    description:
      'Use zero-dependency @openmapshot/client to generate validated URLs with automatic polyline encoding and RDP simplification.',
    command: `import { MapStyle, createOpenMapShot } from '@openmapshot/client';

const maps = createOpenMapShot({ baseUrl: 'https://maps.example.com' });

const url = maps.automatic({
  style: MapStyle.LIBERTY,
  padding: 65,
  markers: [
    { position: [9.9924, 53.5503], shape: 'pin', color: '111827', fg: 'facc15', size: 'lg', icon: 'landmark' },
    { position: [9.9978, 53.5446], shape: 'circle', color: 'white', fg: '92400e', size: 'lg', icon: 'coffee' },
    { position: [9.9841, 53.5413], shape: 'none', color: 'e11d48', size: 'lg', icon: 'heart' },
  ],
});`,
    fileLabel: 'map.ts — @openmapshot/client',
    previewImage: '/images/examples/hamburg-markers-shapes.webp',
    previewAlt: 'Hamburg markers with pin, circle, and bare icon shapes',
  },
];

export function Walkthrough() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [copied, setCopied] = useState(false);

  const active = STEPS[activeIndex]!;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(active.command);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <SplitSection
      id="oms-walkthrough-title"
      eyebrow="Quickstart"
      title="From one Docker command to crisp static maps."
      aside={
        <div className="border-fd-border bg-fd-card overflow-hidden rounded-xl border">
          <div className="border-fd-border flex items-center justify-between gap-2 border-b px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex items-center gap-1.5" aria-hidden="true">
                <span className="bg-fd-border size-2.5 rounded-full" />
                <span className="bg-fd-border size-2.5 rounded-full" />
                <span className="bg-fd-border size-2.5 rounded-full" />
              </span>
              <span className="text-fd-muted-foreground truncate font-mono text-xs">
                {active.fileLabel}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="border-fd-border text-fd-muted-foreground hover:text-fd-foreground hover:bg-fd-accent inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors"
            >
              {copied ? (
                <>
                  <Check className="size-3.5 text-emerald-500" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="size-3.5" />
                  Copy
                </>
              )}
            </button>
          </div>

          <pre className="bg-fd-background/60 text-fd-foreground overflow-x-auto p-4 font-mono text-xs leading-relaxed">
            {active.command}
          </pre>

          {active.previewImage ? (
            <div className="border-fd-border bg-fd-muted/20 border-t">
              <div className="aspect-[8/5] w-full">
                <img
                  src={active.previewImage}
                  alt={active.previewAlt ?? active.title}
                  width={800}
                  height={500}
                  className="h-full w-full object-cover"
                />
              </div>
            </div>
          ) : (
            <pre className="border-fd-border bg-fd-card text-fd-muted-foreground overflow-x-auto border-t p-4 font-mono text-xs leading-relaxed">
              {active.terminalOutput}
            </pre>
          )}
        </div>
      }
    >
      <p>Walk through the core workflow — from booting the container to typed TypeScript URLs.</p>

      <div className="space-y-2 pt-1" role="tablist" aria-label="Quickstart steps">
        {STEPS.map((step, index) => {
          const isSelected = index === activeIndex;
          return (
            <button
              key={step.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveIndex(index)}
              className={`w-full cursor-pointer rounded-xl border p-3.5 text-left transition-colors ${
                isSelected
                  ? 'border-fd-primary bg-fd-card text-fd-foreground'
                  : 'border-fd-border/70 text-fd-muted-foreground hover:border-fd-border hover:bg-fd-card/50 bg-transparent'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className={`font-mono text-xs font-semibold ${
                    isSelected ? 'text-sky-500' : 'text-fd-muted-foreground'
                  }`}
                >
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className="text-fd-foreground text-sm font-semibold">{step.title}</span>
              </div>
              {isSelected && (
                <p className="text-fd-muted-foreground mt-1.5 pl-6 text-xs leading-relaxed">
                  {step.description}
                </p>
              )}
            </button>
          );
        })}
      </div>
    </SplitSection>
  );
}
