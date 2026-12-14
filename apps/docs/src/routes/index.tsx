import { createFileRoute, Link } from '@tanstack/react-router';
import { HomeLayout } from 'fumadocs-ui/layouts/home';
import {
  ArrowRight,
  Bot,
  Check,
  Code2,
  Copy,
  Layers,
  MapPin,
  Route as RouteIcon,
  Shield,
} from 'lucide-react';
import { useState } from 'react';

import { baseOptions } from '@/lib/layout.shared';

export const Route = createFileRoute('/')({
  component: Home,
});

const MAP_STYLES = [
  {
    id: 'liberty',
    label: 'liberty',
    description: 'Rich OpenStreetMap vector detail for general-purpose maps',
    image: '/images/examples/hamburg-liberty.png',
  },
  {
    id: 'bright',
    label: 'bright',
    description: 'High-contrast, crisp street styling with clear labels',
    image: '/images/examples/hamburg-bright.png',
  },
  {
    id: 'positron',
    label: 'positron',
    description: 'Minimal light basemap that lets markers and routes stand out',
    image: '/images/examples/hamburg-positron.png',
  },
  {
    id: 'dark',
    label: 'dark',
    description: 'Sleek dark-mode basemap for dashboards and night UIs',
    image: '/images/examples/hamburg-dark.png',
  },
  {
    id: 'fiord',
    label: 'fiord',
    description: 'Muted slate-blue styling ideal for data visualizations',
    image: '/images/examples/hamburg-fiord.png',
  },
] as const;

const FEATURES = [
  {
    icon: Layers,
    title: '5 OpenFreeMap Styles',
    description:
      'Render liberty, bright, positron, dark, or fiord in PNG, WebP, JPEG, or AVIF with optional @2x retina output.',
  },
  {
    icon: MapPin,
    title: 'Markers & Lucide Icons',
    description:
      'Place up to 50 markers via GET or 500 via POST with custom hex/named colors, shapes, labels, and Lucide icons.',
  },
  {
    icon: RouteIcon,
    title: 'Routes & Filled Polygons',
    description:
      'Draw repeatable polylines and polygons from raw coordinates or Google Encoded Polylines with auto-fit viewports.',
  },
  {
    icon: Code2,
    title: 'Zero-Dependency TS Client',
    description:
      'Use @openmapshot/client to build typed static map URLs with automatic polyline encoding and RDP simplification.',
  },
  {
    icon: Shield,
    title: 'Production Security Built In',
    description:
      'Lock down browser origins, authenticate backend calls with API keys, enforce IP rate limits, and cap concurrency.',
  },
  {
    icon: Bot,
    title: 'AI-Ready Documentation',
    description:
      'Every docs page is exposed as clean Markdown (.md), plus /llms.txt and /llms-full.txt for coding agents.',
  },
] as const;

const OVERLAY_EXAMPLES = [
  {
    title: 'Multi-Marker Auto-Fit',
    description: 'Mixed pin sizes, colors, labels, and Lucide icons automatically framed.',
    image: '/images/examples/hamburg-markers-five.png',
    href: '/docs/api/markers-and-paths',
  },
  {
    title: 'Shapes & Foreground Colors',
    description: 'Combine pin, circle, and bare icon markers with custom fg colors.',
    image: '/images/examples/hamburg-markers-shapes.png',
    href: '/docs/api/markers-and-paths',
  },
  {
    title: 'Routes & Polygons',
    description: 'Stroke routes, translucent filled polygons, and start/end pins in one request.',
    image: '/images/examples/hamburg-path-route.png',
    href: '/docs/api/markers-and-paths',
  },
] as const;

const DOCKER_CMD = 'docker run --rm -p 3000:3000 ghcr.io/marcjulian/openmapshot:main';

