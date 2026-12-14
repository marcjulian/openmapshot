import type { ReactNode } from 'react';

export function CornerTicks() {
  return (
    <>
      <span
        aria-hidden="true"
        className="border-fd-border bg-fd-background pointer-events-none absolute -top-1 -left-1 size-2 border"
      />
      <span
        aria-hidden="true"
        className="border-fd-border bg-fd-background pointer-events-none absolute -top-1 -right-1 size-2 border"
      />
      <span
        aria-hidden="true"
        className="border-fd-border bg-fd-background pointer-events-none absolute -bottom-1 -left-1 size-2 border"
      />
      <span
        aria-hidden="true"
        className="border-fd-border bg-fd-background pointer-events-none absolute -right-1 -bottom-1 size-2 border"
      />
    </>
  );
}

interface SplitSectionProps {
  id: string;
  eyebrow?: string;
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}

export function SplitSection({ id, eyebrow, title, children, aside }: SplitSectionProps) {
  return (
    <section
      aria-labelledby={id}
      className="border-fd-border bg-fd-background relative border-y py-14 sm:py-16"
    >
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-12">
        <div className={aside ? 'space-y-4 lg:col-span-5' : 'space-y-4 lg:col-span-12'}>
          {eyebrow && (
            <p className="font-mono text-xs tracking-widest text-sky-500 uppercase">{eyebrow}</p>
          )}
          <h2 id={id} className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            {title}
          </h2>
          <div className="text-fd-muted-foreground space-y-4 text-sm leading-relaxed sm:text-base">
            {children}
          </div>
        </div>
        {aside && <div className="lg:col-span-7">{aside}</div>}
      </div>
    </section>
  );
}
