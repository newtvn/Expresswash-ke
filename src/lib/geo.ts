export interface LatLng {
  lat: number;
  lng: number;
}

/** Straight-line distance. Roads are longer, so show it as "about". */
export function distanceKm(a: LatLng, b: LatLng): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Nearest stop first, then the nearest to that one. Stops without a location stay last, in their order. */
export function nearestFirst<T extends { position?: LatLng }>(start: LatLng, stops: T[]): T[] {
  const open = stops.filter((stop) => stop.position);
  const sorted: T[] = [];
  let here = start;
  while (open.length > 0) {
    let best = 0;
    open.forEach((stop, index) => {
      if (distanceKm(here, stop.position!) < distanceKm(here, open[best].position!)) best = index;
    });
    const [next] = open.splice(best, 1);
    sorted.push(next);
    here = next.position!;
  }
  return [...sorted, ...stops.filter((stop) => !stop.position)];
}

export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}
