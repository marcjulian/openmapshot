import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';

import { appName, gitConfig } from './shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
          <img
            src="/logo-light.svg"
            alt="openmapshot logo"
            width={22}
            height={22}
            className="dark:hidden"
          />
          <img
            src="/logo-dark.svg"
            alt="openmapshot logo"
            width={22}
            height={22}
            className="hidden dark:block"
          />
          <span>{appName}</span>
        </span>
      ),
    },
    links: [
      {
        text: 'Docs',
        url: '/docs',
        active: 'nested-url',
      },
      {
        text: 'API',
        url: '/docs/api/get-static-map',
      },
      {
        text: 'Client SDK',
        url: '/docs/client',
      },
      {
        text: 'Playground',
        url: '/docs/playground',
      },
    ],
    githubUrl: `https://github.com/${gitConfig.user}/${gitConfig.repo}`,
  };
}
