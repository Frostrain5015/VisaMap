import { createContext, useContext, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { recoverableModule } from './AsyncModule';
const WorldMap = recoverableModule(() => import('./WorldMap'), '世界地图', 'map-module');
import type { WorldMapProps } from './WorldMap';

type MapMode = 'map' | 'journeys' | 'planner';
interface SurfaceStore {
  value: WorldMapProps | null;
  listeners: Set<() => void>;
  publish: (value: WorldMapProps) => void;
}
const SurfaceContext = createContext<{ mode: MapMode; store: SurfaceStore } | null>(null);

function Canvas({ store, hidden }: { store: SurfaceStore; hidden: boolean }) {
  const props = useSyncExternalStore(
    (listener) => {
      store.listeners.add(listener);
      return () => {
        store.listeners.delete(listener);
      };
    },
    () => store.value,
  );
  return (
    <div
      className="persistent-map-surface"
      data-hidden={hidden}
      inert={hidden}
      aria-hidden={hidden || undefined}
    >
      {props && <WorldMap {...props} />}
    </div>
  );
}

/** The canvas lives here, independently of panel routing and account operations. */
export function MapSurface({
  mode,
  hidden,
  children,
}: {
  mode: MapMode;
  hidden: boolean;
  children: ReactNode;
}) {
  const ref = useRef<SurfaceStore | null>(null);
  if (!ref.current) {
    const store: SurfaceStore = {
      value: null,
      listeners: new Set(),
      publish(value) {
        store.value = value;
        store.listeners.forEach((listener) => listener());
      },
    };
    ref.current = store;
  }
  return (
    <SurfaceContext.Provider value={{ mode, store: ref.current }}>
      <Canvas store={ref.current} hidden={hidden} />
      {children}
    </SurfaceContext.Provider>
  );
}

export function MapBinding(props: WorldMapProps & { mode: MapMode }) {
  const context = useContext(SurfaceContext);
  if (!context) throw new Error('MapBinding requires MapSurface');
  useLayoutEffect(() => {
    if (context.mode === props.mode) context.store.publish(props);
  });
  return null;
}
