import { ImageResponse } from 'takumi-js/response';

import mapPreviewSrc from '@/assets/hamburg-fiord-og.webp?inline';

import { appName } from './shared';

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

const CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=86400, immutable',
};

function OpenMapShotLogo({ size = 36 }: { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 3h2a2 2 0 0 1 2 2v2" stroke="#f1f5f9" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" stroke="#f1f5f9" />
      <path d="M3 7V5a2 2 0 0 1 2-2h2" stroke="#f1f5f9" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" stroke="#f1f5f9" />
      <path d="M12 11h.01" stroke="#38bdf8" />
      <path
        d="M8 11a4 4 0 0 1 8 0c0 2.497-2.77 5.097-3.7 5.9a.5.5 0 0 1-.6 0C10.77 16.096 8 13.496 8 11"
        stroke="#38bdf8"
      />
    </svg>
  );
}

function DocsBackdropMapSvg() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="520"
      height="550"
      viewBox="0 0 520 550"
      fill="none"
    >
      {/* Architectural lat/lon grid */}
      <g stroke="rgba(148, 163, 184, 0.09)" strokeWidth="1">
        <path d="M60 0 V550" />
        <path d="M160 0 V550" />
        <path d="M260 0 V550" />
        <path d="M360 0 V550" />
        <path d="M460 0 V550" />
        <path d="M0 90 H520" />
        <path d="M0 190 H520" />
        <path d="M0 290 H520" />
        <path d="M0 390 H520" />
        <path d="M0 490 H520" />
      </g>

      {/* Topographic contour rings */}
      <g stroke="rgba(56, 189, 248, 0.14)" strokeWidth="1.5">
        <path d="M150 550 C175 435, 225 350, 315 290 C385 244, 445 205, 520 130" />
        <path d="M220 550 C245 455, 295 385, 375 335 C430 300, 475 268, 520 218" />
        <path d="M295 550 C320 480, 365 425, 430 385 C468 362, 495 340, 520 310" />
        <path d="M85 550 C115 410, 175 305, 275 235 C355 180, 425 130, 520 45" />
      </g>

      {/* Subtle route & marker accent */}
      <path
        d="M210 410 C255 375, 290 315, 345 290 C395 268, 430 230, 465 170"
        stroke="rgba(56, 189, 248, 0.45)"
        strokeWidth="2.5"
        strokeDasharray="6 6"
        strokeLinecap="round"
      />
      <circle cx="210" cy="410" r="6" fill="rgba(56, 189, 248, 0.65)" />
      <circle cx="345" cy="290" r="14" fill="rgba(56, 189, 248, 0.14)" />
      <circle cx="345" cy="290" r="6" fill="#38bdf8" />
      <circle cx="465" cy="170" r="18" fill="rgba(56, 189, 248, 0.14)" />
      <circle cx="465" cy="170" r="7" fill="#38bdf8" />
    </svg>
  );
}

export function LandingOGTemplate() {
  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        padding: 40,
        backgroundColor: '#09090b',
        backgroundImage:
          'radial-gradient(circle at 86% 14%, rgba(56, 189, 248, 0.18), transparent 44%), radial-gradient(circle at 12% 88%, rgba(14, 165, 233, 0.1), transparent 40%)',
        fontFamily: 'Geist, sans-serif',
        color: '#fafafa',
      }}
    >
      <div
        style={{
          position: 'relative',
          display: 'flex',
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'stretch',
          width: '100%',
          height: '100%',
          padding: 44,
          gap: 40,
          backgroundColor: 'rgba(15, 17, 22, 0.92)',
          border: '1px solid #27272a',
          borderRadius: 16,
          overflow: 'hidden',
        }}
      >
        {/* Left column: Brand + Value prop */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            flex: 1,
          }}
        >
          {/* Brand header */}
          <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <OpenMapShotLogo size={40} />
            <span
              style={{
                fontSize: 30,
                fontWeight: 700,
                letterSpacing: '-0.025em',
                color: '#f8fafc',
              }}
            >
              {appName}
            </span>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginLeft: 8,
                padding: '6px 12px',
                borderRadius: 999,
                backgroundColor: 'rgba(56, 189, 248, 0.12)',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                color: '#7dd3fc',
                fontSize: 14,
                fontFamily: 'monospace',
              }}
            >
              OPEN SOURCE
            </div>
          </div>

          {/* Hero headline & subtitle */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div
              style={{
                fontSize: 54,
                fontWeight: 700,
                lineHeight: 1.08,
                letterSpacing: '-0.03em',
                color: '#fafafa',
              }}
            >
              Fast, self-hosted static map images.
            </div>
            <div
              style={{
                fontSize: 22,
                lineHeight: 1.45,
                color: '#a1a1aa',
              }}
            >
              PNG, WebP, JPEG, and AVIF maps with markers, Lucide icons, routes, and polygons,
              powered by OpenFreeMap &amp; MapLibre GL Native.
            </div>
          </div>

          {/* Feature chips */}
          <div style={{ display: 'flex', flexDirection: 'row', gap: 8 }}>
            {['GET & POST /v1/static', '5 Vector Styles', '@openmapshot/client'].map((chip) => (
              <div
                key={chip}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '7px 12px',
                  borderRadius: 8,
                  backgroundColor: '#13161d',
                  border: '1px solid #27272a',
                  color: '#d4d4d8',
                  fontSize: 14,
                  fontFamily: 'monospace',
                }}
              >
                {chip}
              </div>
            ))}
          </div>
        </div>

        {/* Right column: Rendered Static Map Viewport Card */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            width: 452,
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              width: '100%',
              borderRadius: 14,
              border: '1px solid #27272a',
              backgroundColor: '#0b0e14',
              overflow: 'hidden',
              boxShadow: '0 24px 48px rgba(0, 0, 0, 0.45)',
            }}
          >
            {/* Viewport top bar */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                padding: '11px 14px',
                borderBottom: '1px solid #27272a',
                backgroundColor: '#11141c',
                fontFamily: 'monospace',
                fontSize: 13,
                color: '#a1a1aa',
              }}
            >
              <div
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 999,
                  backgroundColor: '#38bdf8',
                }}
              />
              <span>GET /v1/static/fiord/auto/640x400@2x.webp</span>
            </div>

            {/* Rendered OpenMapShot map with markers, route & polygon */}
            <img
              src={mapPreviewSrc}
              width={450}
              height={281}
              style={{
                width: '100%',
                height: 281,
                objectFit: 'cover',
              }}
            />

            {/* Viewport bottom bar */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '10px 14px',
                borderTop: '1px solid #27272a',
                backgroundColor: '#11141c',
                fontFamily: 'monospace',
                fontSize: 12,
                color: '#71717a',
              }}
            >
              <span>Hamburg · fiord · custom markers</span>
              <span style={{ color: '#94a3b8' }}>640×400 @2x</span>
            </div>
          </div>
        </div>

        {/* Bottom sky accent line */}
        <div
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            height: 4,
            backgroundImage:
              'linear-gradient(90deg, #0ea5e9 0%, #38bdf8 55%, rgba(56, 189, 248, 0.1) 100%)',
          }}
        />
      </div>
    </div>
  );
}

