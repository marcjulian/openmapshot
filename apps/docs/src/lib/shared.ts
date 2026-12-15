import { createGetUrl } from 'fumadocs-core/source';

export const appName = 'OpenMapShot';
export const docsRoute = '/docs';
export const docsImageRoute = '/og/docs';
export const landingImageRoute = '/og/image.webp';

export const gitConfig = {
  user: 'marcjulian',
  repo: 'openmapshot',
  branch: 'main',
};

const getImageUrl = createGetUrl(docsImageRoute);

export function getPageImageUrl(page: { slugs: string[]; locale?: string }) {
  const segments = [...page.slugs, 'image.webp'];

  return { segments, url: getImageUrl(segments, page.locale) };
}
