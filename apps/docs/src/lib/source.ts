import { llms, loader } from 'fumadocs-core/source';
import { defineDocs } from 'fumadocs-mdx/macro';
import {
  BookOpen,
  Bot,
  Braces,
  CircleQuestionMark,
  Code,
  Compass,
  FileCode,
  HeartPulse,
  Image,
  MapPin,
  Package,
  Palette,
  Rocket,
  Send,
  Server,
  Shield,
  SlidersHorizontal,
  Terminal,
  type LucideIcon,
} from 'lucide-react';
import { createElement } from 'react';

import { docsRoute } from './shared';

const SIDEBAR_ICONS: Record<string, LucideIcon> = {
  BookOpen,
  Bot,
  Braces,
  CircleQuestionMark,
  Code,
  Compass,
  FileCode,
  HeartPulse,
  Image,
  MapPin,
  Package,
  Palette,
  Rocket,
  Send,
  Server,
  Shield,
  SlidersHorizontal,
  Terminal,
};

const docs = defineDocs({
  dir: 'content/docs',
});

export const docsClient = docs.client();

export const source = loader({
  source: docs.toFumadocsSource(),
  baseUrl: docsRoute,
  icon(icon) {
    if (!icon) return;
    const Icon = SIDEBAR_ICONS[icon];
    if (Icon) return createElement(Icon);
  },
});

export const docsLlms = llms(source, {
  renderPage: async (page) => `# ${page.data.title} (${page.url})

${await page.data.getText('processed')}`,
});
