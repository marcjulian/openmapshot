import type { ReactNode } from 'react';

interface SplitSectionProps {
  id: string;
  eyebrow?: string;
  title: string;
  tone?: 'default' | 'muted';
  children: ReactNode;
  aside?: ReactNode;
}

export function SplitSection({
  id,
  eyebrow,
  title,
  tone = 'default',
  children,
  aside,
}: SplitSectionProps) {
  return (
    <section
      aria-labelledby={id}
      className={`relative px-4 py-12 sm:px-10 sm:py-16 ${
        tone === 'muted' ? 'bg-fd-secondary/75 dark:bg-fd-muted/50' : 'bg-fd-background'
      }`}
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
