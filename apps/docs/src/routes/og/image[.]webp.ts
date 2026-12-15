import { createFileRoute } from '@tanstack/react-router';

import { generateLandingOGImage } from '@/lib/og';

export const Route = createFileRoute('/og/image.webp')({
  server: {
    handlers: {
      GET: () => generateLandingOGImage(),
    },
  },
});
