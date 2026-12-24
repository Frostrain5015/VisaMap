import views from './data/map-views.json';
import { findDestination } from './destinations';
export interface MapViewport {
  id: string;
  center: [number, number];
  zoom: number;
}
/** Presentation catalog only: never changes residence identity or entry eligibility. */
export function residenceViewport(jurisdictionId: string | null): MapViewport {
  const place = findDestination(jurisdictionId ?? '');
  const region = place?.region.split(' · ')[0];
  const view = views.find(
    (v) =>
      v.region === region &&
      (v.minimumLatitude === undefined || (place?.center[1] ?? 0) >= v.minimumLatitude) &&
      (v.maximumLatitude === undefined || (place?.center[1] ?? 0) < v.maximumLatitude),
  );
  return view
    ? { id: view.id, center: [view.center[0], view.center[1]], zoom: view.zoom }
    : { id: 'world', center: [10, 15], zoom: 0.9 };
}
