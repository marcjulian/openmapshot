import { createFileRoute } from '@tanstack/react-router';

import { DocsPageView, getDocsHead, preloadDocsPage } from '@/lib/docs-page';

export const Route = createFileRoute('/docs/')({
  component: DocsIndexPage,
  loader: () => preloadDocsPage([]),
  head: ({ loaderData }) => getDocsHead(loaderData),
});

function DocsIndexPage() {
  const data = Route.useLoaderData();
  return <DocsPageView data={data} />;
}
