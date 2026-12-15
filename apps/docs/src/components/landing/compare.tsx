import { Check, Minus, X } from 'lucide-react';

import { SplitSection } from './split-section';

type Status = 'yes' | 'no' | 'partial';

interface CellValue {
  status: Status;
  note?: string;
}

interface CompareRow {
  title: string;
  sub: string;
  openmapshot: CellValue;
  hosted: CellValue;
  browser: CellValue;
}

const ROWS: readonly CompareRow[] = [
  {
    title: 'Self-hosted',
    sub: 'Runs in your own Docker container',
    openmapshot: { status: 'yes' },
    hosted: { status: 'no', note: 'SaaS only' },
    browser: { status: 'yes' },
  },
  {
    title: 'No per-request billing',
    sub: 'Predictable infrastructure cost',
    openmapshot: { status: 'yes' },
    hosted: { status: 'no', note: 'Per 1k loads' },
    browser: { status: 'yes' },
  },
  {
    title: 'Zero tile-server ops',
    sub: 'OpenFreeMap ready out of the box',
    openmapshot: { status: 'yes', note: 'Or custom URL' },
    hosted: { status: 'yes' },
    browser: { status: 'partial', note: 'DIY setup' },
  },
  {
    title: 'Native rendering',
    sub: 'MapLibre GL Native + sharp',
    openmapshot: { status: 'yes', note: 'No Chromium' },
    hosted: { status: 'yes' },
    browser: { status: 'no', note: 'Heavy browser' },
  },
  {
    title: 'Markers, icons & paths',
    sub: 'Lucide icons, shapes, polygons, auto-fit',
    openmapshot: { status: 'yes', note: 'GET & POST' },
    hosted: { status: 'yes' },
    browser: { status: 'partial', note: 'Custom HTML/JS' },
  },
  {
    title: 'Modern formats & @2x',
    sub: 'PNG, WebP, JPEG, AVIF output',
    openmapshot: { status: 'yes' },
    hosted: { status: 'partial', note: 'Usually PNG/JPG' },
    browser: { status: 'partial', note: 'PNG/JPG/WebP' },
  },
  {
    title: 'Production guardrails',
    sub: 'Origin allowlist, API keys, rate limits',
    openmapshot: { status: 'yes', note: 'Built in' },
    hosted: { status: 'yes' },
    browser: { status: 'no', note: 'Build yourself' },
  },
];

function StatusCell({ cell, highlight = false }: { cell: CellValue; highlight?: boolean }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-0.5 text-center`}>
      {cell.status === 'yes' && (
        <Check className={`size-4 ${highlight ? 'text-sky-500' : 'text-emerald-500'}`} />
      )}
      {cell.status === 'partial' && <Minus className="size-4 text-amber-500" />}
      {cell.status === 'no' && <X className="text-fd-muted-foreground/60 size-4" />}
      {cell.note && (
        <span className="text-fd-muted-foreground text-[11px] leading-tight">{cell.note}</span>
      )}
    </div>
  );
}

export function Compare() {
  return (
    <SplitSection
      id="oms-compare-title"
      eyebrow="Comparison"
      title="How OpenMapShot compares."
      tone="muted"
      aside={
        <div className="space-y-3">
          <div className="border-fd-border bg-fd-background dark:bg-fd-card overflow-x-auto border">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-fd-border text-fd-muted-foreground border-b font-mono text-xs">
                  <th className="p-3.5 font-medium">Capability</th>
                  <th className="text-fd-foreground bg-sky-500/5 p-3.5 text-center font-semibold">
                    OpenMapShot
                  </th>
                  <th className="p-3.5 text-center font-medium">Hosted APIs</th>
                  <th className="p-3.5 text-center font-medium">Headless Browser</th>
                </tr>
              </thead>
              <tbody className="divide-fd-border divide-y">
                {ROWS.map((row) => (
                  <tr key={row.title}>
                    <td className="p-3.5">
                      <div className="text-fd-foreground font-medium">{row.title}</div>
                      <div className="text-fd-muted-foreground text-xs">{row.sub}</div>
                    </td>
                    <td className="bg-sky-500/5 p-3.5">
                      <StatusCell cell={row.openmapshot} highlight />
                    </td>
                    <td className="p-3.5">
                      <StatusCell cell={row.hosted} />
                    </td>
                    <td className="p-3.5">
                      <StatusCell cell={row.browser} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-fd-muted-foreground text-xs leading-relaxed">
            <strong className="text-fd-foreground font-medium">Hosted APIs:</strong> Mapbox Static
            Images, Google Maps Static, MapTiler Static.
            <br />
            <strong className="text-fd-foreground font-medium">Headless Browser:</strong> Custom
            Playwright / Puppeteer screenshot workers.
          </p>
        </div>
      }
    >
      <p>
        Skip per-request map API bills without maintaining a headless Chromium fleet or hosting your
        own vector tile pipeline.
      </p>
    </SplitSection>
  );
}