function Home() {
  const [activeStyle, setActiveStyle] = useState<(typeof MAP_STYLES)[number]>(MAP_STYLES[0]);
  const [copiedDocker, setCopiedDocker] = useState(false);

  const copyDocker = async () => {
    await navigator.clipboard.writeText(DOCKER_CMD);
    setCopiedDocker(true);
    setTimeout(() => setCopiedDocker(false), 1800);
  };

  return (
    <HomeLayout {...baseOptions()}>
      <main className="mx-auto w-full max-w-6xl space-y-20 px-4 py-12 sm:px-6 sm:py-16">
        {/* Hero */}
        <section className="flex flex-col items-center space-y-6 text-center">
          <div className="border-fd-border bg-fd-card text-fd-muted-foreground inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-medium">
            <span className="size-2 rounded-full bg-sky-500" />
            Self-hosted static maps powered by OpenFreeMap &amp; MapLibre GL Native
          </div>

          <h1 className="text-fd-foreground max-w-3xl text-4xl leading-tight font-bold tracking-tight sm:text-5xl">
            Fast, self-hosted static map images.
          </h1>

          <p className="text-fd-muted-foreground max-w-2xl text-base leading-relaxed sm:text-lg">
            Render crisp PNG, WebP, JPEG, and AVIF static maps with markers, Lucide icons, routes,
            and polygons via a single HTTP request or zero-dependency TypeScript client.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link
              to="/docs/$"
              params={{ _splat: '' }}
              className="bg-fd-primary text-fd-primary-foreground inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90"
            >
              Get Started
              <ArrowRight className="size-4" />
            </Link>
            <Link
              to="/docs/$"
              params={{ _splat: 'playground' }}
              className="border-fd-border bg-fd-card text-fd-foreground hover:bg-fd-accent inline-flex items-center gap-2 rounded-lg border px-5 py-2.5 text-sm font-medium transition-colors"
            >
              URL Playground
            </Link>
            <a
              href="/llms.txt"
              className="border-fd-border text-fd-muted-foreground hover:text-fd-foreground hover:bg-fd-accent inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 font-mono text-sm transition-colors"
            >
              /llms.txt
            </a>
          </div>

          <div className="w-full max-w-2xl pt-2">
            <div className="border-fd-border bg-fd-card flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-left font-mono text-xs sm:text-sm">
              <span className="text-fd-foreground truncate">
                <span className="text-fd-muted-foreground mr-2 select-none">$</span>
                {DOCKER_CMD}
              </span>
              <button
                type="button"
                onClick={copyDocker}
                aria-label="Copy Docker command"
                className="border-fd-border text-fd-muted-foreground hover:text-fd-foreground hover:bg-fd-accent shrink-0 rounded-md border p-1.5 transition-colors"
              >
                {copiedDocker ? (
                  <Check className="size-4 text-emerald-500" />
                ) : (
                  <Copy className="size-4" />
                )}
              </button>
            </div>
          </div>
        </section>

        {/* Interactive Style Showcase */}
        <section className="space-y-4">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight">Five OpenFreeMap Styles</h2>
              <p className="text-fd-muted-foreground mt-1 text-sm">
                Switch styles below to preview real Hamburg renders (`9.9937,53.5511,13`,
                `800x500.png`).
              </p>
            </div>
            <div className="border-fd-border bg-fd-card flex flex-wrap gap-1.5 rounded-xl border p-1">
              {MAP_STYLES.map((style) => (
                <button
                  key={style.id}
                  type="button"
                  onClick={() => setActiveStyle(style)}
                  className={`rounded-lg px-3 py-1.5 font-mono text-xs transition-colors ${
                    activeStyle.id === style.id
                      ? 'bg-fd-primary text-fd-primary-foreground font-semibold'
                      : 'text-fd-muted-foreground hover:text-fd-foreground'
                  }`}
                >
                  {style.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-fd-border bg-fd-card overflow-hidden rounded-2xl border">
            <div className="border-fd-border text-fd-muted-foreground flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 font-mono text-xs">
              <span className="truncate">
                GET /v1/static/
                <span className="text-fd-foreground font-semibold">{activeStyle.id}</span>
                /9.9937,53.5511,13/800x500.png
              </span>
              <span className="text-fd-muted-foreground">{activeStyle.description}</span>
            </div>
            <div className="bg-fd-muted/30 aspect-[8/5] w-full">
              <img
                src={activeStyle.image}
                alt={`Hamburg rendered with ${activeStyle.label} style`}
                width={800}
                height={500}
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </section>

        {/* Feature Grid */}
        <section className="space-y-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Everything you need for static maps
            </h2>
            <p className="text-fd-muted-foreground mt-2 text-sm sm:text-base">
              No per-request tile billing, no proprietary SDK lock-in — deploy in a single
              container.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="border-fd-border bg-fd-card space-y-2.5 rounded-xl border p-5"
                >
                  <div className="border-fd-border bg-fd-background inline-flex size-9 items-center justify-center rounded-lg border text-sky-500">
                    <Icon className="size-4" />
                  </div>
                  <h3 className="text-fd-foreground font-semibold">{feature.title}</h3>
                  <p className="text-fd-muted-foreground text-sm leading-relaxed">
                    {feature.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Rendered Overlay Examples */}
        <section className="space-y-6">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight">Markers, Icons &amp; Paths</h2>
              <p className="text-fd-muted-foreground mt-1 text-sm">
                Auto-fit viewports frame every overlay cleanly with configurable padding.
              </p>
            </div>
            <Link
              to="/docs/$"
              params={{ _splat: 'api/markers-and-paths' }}
              className="text-fd-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
            >
              Read overlay docs
              <ArrowRight className="size-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {OVERLAY_EXAMPLES.map((example) => (
              <Link
                key={example.title}
                to="/docs/$"
                params={{ _splat: 'api/markers-and-paths' }}
                className="group border-fd-border bg-fd-card hover:border-fd-foreground/30 overflow-hidden rounded-xl border transition-colors"
              >
                <div className="bg-fd-muted/30 aspect-[8/5] overflow-hidden">
                  <img
                    src={example.image}
                    alt={example.title}
                    width={800}
                    height={500}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                </div>
                <div className="space-y-1 p-4">
                  <h3 className="text-fd-foreground text-sm font-semibold">{example.title}</h3>
                  <p className="text-fd-muted-foreground text-xs leading-relaxed">
                    {example.description}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </main>
    </HomeLayout>
  );
}
