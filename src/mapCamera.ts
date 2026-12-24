export interface CameraCenter {
  lng: number;
  lat: number;
}
const north = 80;
const south = -60;
const mercatorY = (latitude: number): number =>
  (1 - Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360)) / Math.PI) / 2;
const latitudeAt = (y: number): number =>
  (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
/** Limit the visible latitude band without bounding or wrapping the horizontal camera. */
export function constrainMapCamera(
  center: CameraCenter,
  requestedZoom: number,
  height: number,
): { center: CameraCenter; zoom: number } {
  const minY = mercatorY(north),
    maxY = mercatorY(south);
  const zoom = Math.min(
    7,
    Math.max(0.7, requestedZoom, Math.log2(Math.max(1, height) / (512 * (maxY - minY)))),
  );
  const halfHeight = Math.max(0, height) / (2 * 512 * 2 ** zoom);
  const y = Math.min(
    maxY - halfHeight,
    Math.max(minY + halfHeight, mercatorY(Math.max(south, Math.min(north, center.lat)))),
  );
  return { center: { lng: center.lng, lat: latitudeAt(y) }, zoom };
}
export function nearestWorldLongitude(longitude: number, cameraLongitude: number): number {
  return longitude + 360 * Math.round((cameraLongitude - longitude) / 360);
}
