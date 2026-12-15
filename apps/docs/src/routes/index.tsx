import { createFileRoute, Link } from '@tanstack/react-router';
import { HomeLayout } from 'fumadocs-ui/layouts/home';
import { ArrowRight, Code2, Server, Shield, Zap } from 'lucide-react';
import { useState } from 'react';

import { AgentTools } from '@/components/landing/agent-tools';
import { Compare } from '@/components/landing/compare';
import { Faq } from '@/components/landing/faq';
import { Walkthrough } from '@/components/landing/walkthrough';
import { baseOptions } from '@/lib/layout.shared';

export const Route = createFileRoute('/')({
  component: Home,
});

const MAP_STYLES = [
  {
    id: 'liberty',
    label: 'liberty',
    description: 'Rich OpenStreetMap vector detail for general-purpose maps',
    image: '/images/examples/hamburg-liberty.webp',
  },
  {
    id: 'bright',
    label: 'bright',
    description: 'High-contrast, crisp street styling with clear labels',
    image: '/images/examples/hamburg-bright.webp',
  },
  {
    id: 'positron',
    label: 'positron',
    description: 'Minimal light basemap that lets markers and routes stand out',
    image: '/images/examples/hamburg-positron.webp',
  },
  {
    id: 'dark',
    label: 'dark',
    description: 'Sleek dark-mode basemap for dashboards and night UIs',
    image: '/images/examples/hamburg-dark.webp',
  },
  {
    id: 'fiord',
    label: 'fiord',
    description: 'Muted slate-blue styling ideal for data visualizations',
    image: '/images/examples/hamburg-fiord.webp',
  },
] as const;

const PILLARS = [
  {
    icon: Server,
    title: 'Self-hosted',
    description:
      'Runs in a single Docker container on your own CPU hardware. Zero per-request tile fees or vendor lock-in.',
  },
  {
    icon: Zap,
    title: 'Native & Fast',
    description:
      'MapLibre GL Native + sharp render crisp PNG, WebP, JPEG, and AVIF images at 1x or @2x without headless Chromium.',
  },
  {
    icon: Shield,
    title: 'Production-Ready',
    description:
      'Built-in origin allowlists, API key auth, IP rate limiting, bounded concurrency, and immutable CDN cache headers.',
  },
] as const;

const OVERLAY_EXAMPLES = [
  {
    title: 'Multi-Marker Auto-Fit',
    description: 'Mixed pin sizes, colors, labels, and Lucide icons automatically framed.',
    image: '/images/examples/hamburg-markers-five.webp',
  },
  {
    title: 'Shapes & Foreground Colors',
    description: 'Combine pin, circle, and bare icon markers with custom fg colors.',
    image: '/images/examples/hamburg-markers-shapes.webp',
  },
  {
    title: 'Routes & Polygons',
    description: 'Stroke routes, translucent filled polygons, and start/end pins in one request.',
    image: '/images/examples/hamburg-path-route.webp',
  },
] as const;