export interface DocsOGProps {
  title: string;
  description?: string;
  section?: string;
  url?: string;
}

export function DocsOGTemplate({
  title,
  description,
  section = 'Documentation',
  url,
}: DocsOGProps) {
  const titleFontSize = title.length > 28 ? 54 : 64;

  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        padding: 40,
        backgroundColor: '#09090b',
        backgroundImage:
          'radial-gradient(circle at 88% 12%, rgba(56, 189, 248, 0.16), transparent 46%), radial-gradient(circle at 8% 92%, rgba(14, 165, 233, 0.08), transparent 38%)',
        fontFamily: 'Geist, sans-serif',
        color: '#fafafa',
      }}
    >
      <div
        style={{
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          width: '100%',
          height: '100%',
          padding: '44px 52px',
          backgroundColor: 'rgba(15, 17, 22, 0.92)',
          border: '1px solid #27272a',
          borderRadius: 16,
          overflow: 'hidden',
        }}
      >
        {/* Subtle topographic backdrop on right side */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            display: 'flex',
            width: 520,
            height: 550,
            opacity: 0.9,
          }}
        >
          <DocsBackdropMapSvg />
        </div>

        {/* Top header bar */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            width: '100%',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <OpenMapShotLogo size={36} />
            <span
              style={{
                fontSize: 26,
                fontWeight: 700,
                letterSpacing: '-0.02em',
                color: '#f8fafc',
              }}
            >
              {appName}
            </span>
            <span style={{ fontSize: 24, color: '#3f3f46' }}>/</span>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '6px 14px',
                borderRadius: 999,
                backgroundColor: 'rgba(56, 189, 248, 0.12)',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                color: '#7dd3fc',
                fontSize: 16,
                fontWeight: 500,
              }}
            >
              {section}
            </div>
          </div>

          {url && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '7px 14px',
                borderRadius: 8,
                backgroundColor: 'rgba(24, 24, 27, 0.9)',
                border: '1px solid #27272a',
                color: '#a1a1aa',
                fontSize: 15,
                fontFamily: 'monospace',
              }}
            >
              {url}
            </div>
          )}
        </div>

        {/* Main title & description */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
            maxWidth: 840,
          }}
        >
          <div
            style={{
              fontSize: titleFontSize,
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: '-0.03em',
              color: '#fafafa',
            }}
          >
            {title}
          </div>
          {description && (
            <div
              style={{
                fontSize: 27,
                lineHeight: 1.42,
                color: '#a1a1aa',
              }}
            >
              {description}
            </div>
          )}
        </div>

        {/* Bottom footer bar */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: 22,
            borderTop: '1px solid #27272a',
            fontFamily: 'monospace',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 9,
                height: 9,
                borderRadius: 999,
                backgroundColor: '#38bdf8',
              }}
            />
            <span style={{ fontSize: 18, color: '#e4e4e7' }}>openmapshot.dev</span>
          </div>
          <span style={{ fontSize: 16, color: '#71717a' }}>
            Self-Hosted Static Map API · Powered by OpenFreeMap
          </span>
        </div>

        {/* Bottom sky accent line */}
        <div
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            height: 4,
            backgroundImage:
              'linear-gradient(90deg, #0ea5e9 0%, #38bdf8 55%, rgba(56, 189, 248, 0.1) 100%)',
          }}
        />
      </div>
    </div>
  );
}

export function getDocsSectionLabel(slugs: string[]): string {
  const first = slugs[0];
  if (first === 'api') return 'API Reference';
  if (first === 'client') return 'TypeScript Client';
  if (first === 'self-hosting' || first === 'configuration' || first === 'faq') {
    return 'Deployment & Ops';
  }
  if (first === 'playground' || first === 'ai-agents' || first === 'ecosystem') return 'Tools';
  return 'Documentation';
}

export function generateLandingOGImage() {
  return new ImageResponse(<LandingOGTemplate />, {
    width: OG_WIDTH,
    height: OG_HEIGHT,
    format: 'webp',
    headers: CACHE_HEADERS,
  });
}

export function generateDocsOGImage(props: DocsOGProps) {
  return new ImageResponse(<DocsOGTemplate {...props} />, {
    width: OG_WIDTH,
    height: OG_HEIGHT,
    format: 'webp',
    headers: CACHE_HEADERS,
  });
}
