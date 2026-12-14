import { RouteResult } from './routing';
import { TransitRouteResult } from './transitRouting';

export interface ChildRouteUrlParams {
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  transport: 'walk' | 'transit';
  fromName?: string;
  toName?: string;
}

export interface ChildNavStep {
  id: string;
  index: number;
  icon: string;
  title: string;
  subtitle: string;
}

function parseLatLngPair(raw: string | null): [number, number] | null {
  if (!raw) return null;
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 2) return null;
  const [lat, lng] = parts;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return [lat, lng];
}

export function isChildUrlMode(search?: string): boolean {
  if (typeof window === 'undefined' && search === undefined) return false;
  const qs = search ?? window.location.search;
  return new URLSearchParams(qs).get('mode') === 'child';
}

export function parseChildRouteUrlParams(search?: string): ChildRouteUrlParams | null {
  if (typeof window === 'undefined' && search === undefined) return null;
  const qs = search ?? window.location.search;
  const params = new URLSearchParams(qs);
  if (params.get('mode') !== 'child') return null;

  const fromPair = parseLatLngPair(params.get('from'));
  const toPair = parseLatLngPair(params.get('to'));
  if (!fromPair || !toPair) return null;

  const transportRaw = params.get('transport');
  const transport: 'walk' | 'transit' = transportRaw === 'walk' ? 'walk' : 'transit';

  return {
    fromLat: fromPair[0],
    fromLng: fromPair[1],
    toLat: toPair[0],
    toLng: toPair[1],
    transport,
    fromName: params.get('fromName') || undefined,
    toName: params.get('toName') || undefined
  };
}

export function buildChildShareUrl(params: {
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  transport: 'walk' | 'transit';
  fromName?: string;
  toName?: string;
}): string {
  const base = typeof window !== 'undefined'
    ? `${window.location.origin}${window.location.pathname}`
    : 'https://safepath.app/';
  const url = new URL(base);
  url.searchParams.set('mode', 'child');
  url.searchParams.set('from', `${params.fromLat.toFixed(5)},${params.fromLng.toFixed(5)}`);
  url.searchParams.set('to', `${params.toLat.toFixed(5)},${params.toLng.toFixed(5)}`);
  url.searchParams.set('transport', params.transport);
  if (params.fromName && params.fromName.trim().length > 0) {
    url.searchParams.set('fromName', params.fromName.trim());
  }
  if (params.toName && params.toName.trim().length > 0) {
    url.searchParams.set('toName', params.toName.trim());
  }
  return url.toString();
}

export function clearChildParamsFromUrl(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  ['mode', 'from', 'to', 'transport', 'fromName', 'toName'].forEach((k) => url.searchParams.delete(k));
  const cleanSearch = url.searchParams.toString();
  const nextUrl = `${url.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${url.hash}`;
  window.history.replaceState({}, document.title, nextUrl);
}

export function buildChildNavigationSteps(params: {
  travelMode: 'walk' | 'transit';
  routeA: RouteResult | null;
  transitRoute: TransitRouteResult | null;
  startName?: string;
  endName?: string;
}): ChildNavStep[] {
  const startLabel = params.startName || 'výchozího bodu';
  const endLabel = params.endName || 'Cíl cesty';

  if (params.travelMode === 'transit' && params.transitRoute && !params.transitRoute.isShortWalkFaster) {
    const t = params.transitRoute;
    const isMetro = /metro/i.test(t.lineLabel);
    const transitIcon = isMetro ? '🚇' : (/bus/i.test(t.lineLabel) ? '🚌' : '🚋');
    return [
      {
        id: 'child-step-1',
        index: 1,
        icon: '🚶',
        title: `1. Jdi ${t.walk1Minutes} min na zastávku ${t.boardStop.name}`,
        subtitle: `Chůze po chodníku (${t.walk1Meters} m) směrem k nástupní zastávce`
      },
      {
        id: 'child-step-2',
        index: 2,
        icon: transitIcon,
        title: `2. Jeď ${t.lineLabel} směr ${t.alightStop.name}`,
        subtitle: `${t.rideMinutes} min jízdy (+ cca ${t.waitMinutes} min čekání) • Vystup na ${t.alightStop.name}`
      },
      {
        id: 'child-step-3',
        index: 3,
        icon: '🏁',
        title: `3. Dojdi ${t.walk2Minutes} min do cíle (${endLabel})`,
        subtitle: `Závěrečný pěší úsek (${t.walk2Meters} m) až ke vchodu`
      }
    ];
  }

  if (params.routeA) {
    const r = params.routeA;
    const rawSteps = Array.isArray(r.navigationSteps) ? r.navigationSteps : [];
    const streetNames: string[] = [];
    for (const s of rawSteps) {
      const candidate = String((s as any).streetName || (s as any).name || '').trim();
      if (candidate && candidate !== 'chodník' && !streetNames.includes(candidate)) {
        streetNames.push(candidate);
      }
    }

    if (streetNames.length >= 2) {
      const midNames = streetNames.slice(0, 2).join(' → ');
      return [
        {
          id: 'child-walk-1',
          index: 1,
          icon: '🚶',
          title: `1. Vyraz pěšky ulicí ${streetNames[0]}`,
          subtitle: `Od místa ${startLabel} po bezpečném chodníku`
        },
        {
          id: 'child-walk-2',
          index: 2,
          icon: '🛡️',
          title: `2. Pokračuj přes ${midNames}`,
          subtitle: `Celková délka ${r.distance.toFixed(2)} km • cca ${r.duration} min chůze`
        },
        {
          id: 'child-walk-3',
          index: 3,
          icon: '🏁',
          title: `3. Dojdi do cíle: ${endLabel}`,
          subtitle: 'Po příchodu potvrď zeleným tlačítkem dole'
        }
      ];
    }

    return [
      {
        id: 'child-walk-only-1',
        index: 1,
        icon: '🚶',
        title: `1. Jdi ${r.duration} min pěšky do ${endLabel}`,
        subtitle: `Od ${startLabel} (${r.distance.toFixed(2)} km) po doporučeném koridoru`
      },
      {
        id: 'child-walk-only-2',
        index: 2,
        icon: '🏁',
        title: `2. V cíli potvrď bezpečný příchod`,
        subtitle: `${endLabel} • Zelené tlačítko dole`
      }
    ];
  }

  return [
    {
      id: 'child-loading',
      index: 1,
      icon: '⏳',
      title: '1. Načítám tvou bezpečnou trasu…',
      subtitle: 'Za chvilku uvidíš postup krok za krokem'
    }
  ];
}