function Home() {
  const [activeStyle, setActiveStyle] = useState<(typeof MAP_STYLES)[number]>(MAP_STYLES[0]);

  return (
    <HomeLayout {...baseOptions()}>
      <main className="mx-auto w-full max-w-6xl sm:px-6 sm:py-12">
        {/* Framed Hero Card */}
        <section className="border-fd-border bg-fd-card relative overflow-hidden border-b px-4 py-10 sm:border sm:px-10 sm:py-16">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(var(--color-fd-border)_1px,transparent_1px)] bg-size-[20px_20px] opacity-40"
          />

          <div className="relative flex flex-col items-center space-y-6 text-center">
            <div className="border-fd-border bg-fd-background text-fd-muted-foreground inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 rounded-sm border px-3.5 py-1 text-xs font-medium">
              <span className="size-2 rounded-full bg-sky-500" />
              <span>Open-source static maps powered by</span>
              <a
                href="https://openfreemap.org/"
                target="_blank"
                rel="noreferrer"
                className="text-fd-foreground decoration-fd-border hover:decoration-fd-foreground underline underline-offset-2 transition-colors"
              >
                OpenFreeMap
              </a>
              <span>&amp;</span>
              <a
                href="https://github.com/maplibre/maplibre-native"
                target="_blank"
                rel="noreferrer"
                className="text-fd-foreground decoration-fd-border hover:decoration-fd-foreground underline underline-offset-2 transition-colors"
              >
                MapLibre GL Native
              </a>
            </div>

            <h1 className="text-fd-foreground max-w-3xl text-4xl leading-[1.1] font-bold tracking-tight text-balance sm:text-5xl">
              Fast, self-hosted static map images.
            </h1>

            <p className="text-fd-muted-foreground max-w-2xl text-base leading-relaxed sm:text-lg">
              Render crisp PNG, WebP, JPEG, and AVIF static maps with markers, Lucide icons, routes,
              and polygons via a single HTTP request or zero-dependency TypeScript client.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link
                to="/docs"
                className="bg-fd-primary text-fd-primary-foreground inline-flex items-center gap-2 rounded-sm px-6 py-2.5 text-sm font-medium transition-opacity hover:opacity-90"
              >
                Get started
                <ArrowRight className="size-4" />
              </Link>
              <Link
                to="/docs/$"
                params={{ _splat: 'playground' }}
                className="border-fd-border bg-fd-background text-fd-foreground hover:bg-fd-accent inline-flex items-center gap-2 rounded-sm border px-5 py-2.5 text-sm font-medium transition-colors"
              >
                <Code2 className="size-4 text-sky-500" />
                URL Playground
              </Link>
            </div>
          </div>

          {/* Interactive 5-Style Preview */}
          <div className="border-fd-border bg-fd-background relative mt-10 overflow-hidden border">
            <div className="border-fd-border flex flex-col justify-between gap-2 border-b px-4 py-2.5 sm:flex-row sm:items-center">
              <span className="text-fd-muted-foreground truncate font-mono text-xs">
                GET /v1/static/
                <span className="text-fd-foreground font-semibold">{activeStyle.id}</span>
                /9.9937,53.5511,13/1000x625@2x.webp
              </span>
              <div className="flex flex-wrap gap-1">
                {MAP_STYLES.map((style) => (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => setActiveStyle(style)}
                    className={`cursor-pointer rounded-sm px-2.5 py-1 font-mono text-xs transition-colors ${
                      activeStyle.id === style.id
                        ? 'bg-fd-primary text-fd-primary-foreground font-semibold'
                        : 'text-fd-muted-foreground hover:bg-fd-accent hover:text-fd-foreground'
                    }`}
                  >
                    {style.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="bg-fd-muted/30 aspect-8/5 w-full">
              <img
                src={activeStyle.image}
                alt={`Hamburg rendered with ${activeStyle.label} style`}
                width={1000}
                height={625}
                className="h-full w-full object-cover"
              />
            </div>
            <div className="border-fd-border text-fd-muted-foreground flex items-center justify-between gap-2 border-t px-4 py-2 text-xs">
              <span>{activeStyle.description}</span>
              <span className="shrink-0 font-mono">Hamburg · 1000×625 @2x WebP</span>
            </div>
          </div>
        </section>

        {/* Continuous Architectural Rail (Features through FAQ) */}
        <div className="border-fd-border sm:border-x sm:border-dashed">
          <section className="mx-auto py-14 sm:py-20">
            <div className="mx-auto max-w-2xl space-y-3 px-4 pb-12 text-center sm:px-8">
              <h2 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
                Five vector styles, markers, and paths in one container.
              </h2>
              <p className="text-fd-muted-foreground text-sm sm:text-base">
                Everything needed for static map images on your own infrastructure, with a
                zero-dependency TypeScript client to build URLs.
              </p>
            </div>

            <div className="border-fd-border bg-fd-card relative border-y">
              <ul className="divide-fd-border grid grid-cols-1 divide-y md:grid-cols-3 md:divide-x md:divide-y-0">
                {PILLARS.map((pillar) => {
                  const Icon = pillar.icon;
                  return (
                    <li key={pillar.title} className="space-y-2.5 p-6">
                      <div className="border-fd-border bg-fd-background inline-flex size-9 items-center justify-center rounded-sm border text-sky-500">
                        <Icon className="size-4" />
                      </div>
                      <h3 className="text-fd-foreground font-semibold">{pillar.title}</h3>
                      <p className="text-fd-muted-foreground text-sm leading-relaxed">
                        {pillar.description}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Rendered Overlay Showcase */}
            <div className="space-y-5 px-4 pt-12 sm:px-8">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
                <div>
                  <h3 className="text-lg font-semibold tracking-tight">
                    Markers, Icons &amp; Paths
                  </h3>
                  <p className="text-fd-muted-foreground text-sm">
                    Auto-fit viewports frame pins, Lucide icons, routes, and filled polygons
                    cleanly.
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
                    className="group border-fd-border bg-fd-card hover:border-fd-foreground/30 overflow-hidden border transition-colors"
                  >
                    <div className="bg-fd-muted/30 aspect-8/5 overflow-hidden">
                      <img
                        src={example.image}
                        alt={example.title}
                        width={800}
                        height={500}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                    </div>
                    <div className="space-y-1 p-4">
                      <h4 className="text-fd-foreground text-sm font-semibold">{example.title}</h4>
                      <p className="text-fd-muted-foreground text-xs leading-relaxed">
                        {example.description}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>

          {/* Split Sections */}
          <AgentTools />
          <Walkthrough />
          <Compare />
          <Faq />
        </div>

        {/* Footer */}
        <footer className="border-fd-border bg-fd-secondary/50 dark:bg-fd-muted/35 text-fd-muted-foreground flex flex-col items-center justify-between gap-4 border-t px-4 py-8 text-xs sm:flex-row sm:border sm:px-10">
          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
            <span className="text-fd-foreground font-semibold">OpenMapShot</span>
            <span>·</span>
            <span>MIT License · Powered by</span>
            <a
              href="https://openfreemap.org/"
              target="_blank"
              rel="noreferrer"
              className="hover:text-fd-foreground decoration-fd-border underline underline-offset-2"
            >
              OpenFreeMap
            </a>
            <span>(</span>
            <a
              href="https://github.com/hyperknot/openfreemap"
              target="_blank"
              rel="noreferrer"
              className="hover:text-fd-foreground decoration-fd-border underline underline-offset-2"
            >
              GitHub
            </a>
            <span>) &amp;</span>
            <a
              href="https://github.com/maplibre/maplibre-native"
              target="_blank"
              rel="noreferrer"
              className="hover:text-fd-foreground decoration-fd-border underline underline-offset-2"
            >
              MapLibre GL Native
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-mono">
            <Link to="/docs" className="hover:text-fd-foreground">
              Docs
            </Link>
            <Link
              to="/docs/$"
              params={{ _splat: 'playground' }}
              className="hover:text-fd-foreground"
            >
              Playground
            </Link>
            <a href="/llms.txt" className="hover:text-fd-foreground">
              llms.txt
            </a>
            <a href="/openapi.json" className="hover:text-fd-foreground">
              openapi.json
            </a>
            <a
              href="https://github.com/marcjulian/openmapshot"
              target="_blank"
              rel="noreferrer"
              className="hover:text-fd-foreground"
            >
              GitHub
            </a>
          </div>
        </footer>
      </main>
    </HomeLayout>
  );
}
