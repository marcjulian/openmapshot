import { Bot, Check, Copy, FileCode2, FileText } from 'lucide-react';
import { useState } from 'react';

import { SplitSection } from './split-section';

const AGENTS = ['Claude Code', 'Codex', 'Cursor', 'OpenCode'] as const;

export function buildAgentPrompt(origin: string) {
  const base = origin.replace(/\/+$/, '');
  return `Help me add static map images to this project with OpenMapShot, a self-hosted static map API powered by OpenFreeMap.

Read the OpenMapShot documentation index at ${base}/llms.txt and the OpenAPI 3.1 contract at ${base}/openapi.json. Review this project and follow its existing conventions. Ask which map style, dimensions, or overlays (markers/paths) I need if anything is unclear.

Use the OpenMapShot server URL already configured for this project, or follow ${base}/docs/quick-start.md to run the Docker container locally on port 3000. Prefer @openmapshot/client for typed GET URLs or POST /v1/static for large overlays, and verify the integration renders a valid image.`;
}

export function CopyAgentPromptButton({ compact = false }: { compact?: boolean }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://openmapshot.dev';
    await navigator.clipboard.writeText(buildAgentPrompt(origin));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={handleCopy}
        className={`border-fd-border bg-fd-card text-fd-foreground hover:bg-fd-accent inline-flex cursor-pointer items-center gap-2 rounded-sm border font-medium transition-colors ${
          compact ? 'px-4 py-2 text-xs' : 'px-5 py-2.5 text-sm'
        }`}
      >
        {copied ? (
          <>
            <Check className="size-4 text-emerald-500" />
            Prompt copied!
          </>
        ) : (
          <>
            <Copy className="size-4 text-sky-500" />
            Copy agent prompt
          </>
        )}
      </button>
      <span className="text-fd-muted-foreground text-xs">For {AGENTS.join(', ')}</span>
    </div>
  );
}

export function AgentTools() {
  return (
    <SplitSection
      id="oms-agent-title"
      eyebrow="AI-First Docs"
      title="Let your coding agent wire up static maps."
      tone="muted"
      aside={
        <div className="border-fd-border bg-fd-background dark:bg-fd-card space-y-4 border p-5">
          <div className="border-fd-border flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div className="text-fd-foreground inline-flex items-center gap-2 font-mono text-xs">
              <Bot className="size-4 text-sky-500" />
              Machine-readable contracts
            </div>
            <span className="rounded-sm bg-sky-500/10 px-2.5 py-0.5 font-mono text-[11px] text-sky-500">
              Accept: text/markdown
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <a
              href="/llms.txt"
              className="group border-fd-border bg-fd-card/70 dark:bg-fd-background hover:border-fd-foreground/30 rounded-sm border p-3 transition-colors"
            >
              <div className="text-fd-foreground flex items-center gap-2 font-mono text-xs font-semibold">
                <FileText className="size-3.5 text-sky-500" />
                /llms.txt
              </div>
              <p className="text-fd-muted-foreground mt-1 text-xs">
                Index linking every doc page as Markdown
              </p>
            </a>
            <a
              href="/llms-full.txt"
              className="group border-fd-border bg-fd-card/70 dark:bg-fd-background hover:border-fd-foreground/30 rounded-sm border p-3 transition-colors"
            >
              <div className="text-fd-foreground flex items-center gap-2 font-mono text-xs font-semibold">
                <FileText className="size-3.5 text-sky-500" />
                /llms-full.txt
              </div>
              <p className="text-fd-muted-foreground mt-1 text-xs">
                Complete docs dump in one request
              </p>
            </a>
            <a
              href="/openapi.json"
              className="group border-fd-border bg-fd-card/70 dark:bg-fd-background hover:border-fd-foreground/30 rounded-sm border p-3 transition-colors"
            >
              <div className="text-fd-foreground flex items-center gap-2 font-mono text-xs font-semibold">
                <FileCode2 className="size-3.5 text-sky-500" />
                /openapi.json
              </div>
              <p className="text-fd-muted-foreground mt-1 text-xs">
                OpenAPI 3.1 contract for GET &amp; POST
              </p>
            </a>
          </div>
        </div>
      }
    >
      <p>
        Paste a single prompt into your coding agent. It reads our <code>/llms.txt</code> index,
        individual <code>.md</code> docs pages, and <code>/openapi.json</code> schema to integrate{' '}
        <code>@openmapshot/client</code> or <code>POST /v1/static</code> cleanly into your stack.
      </p>
      <CopyAgentPromptButton />
    </SplitSection>
  );
}
