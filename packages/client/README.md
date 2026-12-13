# @openmapshot/client

Zero-dependency TypeScript client for building `openmapshot` static map image URLs.

## Usage

### Bound Client

```ts
import { MapStyle, createOpenMapShot } from '@openmapshot/client';

const openmapshot = createOpenMapShot({
  baseUrl: 'https://maps.example.com',
});

const imageUrl = openmapshot.centered([9.9937, 53.5511], 13, {
  style: MapStyle.LIBERTY,
  width: 800,
  height: 500,
  hiDPI: true,
  format: 'webp',
  bearing: 20,
  pitch: 30,
  attribution: 'bottomright',
});
// https://maps.example.com/v1/static/liberty/9.9937,53.5511,13,20,30/800x500@2x.webp
```

### Standalone Helper

```ts
import { centered } from '@openmapshot/client';

const imageUrl = centered([9.9937, 53.5511], 13, {
  baseUrl: 'https://maps.example.com',
  style: 'fiord',
  format: 'avif',
});
```

## Scripts

```bash
pnpm build
pnpm test
pnpm typecheck
```
