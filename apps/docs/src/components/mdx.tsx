import defaultMdxComponents from 'fumadocs-ui/mdx';
import type { MDXComponents } from 'mdx/types';

import { EcosystemIcon } from './ecosystem-icon';
import { CopyAgentPromptButton } from './landing/agent-tools';
import { UrlBuilder } from './url-builder';

export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    CopyAgentPromptButton,
    EcosystemIcon,
    UrlBuilder,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
