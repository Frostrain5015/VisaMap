import { LoadingState, Presence, reducedMotion, useReducedMotion } from './Motion';
import { useEffect, useRef, useState } from 'react';
import { Map as MapLibre, Marker as LibreMarker, Popup, LngLat, setWorkerUrl } from 'maplibre-gl';
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { GeoJSONSource, Map as LibreMap, Marker } from 'maplibre-gl';
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { Globe2, Minus, Plus, RotateCcw } from 'lucide-react';
import { allDestinations, findDestination, flagCodeFor } from '../destinations';
import { isPersistentFlag } from '../mapPresentation';
import { flagAnchor } from '../mapGeometry';
import { residenceViewport } from '../mapViewport';
import { constrainMapCamera, nearestWorldLongitude } from '../mapCamera';
import { journeyCountryColor, journeyRoutes, journeyCityRoutes, tourRoutes } from '../journeyMap';
import { MapColorMotion } from '../mapColorMotion';
import type { CityLocation } from '../model/v2';
import type { JourneyMapPresentation, TourPoint } from '../journeyMap';
import { STATUS } from '../domain';
import type { AccessStatus, Destination } from '../domain';

// Bundle the module worker explicitly so its URL and shared imports survive Vite.
setWorkerUrl(mapWorkerUrl);

interface CountryProperties {
  code: string;
  name: string;
  labelX: number;
  labelY: number;
  color?: string;
  outlineColor?: string;
}
type CountryFeature = Feature<Polygon | MultiPolygon, CountryProperties>;
type WorldData = FeatureCollection<Polygon | MultiPolygon, CountryProperties>;
export interface WorldMapProps {
  initialRegionId: string | null;
  journey?: JourneyMapPresentation;
  tour?: readonly TourPoint[];
  highlightedIds?: readonly string[];
  selectedCity?: CityLocation | null;
  onSelectCity?: (city: CityLocation) => void;
  flagScope?: readonly string[];
  tourism?: boolean;
  statuses: Record<string, AccessStatus>;
  selected: Destination | null;
  focusVersion: number;
  onSelect: (destination: Destination) => void;
  onClear: () => void;
}

function cityPoints(
  journey?: JourneyMapPresentation,
): FeatureCollection<import('geojson').Point, { id: string }> {
  return {
    type: 'FeatureCollection',
    features: (journey?.cities ?? []).map((city) => ({
      type: 'Feature',
      properties: { id: city.id },
      geometry: { type: 'Point', coordinates: [city.longitude, city.latitude] },
    })),
  };
}

function validWorld(value: unknown): value is WorldData {
  if (
    !value ||
    typeof value !== 'object' ||
    !('type' in value) ||
    value.type !== 'FeatureCollection' ||
    !('features' in value) ||
    !Array.isArray(value.features)
  )
    return false;
  return value.features.every((feature: unknown) => {
    if (
      !feature ||
      typeof feature !== 'object' ||
      !('properties' in feature) ||
      !('geometry' in feature)
    )
      return false;
    const props = feature.properties;
    const geometry = feature.geometry;
    return (
      !!props &&
      typeof props === 'object' &&
      'code' in props &&
      typeof props.code === 'string' &&
      'name' in props &&
      typeof props.name === 'string' &&
      'labelX' in props &&
      typeof props.labelX === 'number' &&
      'labelY' in props &&
      typeof props.labelY === 'number' &&
      !!geometry &&
      typeof geometry === 'object' &&
      'type' in geometry &&
      ['Polygon', 'MultiPolygon'].includes(String(geometry.type)) &&
      'coordinates' in geometry &&
      Array.isArray(geometry.coordinates)
    );
  });
}

function destinationFromCountry(props: CountryProperties): Destination {
  return (
    findDestination(props.code) ?? {
      code: props.code,
      name: props.name,
      english: props.name,
      region: '未覆盖的目的地',
      center: [props.labelX, props.labelY],
      zoom: 4,
      base: 'unknown',
      stay: null,
      description: '当前数据未覆盖此地图区域的入境规则。',
    }
  );
}

