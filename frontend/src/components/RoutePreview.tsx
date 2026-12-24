import clsx from 'clsx';
import { useId } from 'react';
import { formatDistance, haversineDistanceKm, isValidCoordinate } from '../lib/geo';

interface Point {
  latitude: number;
  longitude: number;
}

interface RoutePreviewProps {
  pickup?: Point | null;
  destination?: Point | null;
  theme?: 'light' | 'dark';
  className?: string;
  caption?: string;
  showDistance?: boolean;
  emptyHint?: string;
}

interface Palette {
  bg: string;
  block: string;
  park: string;
  water: string;
  road: string;
  roadOpacity: number;
  ink: string;
  gridOpacity: number;
  tag: string;
  tagText: string;
  destTag: string;
  destTagText: string;
  pin: string;
  pinStroke: string;
  pinInner: string;
  pickup: string;
  route: string;
  routeHalo: string;
  chip: string;
  emptyChip: string;
}

const PALETTES: Record<'light' | 'dark', Palette> = {
  light: {
    bg: '#ECE8E0',
    block: '#E2DDD3',
    park: '#D6E3D8',
    water: '#D3E1E8',
    road: '#FAF8F4',
    roadOpacity: 0.95,
    ink: '#171C23',
    gridOpacity: 0.045,
    tag: '#171C23',
    tagText: '#FFFFFF',
    destTag: '#FFFFFF',
    destTagText: '#171C23',
    pin: '#171C23',
    pinStroke: '#FFFFFF',
    pinInner: '#F97316',
    pickup: '#F97316',
    route: '#F97316',
    routeHalo: '#FAF8F4',
    chip: 'bg-white/90 text-ink ring-ink/5',
    emptyChip: 'bg-white/90 text-ink/60 ring-ink/5',
  },
  dark: {
    bg: '#1C2530',
    block: '#222D39',
    park: '#203530',
    water: '#1C3340',
    road: '#2A3745',
    roadOpacity: 0.9,
    ink: '#FFFFFF',
    gridOpacity: 0.04,
    tag: '#F97316',
    tagText: '#171C23',
    destTag: '#F8F5EF',
    destTagText: '#171C23',
    pin: '#F8F5EF',
    pinStroke: '#1C2530',
    pinInner: '#F97316',
    pickup: '#F97316',
    route: '#FB9650',
    routeHalo: '#1C2530',
    chip: 'bg-white/10 text-white ring-white/10',
    emptyChip: 'bg-white/10 text-white/60 ring-white/10',
  },
};

const WIDTH = 440;
const HEIGHT = 260;
const PAD_X = 58;
// The SVG uses preserveAspectRatio="slice", so wide short containers crop the
// top and bottom of the viewBox. Generous vertical padding keeps the pickup
// label, pins and drop-off tag inside the visible area at every card size.
const PAD_TOP = 100;
const PAD_BOTTOM = 60;

function projectPoints(pickup: Point | null, destination: Point | null) {
  if (pickup && destination) {
    const minLat = Math.min(pickup.latitude, destination.latitude);
    const maxLat = Math.max(pickup.latitude, destination.latitude);
    const minLng = Math.min(pickup.longitude, destination.longitude);
    const maxLng = Math.max(pickup.longitude, destination.longitude);

    const latSpan = Math.max((maxLat - minLat) * 1.45, 0.014);
    const lngSpan = Math.max((maxLng - minLng) * 1.45, 0.014);
    const centerLat = (minLat + maxLat) / 2;
    const centerLng = (minLng + maxLng) / 2;

    const map = (point: Point) => ({
      x: PAD_X + ((point.longitude - (centerLng - lngSpan / 2)) / lngSpan) * (WIDTH - PAD_X * 2),
      y:
        PAD_TOP +
        (1 - (point.latitude - (centerLat - latSpan / 2)) / latSpan) *
          (HEIGHT - PAD_TOP - PAD_BOTTOM),
    });

    return { pickup: map(pickup), destination: map(destination) };
  }

  return {
    pickup: pickup ? { x: WIDTH * 0.44, y: HEIGHT * 0.54 } : null,
    destination: destination ? { x: WIDTH * 0.56, y: HEIGHT * 0.55 } : null,
  };
}

