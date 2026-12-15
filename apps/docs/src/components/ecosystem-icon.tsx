import {
  Archive,
  Crosshair,
  GitBranch,
  Layers,
  Map as MapIcon,
  MapPin,
  Navigation,
  Palette,
  Pentagon,
  Route,
  Search,
  Server,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import {
  type SimpleIcon as SimpleIconData,
  siAngular,
  siLeaflet,
  siMaplibre,
  siOpenstreetmap,
  siQgis,
  siReact,
} from 'simple-icons';

const BRAND_ICONS: Record<string, SimpleIconData> = {
  elbeui: siAngular,
  leaflet: siLeaflet,
  mapcn: siReact,
  maplibre: siMaplibre,
  openstreetmap: siOpenstreetmap,
  qgis: siQgis,
};

const LUCIDE_ICONS: Record<string, LucideIcon> = {
  openfreemap: MapIcon,
  protomaps: Archive,
  martin: Server,
  tileserver: Layers,
  opengeocode: Crosshair,
  nominatim: MapPin,
  photon: Sparkles,
  pelias: Search,
  valhalla: Route,
  osrm: Navigation,
  graphhopper: GitBranch,
  maputnik: Palette,
  turf: Pentagon,
};

export type EcosystemIconName = keyof typeof BRAND_ICONS | keyof typeof LUCIDE_ICONS;

export function EcosystemIcon({ name }: { name: EcosystemIconName }) {
  const brand = BRAND_ICONS[name];
  if (brand) {
    return (
      <svg fill="currentColor" role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
        <title>{brand.title}</title>
        <path d={brand.path} />
      </svg>
    );
  }

  const Icon = LUCIDE_ICONS[name];
  if (!Icon) return null;
  return <Icon />;
}
