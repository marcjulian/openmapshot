import { createFileRoute } from '@tanstack/react-router';

import { DocsPageView, getDocsHead, preloadDocsPage } from '@/lib/docs-page';

export const Route = createFileRoute('/docs/$')({
  component: DocsSplatPage,
  loader: async ({ params }) => {
    const slugs = params._splat?.split('/').filter(Boolean) ?? [];
    return preloadDocsPage(slugs);
  },
  head: ({ loaderData }) => getDocsHead(loaderData),
});

function DocsSplatPage() {
  const data = Route.useLoaderData();
  return <DocsPageView data={data} />;
}