export function RoutePreview({
  pickup,
  destination,
  theme = 'light',
  className,
  caption,
  showDistance = true,
  emptyHint = 'Enter pickup and drop-off coordinates to preview the route',
}: RoutePreviewProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const palette = PALETTES[theme];

  const validPickup =
    pickup && isValidCoordinate(pickup.latitude, pickup.longitude) ? pickup : null;
  const validDestination =
    destination && isValidCoordinate(destination.latitude, destination.longitude)
      ? destination
      : null;

  const points = projectPoints(validPickup, validDestination);
  const distanceKm =
    validPickup && validDestination ? haversineDistanceKm(validPickup, validDestination) : null;

  let routePath: string | null = null;
  if (points.pickup && points.destination) {
    const { x: x1, y: y1 } = points.pickup;
    const { x: x2, y: y2 } = points.destination;
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const curve = 0.16;
    const controlX = midX - dy * curve;
    const controlY = midY + dx * curve;
    routePath = `M ${x1} ${y1} Q ${controlX} ${controlY} ${x2} ${y2}`;
  }

  const hasAnyPoint = Boolean(points.pickup || points.destination);

  return (
    <div
      className={clsx(
        'relative isolate overflow-hidden rounded-2xl bg-[#ECE8E0]',
        theme === 'dark' && 'bg-[#1C2530]',
        className,
      )}
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label={
          distanceKm !== null
            ? `Route preview, direct distance ${formatDistance(distanceKm)}`
            : 'Route preview map'
        }
        className="h-full w-full"
      >
        <defs>
          <pattern id={`grid-${uid}`} width="28" height="28" patternUnits="userSpaceOnUse">
            <path
              d="M 28 0 L 0 0 0 28"
              fill="none"
              stroke={palette.ink}
              strokeOpacity={palette.gridOpacity}
              strokeWidth="1"
            />
          </pattern>
          <filter id={`soft-${uid}`} x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#000000" floodOpacity="0.22" />
          </filter>
        </defs>

        <rect width={WIDTH} height={HEIGHT} fill={palette.bg} />
        <rect width={WIDTH} height={HEIGHT} fill={`url(#grid-${uid})`} />

        {/* Stylised city blocks, park and water */}
        <g>
          <rect x="14" y="18" width="96" height="52" rx="11" fill={palette.block} />
          <rect x="302" y="168" width="122" height="74" rx="13" fill={palette.block} />
          <rect x="178" y="176" width="72" height="48" rx="9" fill={palette.block} />
          <rect x="330" y="24" width="96" height="52" rx="13" fill={palette.park} />
          <ellipse cx="62" cy="224" rx="64" ry="38" fill={palette.water} />
          <rect x="12" y="112" width="44" height="44" rx="8" fill={palette.block} />
        </g>

        {/* Stylised road network */}
        <g fill="none" strokeLinecap="round">
          <path
            d="M-20 124 C 70 96, 140 142, 230 118 S 380 84, 470 108"
            stroke={palette.road}
            strokeWidth="22"
            opacity={palette.roadOpacity}
          />
          <path
            d="M-20 124 C 70 96, 140 142, 230 118 S 380 84, 470 108"
            stroke={palette.ink}
            strokeOpacity="0.08"
            strokeWidth="1.2"
            strokeDasharray="7 9"
          />
          <path
            d="M152 -20 C 140 60, 182 120, 166 200 S 140 262, 160 300"
            stroke={palette.road}
            strokeWidth="14"
            opacity={palette.roadOpacity}
          />
          <path
            d="M310 -20 C 298 70, 338 130, 322 280"
            stroke={palette.road}
            strokeWidth="12"
            opacity={palette.roadOpacity}
          />
          <path
            d="M-10 218 C 90 204, 150 190, 260 204 S 390 222, 460 186"
            stroke={palette.road}
            strokeWidth="16"
            opacity={palette.roadOpacity}
          />
          <path
            d="M-10 42 C 80 50, 170 28, 250 44 S 380 60, 460 35"
            stroke={palette.road}
            strokeWidth="8"
            opacity={palette.roadOpacity}
          />
          <path
            d="M96 -10 C 108 70, 92 140, 112 270"
            stroke={palette.road}
            strokeWidth="7"
            opacity={palette.roadOpacity}
          />
        </g>

        {/* Radius rings when only pickup is set */}
        {points.pickup && !points.destination ? (
          <g transform={`translate(${points.pickup.x}, ${points.pickup.y})`}>
            <circle r="58" fill="none" stroke={palette.pickup} strokeOpacity="0.08" strokeWidth="1.5" />
            <circle r="38" fill="none" stroke={palette.pickup} strokeOpacity="0.16" strokeWidth="1.5" />
            <circle r="22" fill={palette.pickup} fillOpacity="0.08" />
          </g>
        ) : null}

        {/* Route line */}
        {routePath ? (
          <g>
            <path
              d={routePath}
              fill="none"
              stroke={palette.routeHalo}
              strokeWidth="9"
              strokeLinecap="round"
              opacity="0.9"
            />
            <path
              d={routePath}
              fill="none"
              stroke={palette.route}
              strokeWidth="3.6"
              strokeLinecap="round"
              strokeDasharray="7 7"
              className="route-dash"
            />
          </g>
        ) : null}

        {/* Pickup marker */}
        {points.pickup ? (
          <g transform={`translate(${points.pickup.x}, ${points.pickup.y})`} filter={`url(#soft-${uid})`}>
            <circle r="15" fill={palette.routeHalo} />
            <circle r="10.5" fill={palette.pickup} />
            <circle r="3.8" fill={palette.routeHalo} />
            <g transform="translate(0, -33)">
              <rect x="-28" y="-11" width="56" height="22" rx="11" fill={palette.tag} />
              <text
                y="3.6"
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="800"
                letterSpacing="1.1"
                fill={palette.tagText}
                fontFamily="Plus Jakarta Sans Variable, sans-serif"
              >
                PICKUP
              </text>
            </g>
          </g>
        ) : null}

        {/* Destination pin */}
        {points.destination ? (
          <g transform={`translate(${points.destination.x}, ${points.destination.y})`} filter={`url(#soft-${uid})`}>
            <ellipse cx="0" cy="1.5" rx="8" ry="3" fill="#000000" opacity="0.18" />
            <path
              d="M0 0 C -6 -9, -14 -17, -14 -26 A 14 14 0 1 1 14 -26 C 14 -17, 6 -9, 0 0 Z"
              fill={palette.pin}
              stroke={palette.pinStroke}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <circle cx="0" cy="-26" r="5" fill={palette.pinInner} />
            <g transform="translate(0, -55)">
              <rect x="-32" y="-11" width="64" height="22" rx="11" fill={palette.destTag} />
              <text
                y="3.6"
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="800"
                letterSpacing="1.1"
                fill={palette.destTagText}
                fontFamily="Plus Jakarta Sans Variable, sans-serif"
              >
                DROP-OFF
              </text>
            </g>
          </g>
        ) : null}
      </svg>

      {caption ? (
        <span
          className={clsx(
            'pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] shadow-sm ring-1 backdrop-blur',
            palette.chip,
          )}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
          {caption}
        </span>
      ) : null}

      {showDistance && distanceKm !== null ? (
        <span
          className={clsx(
            'pointer-events-none absolute right-3 top-3 rounded-full px-2.5 py-1 font-mono text-[10.5px] font-semibold shadow-sm ring-1 backdrop-blur',
            palette.chip,
          )}
        >
          {formatDistance(distanceKm)} direct
        </span>
      ) : null}

      {!hasAnyPoint ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <span
            className={clsx(
              'rounded-full px-3.5 py-1.5 text-center text-[11px] font-bold shadow-sm ring-1 backdrop-blur',
              palette.emptyChip,
            )}
          >
            {emptyHint}
          </span>
        </div>
      ) : null}
    </div>
  );
}
