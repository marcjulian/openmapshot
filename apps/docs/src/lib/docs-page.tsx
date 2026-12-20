import { notFound } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { Lightbox } from 'fumadocs-ui/components/image-zoom';
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
  MarkdownCopyButton,
} from 'fumadocs-ui/layouts/docs/page';
import { Suspense, use } from 'react';

import { useMDXComponents } from '@/components/mdx';
import { ViewOptionsPopover } from '@/components/page-actions';
import { getPageImageUrl, gitConfig } from '@/lib/shared';
import { docsClient, source } from '@/lib/source';

export interface DocsLoaderData {
  path: string;
  title: string;
  description?: string;
  markdownUrl: string;
  imageUrl: string;
}

export const loadDocsPageData = createServerFn({
  method: 'GET',
})
  .validator((slugs: string[]) => slugs)
  .handler(async ({ data: slugs }): Promise<DocsLoaderData> => {
    const page = source.getPage(slugs);
    if (!page) throw notFound();

    return {
      path: page.path,
      title: page.data.title,
      description: page.data.description,
      markdownUrl: `${page.url}.md`,
      imageUrl: getPageImageUrl(page).url,
    };
  });

export async function preloadDocsPage(slugs: string[]) {
  const data = await loadDocsPageData({ data: slugs });
  await docsClient.getPage(data.path)?.preload();
  return data;
}

export function getDocsHead(loaderData?: DocsLoaderData) {
  if (!loaderData) return { meta: [] };

  const title = `${loaderData.title} | OpenMapShot`;

  return {
    meta: [
      { title },
      ...(loaderData.description
        ? [
            { name: 'description', content: loaderData.description },
            { property: 'og:description', content: loaderData.description },
            { name: 'twitter:description', content: loaderData.description },
          ]
        : []),
      { property: 'og:title', content: title },
      { property: 'og:image', content: loaderData.imageUrl },
      { name: 'twitter:title', content: title },
      { name: 'twitter:image', content: loaderData.imageUrl },
    ],
  };
}

function DocsPageInner({ path, title, description, markdownUrl }: DocsLoaderData) {
  const page = docsClient.getPage(path);
  if (!page) throw new Error(`unknown page: ${path}`);

  const { toc } = use(page.load());
  const MDX = page.body;

  return (
    <DocsPage toc={toc}>
      <DocsTitle>{title}</DocsTitle>
      <DocsDescription>{description}</DocsDescription>
      <div className="-mt-4 flex flex-row items-center gap-2 border-b pb-6">
        <MarkdownCopyButton markdownUrl={markdownUrl} />
        <ViewOptionsPopover
          markdownUrl={markdownUrl}
          githubUrl={`https://github.com/${gitConfig.user}/${gitConfig.repo}/blob/${gitConfig.branch}/apps/docs/content/docs/${encodeURI(path)}`}
        />
      </div>
      <DocsBody>
        <Lightbox>
          <MDX components={useMDXComponents()} />
        </Lightbox>
      </DocsBody>
    </DocsPage>
  );
}

export function DocsPageView({ data }: { data: DocsLoaderData }) {
  return (
    <Suspense>
      <DocsPageInner {...data} />
    </Suspense>
  );
}
