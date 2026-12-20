import { ImageZoom, Lightbox, type ImageZoomProps } from 'fumadocs-ui/components/image-zoom';
import defaultMdxComponents from 'fumadocs-ui/mdx';
import type { MDXComponents } from 'mdx/types';

import { cn } from '@/lib/cn';

import { EcosystemIcon } from './ecosystem-icon';
import { CopyAgentPromptButton } from './landing/agent-tools';
import { UrlBuilder } from './url-builder';

export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    img: ({ className, ...props }) => (
      <ImageZoom {...(props as ImageZoomProps)} className={cn('rounded-lg', className)} />
    ),
    CopyAgentPromptButton,
    EcosystemIcon,
    ImageZoom,
    Lightbox,
    UrlBuilder,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
