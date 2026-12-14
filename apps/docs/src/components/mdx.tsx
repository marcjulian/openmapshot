import defaultMdxComponents from 'fumadocs-ui/mdx';
import type { MDXComponents } from 'mdx/types';

import { CopyAgentPromptButton } from './landing/agent-tools';
import { UrlBuilder } from './url-builder';

export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    CopyAgentPromptButton,
    UrlBuilder,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
