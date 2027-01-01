import { useMemo } from 'react';
import { GoogleMap, MarkerF } from '@react-google-maps/api';
import { ExternalLink } from '@/components/icons';
import { GOOGLE_MAPS_KEY, useGoogleMaps } from '@/hooks/useGoogleMaps';
import { cn } from '@/lib/utils';

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  label: string;
  /** Short text on the pin, for example "D" for the driver. */
  letter?: string;
}

export const directionsUrl = (to: { lat: number; lng: number } | string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    typeof to === 'string' ? to : `${to.lat},${to.lng}`,
  )}`;

interface LiveMapProps {
  points: MapPoint[];
  className?: string;
  onSelect?: (id: string) => void;
}

function GoogleLiveMap({ points, onSelect }: LiveMapProps) {
  const { isLoaded, loadError } = useGoogleMaps();
  const first = points[0];
  if (loadError) return <OpenMap points={points} />;
  if (!isLoaded) return <div className="h-full w-full animate-pulse bg-muted" />;
  return (
    <GoogleMap
      mapContainerStyle={{ width: '100%', height: '100%' }}
      center={{ lat: first.lat, lng: first.lng }}
      zoom={14}
      options={{ disableDefaultUI: true, zoomControl: true }}
      onLoad={(map) => {
        if (points.length < 2) return;
        const bounds = new google.maps.LatLngBounds();
        points.forEach((point) => bounds.extend({ lat: point.lat, lng: point.lng }));
        map.fitBounds(bounds, 60);
      }}
    >
      {points.map((point) => (
        <MarkerF
          key={point.id}
          position={{ lat: point.lat, lng: point.lng }}
          title={point.label}
          label={point.letter}
          onClick={() => onSelect?.(point.id)}
        />
      ))}
    </GoogleMap>
  );
}

/** Needs no key. It can mark one place, so the first point gets the pin. */
function OpenMap({ points }: LiveMapProps) {
  const src = useMemo(() => {
    const lats = points.map((point) => point.lat);
    const lngs = points.map((point) => point.lng);
    const pad = 0.008;
    const box = [Math.min(...lngs) - pad, Math.min(...lats) - pad, Math.max(...lngs) + pad, Math.max(...lats) + pad];
    return `https://www.openstreetmap.org/export/embed.html?bbox=${box.map((n) => n.toFixed(5)).join('%2C')}&layer=mapnik&marker=${points[0].lat.toFixed(5)}%2C${points[0].lng.toFixed(5)}`;
  }, [points]);
  return <iframe title={`Map showing ${points[0].label}`} src={src} className="h-full w-full border-0" loading="lazy" />;
}

export function LiveMap({ points, className, onSelect }: LiveMapProps) {
  if (points.length === 0) return null;
  return (
    <div className="space-y-2">
      <div className={cn('h-72 w-full overflow-hidden rounded-xl border', className)}>
        {GOOGLE_MAPS_KEY ? <GoogleLiveMap points={points} onSelect={onSelect} /> : <OpenMap points={points} />}
      </div>
      <a
        className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
        href={`https://www.google.com/maps/search/?api=1&query=${points[0].lat},${points[0].lng}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        Open {points[0].label.toLowerCase()} in Google Maps <ExternalLink className="h-3 w-3" />
      </a>
    </div>
  );
}
