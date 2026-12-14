import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';

import { SplitSection } from './split-section';

export const FAQ_ITEMS: ReadonlyArray<{ question: string; answer: ReactNode }> = [
  {
    question: 'Does openmapshot require a GPU?',
    answer:
      'No. The official Docker image bundles Mesa software rendering and Xvfb, so MapLibre GL Native renders smoothly on standard CPU-only VPS or container hosts.',
  },
  {
    question: 'Where do map tiles come from? Can I use my own tile server?',
    answer: (
      <>
        By default, openmapshot fetches styles and vector tiles from{' '}
        <a
          href="https://openfreemap.org/"
          target="_blank"
          rel="noreferrer"
          className="text-fd-foreground decoration-fd-border hover:decoration-fd-foreground underline underline-offset-2"
        >
          OpenFreeMap
        </a>{' '}
        (<code>https://tiles.openfreemap.org</code>). Set <code>OPENFREEMAP_BASE_URL</code> to point
        at your own{' '}
        <a
          href="https://github.com/hyperknot/openfreemap"
          target="_blank"
          rel="noreferrer"
          className="text-fd-foreground decoration-fd-border hover:decoration-fd-foreground underline underline-offset-2"
        >
          self-hosted OpenFreeMap
        </a>{' '}
        or compatible vector tile server.
      </>
    ),
  },
  {
    question: 'How should I cache rendered images in production?',
    answer:
      'GET /v1/static responses include Cache-Control: public, max-age=86400, immutable. Put Cloudflare, Bunny, Fastly, or Nginx/Caddy in front of openmapshot so repeated map URLs are served from cache without re-rendering.',
  },
  {
    question: 'How do I prevent other websites from hotlinking my server?',
    answer:
      'Configure ALLOWED_ORIGINS (supports exact domains and subdomain wildcards like *.example.com) for browser <img> embeds, API_KEY for backend server-to-server calls, and RATE_LIMIT_MAX + MAX_CONCURRENT_RENDERS to cap traffic spikes.',
  },
  {
    question: 'When should I use GET vs. POST /v1/static?',
    answer:
      'Use GET /v1/static for direct <img> tags, social cards, and CDN-cached embeds (up to 50 markers and 20 paths). Use POST /v1/static for backend rendering or large payloads (up to 1 MB JSON, 500 markers, and 100 paths).',
  },
  {
    question: 'How is OpenStreetMap attribution handled?',
    answer:
      'openmapshot automatically renders a crisp OpenFreeMap © OpenStreetMap badge in the bottom-right corner by default. You can reposition it (bottomleft, topleft, topright) or disable it with attribution=false if you show attribution elsewhere in your UI.',
  },
];

export function Faq() {
  return (
    <SplitSection
      id="oms-faq-title"
      eyebrow="FAQ"
      title="Hosting, caching, and data."
      aside={
        <div className="divide-fd-border border-fd-border bg-fd-card divide-y rounded-xl border">
          {FAQ_ITEMS.map((item) => (
            <details key={item.question} className="group p-4 sm:p-5">
              <summary className="text-fd-foreground flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium sm:text-base">
                <span>{item.question}</span>
                <Plus className="text-fd-muted-foreground size-4 shrink-0 transition-transform duration-200 group-open:rotate-45" />
              </summary>
              <p className="text-fd-muted-foreground mt-3 text-sm leading-relaxed">{item.answer}</p>
            </details>
          ))}
        </div>
      }
    >
      <p>Common questions about running openmapshot in production, tile sources, and security.</p>
      <Link
        to="/docs/$"
        params={{ _splat: 'faq' }}
        className="text-fd-primary inline-flex items-center text-sm font-medium hover:underline"
      >
        View full FAQ in docs →
      </Link>
    </SplitSection>
  );
}
