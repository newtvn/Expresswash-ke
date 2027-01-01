import { useJsApiLoader } from '@react-google-maps/api';

const LIBRARIES: ('places')[] = ['places'];

export const GOOGLE_MAPS_KEY: string = import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '';

/** One set of options for every map: the loader refuses a second, different set. */
export function useGoogleMaps() {
  return useJsApiLoader({ googleMapsApiKey: GOOGLE_MAPS_KEY, libraries: LIBRARIES });
}