export default function WorldMap({
  flagScope,
  initialRegionId,
  journey,
  tour,
  highlightedIds = [],
  selectedCity,
  onSelectCity,
  tourism = true,
  statuses,
  selected,
  focusVersion,
  onSelect,
  onClear,
}: WorldMapProps) {
  const reduced = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LibreMap | null>(null);
  const worldRef = useRef<WorldData | null>(null);
  const markersRef = useRef<Map<string, Marker>>(new Map());
  const tourMarkersRef = useRef<Marker[]>([]);
  const tourRef = useRef(tour);
  tourRef.current = tour;
  const anchorsRef = useRef<Map<string, [number, number]>>(new Map());
  const hoverMarkerRef = useRef<Marker | null>(null);
  const hoveredCodeRef = useRef('');
  const visibilityRef = useRef<(() => void) | null>(null);
  const statusesRef = useRef(statuses);
  const tourismRef = useRef(tourism);
  const journeyRef = useRef(journey);
  const initialRegionRef = useRef(initialRegionId);
  initialRegionRef.current = initialRegionId;
  const viewportRegionRef = useRef<string | undefined>(undefined);
  journeyRef.current = journey;
  const flagScopeRef = useRef(flagScope);
  flagScopeRef.current = flagScope;
  tourismRef.current = tourism;
  const selectedRef = useRef(selected);
  const onSelectRef = useRef(onSelect);
  const onSelectCityRef = useRef(onSelectCity);
  onSelectCityRef.current = onSelectCity;
  const onClearRef = useRef(onClear);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [retryVersion, setRetryVersion] = useState(0);
  const colorsRef = useRef<MapColorMotion | null>(null);
  const cameraTarget = useRef<{ center: [number, number]; zoom: number } | null>(null);
  const moveCamera = (
    view: { center: [number, number]; zoom: number },
    duration: number,
    fly = true,
  ) => {
    const map = mapRef.current;
    if (!map) return;
    cameraTarget.current = reducedMotion() ? null : view;
    const options = { ...view, duration: reducedMotion() ? 0 : duration };
    if (fly) map.flyTo(options);
    else map.easeTo(options);
    if (!reducedMotion())
      map.once('moveend', () => {
        if (cameraTarget.current === view) cameraTarget.current = null;
      });
  };
  const zoomCamera = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    const center = map.getCenter();
    moveCamera(
      { center: [center.lng, center.lat], zoom: Math.max(0.7, Math.min(7, map.getZoom() + delta)) },
      300,
      false,
    );
  };
  statusesRef.current = statuses;
  selectedRef.current = selected;
  onSelectRef.current = onSelect;
  onClearRef.current = onClear;

  useEffect(() => {
    if (!containerRef.current) return;
    setReady(false);
    setError('');
    const aborter = new AbortController();
    const signal = AbortSignal.any([aborter.signal, AbortSignal.timeout(15_000)]);
    let disposed = false;
    let map: LibreMap;
    try {
      map = new MapLibre({
        container: containerRef.current,
        style: {
          version: 8,
          sources: {},
          layers: [
            {
              id: 'ocean',
              type: 'background',
              paint: { 'background-color': journeyRef.current ? '#efe3c8' : '#d8edf5' },
            },
          ],
        },
        center: residenceViewport(initialRegionRef.current).center,
        zoom: residenceViewport(initialRegionRef.current).zoom,
        minZoom: 0.7,
        maxZoom: 7,
        transformConstrain: (center, zoom) => {
          const result = constrainMapCamera(center, zoom, containerRef.current?.clientHeight ?? 0);
          return { center: new LngLat(result.center.lng, result.center.lat), zoom: result.zoom };
        },
        maxPitch: 0,
        touchPitch: false,
        attributionControl: false,
        renderWorldCopies: true,
        dragRotate: false,
        pitchWithRotate: false,
      });
    } catch {
      setError('此浏览器无法启用地图图形渲染。仍可通过左侧列表查询目的地。');
      return;
    }
    mapRef.current = map;
    const loadingDeadline = window.setTimeout(() => {
      if (!disposed) {
        aborter.abort();
        setError('地图渲染超时，目的地列表仍可使用。');
      }
    }, 20_000);
    const contextLost = () => {
      setReady(false);
      setError('地图图形上下文已中断，请重试地图。');
    };
    map.getCanvas().addEventListener('webglcontextlost', contextLost);
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);

    const updateMarkerVisibility = () => {
      const canvas = map.getContainer();
      const zoom = map.getZoom();
      const placed: { x: number; y: number }[] = [];
      const displayedFlags = new Set<string>();
      const ordered = [...markersRef.current.entries()].sort(([a], [b]) => {
        const weight = (code: string): number =>
          code === selectedRef.current?.code
            ? 0
            : code === 'HK'
              ? 1
              : statusesRef.current[code] === 'owned'
                ? 2
                : 3;
        return weight(a) - weight(b);
      });
      for (const [code, marker] of ordered) {
        const flagCode = flagCodeFor(code);
        const element = marker.getElement();
        const anchor = anchorsRef.current.get(code);
        if (anchor) {
          const longitude = nearestWorldLongitude(anchor[0], map.getCenter().lng);
          if (Math.abs(marker.getLngLat().lng - longitude) > 0.001)
            marker.setLngLat([longitude, anchor[1]]);
        }
        const point = map.project(marker.getLngLat());
        const wasVisible = element.dataset.visible === 'true';
        const margin = wasVisible ? 20 : 0;
        const inView =
          point.x >= -margin &&
          point.x <= canvas.clientWidth + margin &&
          point.y >= -margin &&
          point.y <= canvas.clientHeight + margin;
        const journey = journeyRef.current;
        const visible = journey
          ? inView &&
            (zoom < 4 || !journey.cities?.length || code === journey.residenceId) &&
            (journey.visitedIds.includes(code) || code === journey.residenceId)
          : (!flagScopeRef.current || flagScopeRef.current.includes(code)) &&
            inView &&
            (isPersistentFlag(code, statusesRef.current[code] ?? 'unknown', tourismRef.current) ||
              (tourismRef.current && code === selectedRef.current?.code)) &&
            (zoom >= 3.4 || !!findDestination(code)) &&
            !displayedFlags.has(flagCode) &&
            !placed.some(
              (p) =>
                Math.abs(p.x - point.x) < (wasVisible ? 40 : 45) &&
                Math.abs(p.y - point.y) < (wasVisible ? 30 : 35),
            );
        element.classList.toggle('journey-home', !!journey && code === journey.residenceId);
        element.classList.toggle('journey-visited', !!journey && journey.visitedIds.includes(code));
        element.dataset.visible = String(visible);
        element.setAttribute('aria-hidden', String(!visible));
        (element as HTMLButtonElement).tabIndex = visible ? 0 : -1;
        element.classList.toggle('selected', code === selectedRef.current?.code);
        element.classList.toggle('has-visa', statusesRef.current[code] === 'owned');
        if (visible) {
          placed.push(point);
          displayedFlags.add(flagCode);
        }
      }
    };
    visibilityRef.current = updateMarkerVisibility;
    const highlightHoveredFlag = (code: string, labelCode = code) => {
      const previous = markersRef.current.get(hoveredCodeRef.current)?.getElement();
      previous?.classList.remove('is-hovered');
      const previousLabel = previous?.querySelector('.country-marker-name');
      const previousName = findDestination(hoveredCodeRef.current)?.name;
      if (previousLabel && previousName) previousLabel.textContent = previousName;
      hoveredCodeRef.current = code;
      const current = markersRef.current.get(code)?.getElement();
      current?.classList.add('is-hovered');
      const label = current?.querySelector('.country-marker-name');
      const name = findDestination(labelCode)?.name;
      if (label && name) label.textContent = name;
    };

    map.on('load', () => {
      void fetch('/data/world-policy-regions.geojson', { signal })
        .then((response) => {
          if (!response.ok) throw new Error('Geometry request failed');
          return response.json() as Promise<unknown>;
        })
        .then((value) => {
          if (disposed) return;
          if (!validWorld(value)) throw new Error('Invalid world geometry');
          worldRef.current = value;
          const colored: WorldData = {
            ...value,
            features: value.features.map((feature) => ({
              ...feature,
              properties: {
                ...feature.properties,
                color: journeyRef.current
                  ? journeyCountryColor(feature.properties.code, journeyRef.current)
                  : STATUS[statusesRef.current[feature.properties.code] ?? 'unknown'].color,
                outlineColor: journeyRef.current
                  ? '#765f34'
                  : STATUS[statusesRef.current[feature.properties.code] ?? 'unknown'].ink,
              },
            })),
          };
          map.addSource('countries', { type: 'geojson', data: colored, promoteId: 'code' });
          map.setGlobalStateProperty('policyBlend', 1);
          map.addLayer({
            id: 'country-fill',
            type: 'fill',
            source: 'countries',
            paint: {
              'fill-color': [
                'interpolate',
                ['linear'],
                ['number', ['global-state', 'policyBlend'], 1],
                0,
                ['to-color', ['coalesce', ['feature-state', 'fromColor'], ['get', 'color']]],
                1,
                ['to-color', ['coalesce', ['feature-state', 'toColor'], ['get', 'color']]],
              ],
              'fill-opacity': 0.94,
            },
          });
          map.addLayer({
            id: 'country-border',
            type: 'line',
            source: 'countries',
            paint: {
              'line-color': journeyRef.current ? '#bba983' : '#aac6ce',
              'line-width': 0.65,
              'line-opacity': 0.9,
            },
          });
          map.addLayer({
            id: 'country-selected',
            type: 'line',
            source: 'countries',
            filter: ['==', ['get', 'code'], selectedRef.current?.code ?? ''],
            paint: {
              'line-color': [
                'coalesce',
                ['feature-state', 'outlineColor'],
                ['get', 'outlineColor'],
              ],
              'line-width': 2,
            },
          });
          colorsRef.current = new MapColorMotion(map, map.getContainer());
          const labelPoints: CountryProperties[] = value.features.map((feature) => {
            const anchor = flagAnchor(feature.geometry);
            return { ...feature.properties, labelX: anchor[0], labelY: anchor[1] };
          });
          for (const destination of allDestinations) {
            if (!labelPoints.some((props) => props.code === destination.code))
              labelPoints.push({
                code: destination.code,
                name: destination.name,
                labelX: destination.center[0],
                labelY: destination.center[1],
              });
          }
          for (const point of labelPoints)
            if (!anchorsRef.current.has(point.code))
              anchorsRef.current.set(point.code, [point.labelX, point.labelY]);
          map.addSource('journey-routes', {
            type: 'geojson',
            data: journeyRoutes(journeyRef.current, anchorsRef.current),
          });
          map.addLayer({
            id: 'journey-routes',
            type: 'line',
            source: 'journey-routes',
            paint: {
              'line-color': '#9f7137',
              'line-width': 1.5,
              'line-dasharray': [3, 3],
              'line-opacity': 0.75,
            },
          });
          map.addSource('journey-cities', {
            type: 'geojson',
            data: cityPoints(journeyRef.current),
          });
          map.addSource('journey-city-routes', {
            type: 'geojson',
            data: journeyCityRoutes(journeyRef.current, anchorsRef.current),
          });
          map.addLayer({
            id: 'journey-city-routes',
            type: 'line',
            source: 'journey-city-routes',
            minzoom: 3.8,
            paint: {
              'line-color': '#9f7137',
              'line-width': 1,
              'line-opacity': ['interpolate', ['linear'], ['zoom'], 3.8, 0, 4.3, 0.5],
              'line-dasharray': [3, 3],
            },
          });
          map.addLayer({
            id: 'journey-cities',
            type: 'circle',
            source: 'journey-cities',
            minzoom: 3.8,
            paint: {
              'circle-color': '#245d51',
              'circle-radius': 6,
              'circle-opacity': ['interpolate', ['linear'], ['zoom'], 3.8, 0, 4.3, 1],
              'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 3.8, 0, 4.3, 1],
              'circle-stroke-color': '#fff7e6',
              'circle-stroke-width': 2,
            },
          });
          map.addSource('planner-tour', {
            type: 'geojson',
            data: tourRoutes(tourRef.current),
          });
          map.addLayer({
            id: 'planner-tour',
            type: 'line',
            source: 'planner-tour',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': '#1f6b73',
              'line-width': 2.4,
              'line-opacity': 0.82,
              'line-dasharray': [0.8, 1.6],
            },
          });
          map.setLayerZoomRange('journey-routes', 0, 4);
          for (const props of labelPoints) {
            const flagCode = flagCodeFor(props.code);
            if (
              !/^[A-Z]{2}$/.test(flagCode) ||
              markersRef.current.has(props.code) ||
              props.code === 'AQ'
            )
              continue;
            const button = document.createElement('button');
            button.className = 'country-marker';
            button.type = 'button';
            button.setAttribute(
              'aria-label',
              `在地图上查看${findDestination(props.code)?.name ?? props.name}`,
            );
            button.dataset.country = props.code;
            button.dataset.status = statusesRef.current[props.code] ?? 'unknown';
            const img = document.createElement('img');
            button.dataset.visible = 'false';
            button.dataset.flagReady = 'loading';
            img.addEventListener(
              'load',
              () => {
                button.dataset.flagReady = 'true';
              },
              { once: true },
            );
            img.src = `/flags/${flagCode.toLowerCase()}.svg`;
            img.alt = '';
            img.addEventListener(
              'error',
              () => {
                button.dataset.flagReady = 'failed';
                const fallback = document.createElement('span');
                fallback.className = 'flag-fallback';
                fallback.textContent = '◉';
                button.append(fallback);
              },
              { once: true },
            );
            button.append(img);
            if (findDestination(props.code)?.parentCode) button.classList.add('region-marker');
            const label = document.createElement('span');
            label.className = 'hover-flag-name country-marker-name';
            label.textContent = findDestination(props.code)?.name ?? props.name;
            button.append(label);
            button.addEventListener('mouseenter', () => {
              highlightHoveredFlag(props.code);
            });
            button.addEventListener('mouseleave', () => {
              highlightHoveredFlag('');
            });
            const dot = document.createElement('span');
            dot.className = 'visa-marker-dot';
            dot.setAttribute('aria-hidden', 'true');
            dot.textContent = '✓';
            button.append(dot);
            button.addEventListener('click', (event) => {
              event.stopPropagation();
              onSelectRef.current(destinationFromCountry(props));
            });
            const marker = new LibreMarker({ element: button })
              .setLngLat([props.labelX, props.labelY])
              .addTo(map);
            markersRef.current.set(props.code, marker);
          }
          map.on('move', updateMarkerVisibility);
          updateMarkerVisibility();
          map.on('click', (event) => {
            const cityFeature = map.queryRenderedFeatures(event.point, {
              layers: ['journey-cities'],
            })[0];
            const city = journeyRef.current?.cities?.find(
              (item) => item.id === cityFeature?.properties.id,
            );
            if (city) {
              onSelectCityRef.current?.(city);
              return;
            }
            const feature = map.queryRenderedFeatures(event.point, { layers: ['country-fill'] })[0];
            if (!feature) {
              onClearRef.current();
              return;
            }
            const code: unknown = feature?.properties.code;
            const match: CountryFeature | undefined = worldRef.current?.features.find(
              (item) => item.properties.code === code,
            );
            if (match) onSelectRef.current(destinationFromCountry(match.properties));
          });
          map.on('mousemove', 'country-fill', (event) => {
            map.getCanvas().style.cursor = 'pointer';
            const code: unknown = event.features?.[0]?.properties.code;
            const name: unknown = event.features?.[0]?.properties.name;
            const visibleFlag =
              typeof code === 'string'
                ? [...markersRef.current.entries()].find(
                    ([markerCode, marker]) =>
                      flagCodeFor(markerCode) === flagCodeFor(code) &&
                      marker.getElement().dataset.visible === 'true' &&
                      !marker.getElement().hidden,
                  )
                : undefined;
            highlightHoveredFlag(visibleFlag?.[0] ?? '', typeof code === 'string' ? code : '');
            if (
              journeyRef.current ||
              !tourismRef.current ||
              (flagScopeRef.current &&
                (typeof code !== 'string' || !flagScopeRef.current.includes(code))) ||
              typeof code !== 'string' ||
              visibleFlag !== undefined ||
              !/^[A-Z]{2}$/.test(flagCodeFor(code))
            ) {
              if (hoverMarkerRef.current)
                hoverMarkerRef.current.getElement().dataset.visible = 'false';
              return;
            }
            if (!hoverMarkerRef.current) {
              const preview = document.createElement('div');
              preview.className = 'country-marker hover-flag-preview';
              preview.setAttribute('aria-hidden', 'true');
              preview.dataset.visible = 'false';
              const label = document.createElement('span');
              label.className = 'hover-flag-name';
              preview.append(label);
              hoverMarkerRef.current = new LibreMarker({ element: preview })
                .setLngLat(event.lngLat)
                .addTo(map);
            }
            const preview = hoverMarkerRef.current.getElement();
            const label = preview.querySelector('.hover-flag-name');
            if (preview.dataset.hoverCountry !== code) {
              preview.querySelector('img')?.remove();
              preview.querySelector('.flag-fallback')?.remove();
              preview.dataset.flagReady = 'loading';
              const img = document.createElement('img');
              img.alt = '';
              img.addEventListener(
                'load',
                () => {
                  if (img.parentElement === preview) preview.dataset.flagReady = 'true';
                },
                { once: true },
              );
              img.addEventListener(
                'error',
                () => {
                  if (img.parentElement !== preview) return;
                  preview.dataset.flagReady = 'failed';
                  const placeholder = document.createElement('span');
                  placeholder.className = 'flag-fallback';
                  placeholder.textContent = '◉';
                  preview.append(placeholder);
                },
                { once: true },
              );
              preview.prepend(img);
              img.src = `/flags/${flagCodeFor(code).toLowerCase()}.svg`;
            }
            if (label) label.textContent = findDestination(code)?.name ?? String(name ?? code);
            preview.dataset.hoverCountry = code;
            preview.dataset.visible = 'true';
            const anchor = markersRef.current.get(code)?.getLngLat();
            if (anchor) hoverMarkerRef.current.setLngLat(anchor);
          });
          map.on('mouseleave', 'country-fill', () => {
            highlightHoveredFlag('');
            map.getCanvas().style.cursor = '';
            if (hoverMarkerRef.current)
              hoverMarkerRef.current.getElement().dataset.visible = 'false';
          });
          map.once('idle', () => {
            window.clearTimeout(loadingDeadline);
            if (!disposed && !aborter.signal.aborted) setReady(true);
          });
        })
        .catch(() => {
          window.clearTimeout(loadingDeadline);
          if (!disposed)
            setError(
              signal.aborted
                ? '地图加载超时，目的地列表仍可使用。'
                : '地图资源加载失败，目的地列表仍可使用。',
            );
        });
    });
    return () => {
      disposed = true;
      window.clearTimeout(loadingDeadline);
      map.getCanvas().removeEventListener('webglcontextlost', contextLost);
      aborter.abort();
      observer.disconnect();
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current.clear();
      anchorsRef.current.clear();
      hoverMarkerRef.current?.remove();
      hoverMarkerRef.current = null;
      visibilityRef.current = null;
      map.remove();
      colorsRef.current?.dispose();
      colorsRef.current = null;
      mapRef.current = null;
      worldRef.current = null;
    };
  }, [retryVersion]);

  useEffect(() => {
    const map = mapRef.current;
    const world = worldRef.current;
    if (!ready || !map || !world) return;
    colorsRef.current?.update(
      world.features.map((feature) => ({
        code: feature.properties.code,
        color: journey
          ? journeyCountryColor(feature.properties.code, journey)
          : STATUS[statuses[feature.properties.code] ?? 'unknown'].color,
        outlineColor: journey
          ? '#765f34'
          : STATUS[statuses[feature.properties.code] ?? 'unknown'].ink,
      })),
    );
    markersRef.current.forEach((marker, code) => {
      marker.getElement().classList.toggle('has-visa', statuses[code] === 'owned');
      marker.getElement().classList.toggle('mobility-added', highlightedIds.includes(code));
      marker.getElement().dataset.status = statuses[code] ?? 'unknown';
    });
    (map.getSource('planner-tour') as GeoJSONSource | undefined)?.setData(tourRoutes(tour));
    (map.getSource('journey-routes') as GeoJSONSource | undefined)?.setData(
      journeyRoutes(journey, anchorsRef.current),
    );
    map.setLayerZoomRange('journey-routes', 0, journey?.cities?.length ? 4.3 : 24);
    map.setPaintProperty(
      'journey-routes',
      'line-opacity',
      journey?.cities?.length ? ['interpolate', ['linear'], ['zoom'], 3.8, 0.75, 4.3, 0] : 0.75,
    );
    (map.getSource('journey-cities') as GeoJSONSource | undefined)?.setData(cityPoints(journey));
    (map.getSource('journey-city-routes') as GeoJSONSource | undefined)?.setData(
      journeyCityRoutes(journey, anchorsRef.current),
    );
    map.setPaintProperty('ocean', 'background-color-transition', {
      duration: reducedMotion() ? 0 : 220,
    });
    map.setPaintProperty('country-border', 'line-color-transition', {
      duration: reducedMotion() ? 0 : 220,
    });
    map.setPaintProperty('ocean', 'background-color', journey ? '#efe3c8' : '#d8edf5');
    map.setPaintProperty('country-border', 'line-color', journey ? '#bba983' : '#aac6ce');
    visibilityRef.current?.();
    if (hoverMarkerRef.current) hoverMarkerRef.current.getElement().dataset.visible = 'false';
  }, [statuses, ready, tourism, flagScope, journey, tour, reduced, highlightedIds]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    tourMarkersRef.current.forEach((marker) => marker.remove());
    let stopNumber = 0;
    tourMarkersRef.current = (tour ?? []).flatMap((point, index) => {
      if (!point.coordinates.every(Number.isFinite)) return [];
      const isOrigin = point.kind === 'origin' || (point.kind === undefined && index === 0);
      if (!isOrigin) stopNumber += 1;
      const element = document.createElement('div');
      element.className = `planner-tour-marker${isOrigin ? ' is-origin' : ''}`;
      element.textContent = isOrigin ? '起' : String(stopNumber);
      element.title = point.label ?? point.id;
      element.setAttribute('aria-hidden', 'true');
      return [
        new LibreMarker({ element, anchor: 'center' }).setLngLat(point.coordinates).addTo(map),
      ];
    });
    return () => {
      tourMarkersRef.current.forEach((marker) => marker.remove());
      tourMarkersRef.current = [];
    };
  }, [tour, ready]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !selectedCity) return;
    const longitude = nearestWorldLongitude(selectedCity.longitude, map.getCenter().lng);
    moveCamera({ center: [longitude, selectedCity.latitude], zoom: 5.5 }, 650);
    const label = document.createElement('span');
    label.textContent = selectedCity.name;
    const popup = new Popup({ closeButton: false, offset: 12 })
      .setLngLat([longitude, selectedCity.latitude])
      .setDOMContent(label)
      .addTo(map);
    return () => {
      popup.remove();
    };
  }, [ready, selectedCity]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !reduced) return;
    const target = cameraTarget.current;
    map.stop();
    if (target) map.jumpTo(target);
    cameraTarget.current = null;
    colorsRef.current?.finish();
    for (const [layer, property] of [
      ['ocean', 'background-color'],
      ['country-border', 'line-color'],
    ] as const) {
      const value: unknown = map.getPaintProperty(layer, property);
      map.setPaintProperty(layer, `${property}-transition`, { duration: 0 });
      if (typeof value === 'string') map.setPaintProperty(layer, property, value);
    }
  }, [ready, reduced]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || viewportRegionRef.current === (initialRegionId ?? '')) return;
    viewportRegionRef.current = initialRegionId ?? '';
    const view = residenceViewport(initialRegionId);
    moveCamera(
      {
        center: view.center,
        zoom: Math.max(0.7, view.zoom + Math.log2(map.getContainer().clientWidth / 1440)),
      },
      650,
    );
  }, [initialRegionId, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setFilter('country-selected', ['==', ['get', 'code'], selected?.code ?? '']);
    markersRef.current.forEach((marker, code) =>
      marker.getElement().classList.toggle('selected', code === selected?.code),
    );
    visibilityRef.current?.();
    if (hoverMarkerRef.current) hoverMarkerRef.current.getElement().dataset.visible = 'false';
    if (selected && focusVersion > 0)
      moveCamera(
        {
          center: selected.center,
          zoom: selected.zoom,
        },
        900,
      );
  }, [selected, focusVersion, ready]);

  return (
    <div
      className={`world-map${journey ? ' parchment-map' : ''}`}
      data-testid="world-map"
      data-ready={ready}
      data-initial-region={residenceViewport(initialRegionId).id}
      data-map-mode={journey ? 'journeys' : 'explore'}
      data-journey-cities={journey?.cities?.length ?? 0}
      data-selected-city={selectedCity?.id ?? ''}
      data-journey-routes={journeyRoutes(journey).features.length}
    >
      <div
        ref={containerRef}
        className="map-canvas"
        aria-label={
          journey
            ? `已探索${journey.visitedIds.length}个国家和地区的旅迹地图`
            : '可缩放的世界可通行性地图'
        }
      />
      <Presence show={!ready && !error}>
        {!ready && !error && (
          <div className="map-loading">
            <LoadingState label="正在展开世界地图…" />
          </div>
        )}
      </Presence>
      {error && (
        <div role="alert" className="map-error">
          <p>{error}</p>
          <button
            className="button secondary"
            onClick={() => setRetryVersion((version) => version + 1)}
          >
            重试地图
          </button>
        </div>
      )}
      <div className="map-tools">
        <button title="放大" aria-label="放大地图" onClick={() => zoomCamera(1)}>
          <Plus size={19} />
        </button>
        <button title="缩小" aria-label="缩小地图" onClick={() => zoomCamera(-1)}>
          <Minus size={19} />
        </button>
        <span />
        <button
          title="常驻地大洲视图"
          aria-label="回到常驻地所在大洲"
          onClick={() =>
            moveCamera(
              {
                center: residenceViewport(initialRegionId).center,
                zoom: Math.max(
                  0.7,
                  residenceViewport(initialRegionId).zoom +
                    Math.log2((containerRef.current?.clientWidth ?? 1440) / 1440),
                ),
              },
              600,
            )
          }
        >
          <RotateCcw size={17} />
        </button>
        <button
          title="世界视图"
          aria-label="查看世界地图"
          onClick={() =>
            moveCamera(
              {
                center: [10, 15],
                zoom: 0.9,
              },
              800,
            )
          }
        >
          <Globe2 size={19} />
        </button>
      </div>
      <div className="map-attribution">
        <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">
          Natural Earth
        </a>
        <span> · </span>
        <a href="https://maplibre.org/" target="_blank" rel="noreferrer">
          MapLibre
        </a>
      </div>
    </div>
  );
}
