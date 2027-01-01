import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { distanceKm, type LatLng } from '@/lib/geo';
import { getDriverById, updateDriverStatus, updateMyLocation } from '@/services/driverService';

type LocationState = 'off' | 'finding' | 'sharing' | 'blocked' | 'unavailable';

interface DriverPresence {
  ready: boolean;
  online: boolean;
  changing: boolean;
  setOnline: (online: boolean) => void;
  position?: LatLng;
  location: LocationState;
}

const Context = createContext<DriverPresence>({
  ready: false, online: false, changing: false, setOnline: () => {}, location: 'off',
});

const SEND_EVERY_MS = 15_000;
const STILL_HERE_MS = 60_000;
const MOVED_KM = 0.02;

/** Shares the driver's location while they are online and the page is open. */
export function DriverPresenceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isDriver = user?.role === 'driver';
  const [position, setPosition] = useState<LatLng>();
  const [location, setLocation] = useState<LocationState>('off');
  const sent = useRef<{ at: number; position: LatLng } | null>(null);
  const latest = useRef<LatLng>();

  const { data: driver, isPending } = useQuery({
    queryKey: ['driver', 'me', user?.id],
    queryFn: () => getDriverById(user!.id),
    enabled: isDriver,
  });
  const online = driver?.isOnline ?? false;

  const change = useMutation({
    mutationFn: async (next: boolean) => {
      const result = await updateDriverStatus(user!.id, next ? 'available' : 'offline');
      if (!result.success) throw new Error('That did not save. Check your connection and try again.');
    },
    onSuccess: (_, next) => {
      toast.success(next ? 'You are online' : 'You are offline. Your location is no longer shared.');
      queryClient.invalidateQueries({ queryKey: ['driver'] });
    },
    onError: (error) => toast.error(error.message),
  });

  useEffect(() => {
    if (!online || !isDriver) {
      setLocation('off');
      setPosition(undefined);
      sent.current = null;
      return;
    }
    if (!navigator.geolocation) {
      setLocation('unavailable');
      return;
    }

    const send = () => {
      const here = latest.current;
      if (!here) return;
      const last = sent.current;
      const now = Date.now();
      if (last && now - last.at < SEND_EVERY_MS) return;
      if (last && now - last.at < STILL_HERE_MS && distanceKm(last.position, here) < MOVED_KM) return;
      sent.current = { at: now, position: here };
      updateMyLocation(here.lat, here.lng).then((saved) => {
        if (!saved && sent.current?.at === now) sent.current = last;
      });
    };

    setLocation('finding');
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const here = { lat: coords.latitude, lng: coords.longitude };
        latest.current = here;
        setPosition(here);
        setLocation('sharing');
        send();
      },
      (error) => setLocation(error.code === error.PERMISSION_DENIED ? 'blocked' : 'finding'),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    const timer = setInterval(send, SEND_EVERY_MS);

    // Phones stop sharing when the screen sleeps, so keep it awake while online.
    let lock: WakeLockSentinel | undefined;
    let stopped = false;
    const stayAwake = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const next = await navigator.wakeLock?.request('screen');
        if (stopped) next?.release();
        else lock = next;
      } catch {
        // Battery saver can refuse. Sharing still works while the screen is on.
      }
    };
    stayAwake();
    document.addEventListener('visibilitychange', stayAwake);

    return () => {
      stopped = true;
      navigator.geolocation.clearWatch(watch);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', stayAwake);
      lock?.release();
      latest.current = undefined;
    };
  }, [online, isDriver]);

  const { mutate, isPending: changing } = change;
  const setOnline = useCallback((next: boolean) => mutate(next), [mutate]);
  const value = useMemo(
    () => ({ ready: !isPending, online, changing, setOnline, position, location }),
    [isPending, online, changing, setOnline, position, location],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useDriverPresence = () => useContext(Context);

// eslint-disable-next-line react-refresh/only-export-components
export const LOCATION_TEXT: Record<LocationState, string> = {
  off: 'Your location is not shared',
  finding: 'Finding your location',
  sharing: 'Customers on your route can see you coming',
  blocked: 'Location is blocked. Allow it for this site in your browser settings so customers can see you coming.',
  unavailable: 'This phone cannot share a location',
};
