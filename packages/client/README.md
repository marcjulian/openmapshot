# @openmapshot/client

Zero-dependency TypeScript client for building `openmapshot` static map image URLs.

## Usage

### Bound Client

```ts
import { MapStyle, createOpenMapShot } from '@openmapshot/client';

const openmapshot = createOpenMapShot({
  baseUrl: 'https://maps.example.com',
});

// 1. Center + zoom
const centerUrl = openmapshot.centered([9.9937, 53.5511], 13, {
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

// 2. Bounding box with padding
const bboxUrl = openmapshot.bounded([9.85, 53.48, 10.12, 53.62], {
  style: MapStyle.POSITRON,
  padding: [20, 40, 20, 40],
});
// https://maps.example.com/v1/static/positron/9.85,53.48,10.12,53.62/800x600.png?padding=20%2C40%2C20%2C40

// 3. Auto-fit overlays (markers + paths, auto-encoded with Google Polyline & RDP)
const autoUrl = openmapshot.automatic({
  style: MapStyle.BRIGHT,
  padding: 60,
  markers: [
    { position: [9.9699, 53.5459], color: 'green', label: 'S' },
    { position: [10.0069, 53.553], color: 'red', label: 'E' },
  ],
  paths: [
    {
      coordinates: [
        [9.9699, 53.5459],
        [9.9841, 53.5413],
        [9.9924, 53.5503],
        [10.0069, 53.553],
      ],
      stroke: '2563eb',
      width: 4,
    },
  ],
});
```

### Standalone Helpers

```ts
import { automatic, bounded, centered } from '@openmapshot/client';

const url = centered([9.9937, 53.5511], 13, {
  baseUrl: 'https://maps.example.com',
  style: 'fiord',
  format: 'avif',
});

const bboxUrl = bounded([9.85, 53.48, 10.12, 53.62], {
  baseUrl: 'https://maps.example.com',
  padding: 20,
});

const autoUrl = automatic({
  baseUrl: 'https://maps.example.com',
});
```

## Scripts

```bash
pnpm build
pnpm test
pnpm typecheck
```
