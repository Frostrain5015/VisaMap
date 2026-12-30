import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Info,
  MapPin,
  Route,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AppData, Destination, Passport, Trip, Visa } from '../domain';
import { PURPOSE_LABELS, TRAVEL_PURPOSES, daysBetween, tripError } from '../domain';
import { allDestinations, destinations, findDestination } from '../destinations';
import { prioritizeUsable } from '../entryPaths';
import { entryNeedsAction, summarizePaths } from '../entryPresentation';
import type { ArchiveV2, Stay } from '../model/v2';
import {
  buildPlannerStays,
  hasPlannerStaysInTrip,
  isPlannerStayInTripScope,
  isStayInPlannerScope,
  planFromPlannedStays,
  plannerStaysMatch,
  plannerStopDateOverrides,
  plannerTravelerId,
  plannerTripChangeSync,
  plannerTripKey,
} from '../tripPlanStays';
import { useEntryPolicies } from '../useEntryPolicies';
import type { PolicyAccount } from '../useEntryPolicies';
import { useReferenceData } from '../useReferenceData';
import {
  ORIGIN_CITIES,
  ROUTE_SOURCE_NOTE,
  cityAirportsOf,
  cityZhName,
  directPairs,
  flightGraphOf,
  flightLink,
  hubOptionsFromAirport,
  hubOptionsToCity,
  landingCities,
  loadLinkProvider,
  mainCityOf,
  oneStopHubs,
  suggestTripOrder,
  twoStopCombos,
} from '../referenceData';
import type { LandingCity } from '../referenceData';
import { loadTripPlan, saveTripPlan } from '../tripPlanStorage';
import type { TripPlan } from '../tripPlanStorage';
import { Flag, StatusBadge } from './Common';
import EntryPolicySection from './EntryPolicySection';
import MapPanelStack from './MapPanelStack';
import type { OpenMapPanel } from './MapPanelStack';
import { MapBinding } from './MapSurface';
import DestinationReference, { EmergencyReference } from './DestinationReference';
import './reference.css';

interface PlannerHub {
  country: string;
  combos: number;
  detourKm?: number;
  best: {
    iata: string;
    cityZh: string;
    toAirport: string;
  }[];
}

interface PlannerMatch {
  destination: Destination;
  city?: string;
  cityLabel?: string;
  airports?: string;
}

type PlannerMissingAction = 'visa' | 'policy' | 'dates' | 'account';

interface PlannerMissingItem {
  key: string;
  code?: string;
  label: string;
  detail: string;
  actions?: { label: string; kind: PlannerMissingAction }[];
}

interface PlannerLeg {
  index: number;
  fromIata: string;
  fromName: string;
  fromCityZh: string;
  fromCode: string;
  toCode: string;
  toName: string;
  toCity: string;
  toCityZh: string;
  toAirports: { iata: string; city: string; international: number }[];
  direct: { fromIata: string; toIata: string }[];
  hubs: PlannerHub[];
  two: { countryPairs: number; routes: number } | null;
  dataMissing: boolean;
  cityLevel: boolean;
}

function stopLabel(code: string): string {
  return findDestination(code)?.name ?? code;
}

function cleanReasons(reasons: string[]): string[] {
  return Array.from(
    new Set(
      reasons
        .map((reason) => reason.trim().replace(/[。；]+$/g, ''))
        .filter(Boolean)
        .map((reason) => {
          if (reason === '请录入所需类型的授权') return '尚未录入对应类型的签证 / 入境授权';
          if (reason === '须有可用入境次数') return '没有可用的入境次数';
          if (reason === '请补充实际获准单次停留天数') return '尚未记录实际获准的单次停留天数';
          return reason;
        }),
    ),
  );
}

export default function TripPlanner({
  controls,
  data,
  passports,
  today,
  journeyPlanRequest,
  externalPlanRevision,
  pendingTripMigration,
  onPlannerTripMigration,
  account,
  onInspectDestination,
  onTripChange,
  onArchiveChange,
  onEditPassport,
  onEditVisa,
  onAddVisa,
  onRecordTravel,
  onOpenAccount,
  onOpenJourneys,
  onSavePlannedStays,
}: {
  controls: ReactNode;
  data: AppData;
  passports: Passport[];
  today: string;
  journeyPlanRequest: number;
  externalPlanRevision: number;
  pendingTripMigration: Trip | null;
  onPlannerTripMigration: () => void;
  account: PolicyAccount;
  onInspectDestination?: (code: string) => void;
  onTripChange: (trip: Trip) => void;
  onArchiveChange: (archive: ArchiveV2) => void;
  onEditPassport: (passport: Passport) => void;
  onEditVisa: (visa: Visa) => void;
  onAddVisa: (passportId: string, destination?: string, authorization?: boolean) => void;
  onRecordTravel: (destinationId: string, documentId: string) => void;
  onOpenAccount: () => void;
  onOpenJourneys: () => void;
  onSavePlannedStays: (
    stays: Stay[],
    options?: { silent?: boolean; trip?: Trip; previousTrip?: Trip; travelerId?: string },
  ) => void;
}) {
  const reference = useReferenceData();
  const [plan, setPlan] = useState<TripPlan>(loadTripPlan);
  const [panel, setPanel] = useState<OpenMapPanel>(() =>
    window.matchMedia('(max-width: 760px)').matches ? null : 'first',
  );
  const [search, setSearch] = useState('');
  const [selectedStop, setSelectedStop] = useState<string | null>(null);
  const [focusVersion, setFocusVersion] = useState(0);
  const [policyCode, setPolicyCode] = useState<string | null>(null);
  const [tripEditorOpen, setTripEditorOpen] = useState(false);
  const [tripDraft, setTripDraft] = useState<Trip>(data.trip);
  const [journeyNotice, setJourneyNotice] = useState('');
  const autoOrderedRef = useRef(false);
  const journeyImportedRef = useRef(false);
  const handledJourneyRequestRef = useRef(0);
  const handledExternalPlanRef = useRef(externalPlanRevision);
  const provider = loadLinkProvider();
  const graph = flightGraphOf(reference.data.flights);
  const loading = reference.status === 'idle' || reference.status === 'loading';
  const origin = ORIGIN_CITIES.find((city) => city.code === plan.origin) ?? ORIGIN_CITIES[0];
  const countries = reference.data.countries?.countries ?? null;
  const countryName = (code: string) =>
    findDestination(code)?.name ?? countries?.[code]?.zh ?? code;
  const stopDates = useMemo(
    () => plannerStopDateOverrides(plan.stops, data.trip),
    [plan.stops, data.trip],
  );
  const policy = useEntryPolicies(
    data,
    passports.map((passport) => passport.id),
    account,
    stopDates,
  );
  const policyResultPaths = useMemo(
    () => new Map(policy.response.results.map((result) => [result.destinationId, result.paths])),
    [policy.response],
  );
  const results = useMemo(
    () =>
      Object.fromEntries(
        allDestinations.map((destination) => [
          destination.code,
          summarizePaths(policyResultPaths.get(destination.code) ?? [], data),
        ]),
      ),
    [policyResultPaths, data],
  );
  const statuses = useMemo(
    () =>
      Object.fromEntries(Object.entries(results).map(([code, result]) => [code, result.status])),
    [results],
  );

  const actualVisits = useMemo(() => {
    const visits = new Map<string, { visits: number; lastOn: string }>();
    policy.archive.stays.forEach((stay) => {
      if (stay.status === 'planned' || stay.kind === 'transit' || stay.entryOn > today) return;
      const destination = findDestination(stay.jurisdictionId);
      const code = (destination?.parentCode ?? stay.jurisdictionId).toUpperCase();
      const previous = visits.get(code);
      visits.set(code, {
        visits: (previous?.visits ?? 0) + 1,
        lastOn: previous && previous.lastOn > stay.entryOn ? previous.lastOn : stay.entryOn,
      });
    });
    return visits;
  }, [policy.archive, today]);

  const defaultTravelerId = plannerTravelerId(policy.archive);
  const plannedJourneyStays = useMemo(
    () =>
      policy.archive.stays
        .filter((stay) => isStayInPlannerScope(stay, data.trip, defaultTravelerId))
        .sort((left, right) => left.entryOn.localeCompare(right.entryOn)),
    [policy.archive, defaultTravelerId, data.trip],
  );

  const plannedStayByCode = useMemo(() => {
    const map = new Map<string, Stay>();
    plannedJourneyStays.forEach((stay) => {
      const destination = findDestination(stay.jurisdictionId);
      const code = (destination?.parentCode ?? stay.jurisdictionId).toUpperCase();
      const existing = map.get(code);
      if (
        !existing ||
        stay.source === 'trip-planner' ||
        (!existing.source && stay.entryOn < existing.entryOn)
      ) {
        map.set(code, stay);
      }
    });
    return map;
  }, [plannedJourneyStays]);

  const plannerStays = useMemo(
    () =>
      policy.archive.stays.filter((stay) =>
        isPlannerStayInTripScope(stay, data.trip, defaultTravelerId),
      ),
    [policy.archive, defaultTravelerId, data.trip],
  );
  const desiredPlannedStays = useMemo(
    () => (graph ? buildPlannerStays(plan, data.trip, policy.archive, graph, data.trip) : null),
    [graph, plan, data.trip, policy.archive],
  );
  const plannerSynced =
    !!desiredPlannedStays && plannerStaysMatch(plannerStays, desiredPlannedStays);
  const plannerSaved = plannerStays.length > 0;

  const commit = (next: TripPlan) => {
    setPlan(next);
    saveTripPlan(next);
  };

  const syncPlanToJourney = (
    next: TripPlan,
    nextTrip: Trip = data.trip,
    previousTrip: Trip = data.trip,
  ) => {
    if (!plannerSaved || !graph) return;
    const stays = buildPlannerStays(next, nextTrip, policy.archive, graph, previousTrip);
    if (!stays || plannerStaysMatch(plannerStays, stays)) return;
    onSavePlannedStays(stays, {
      silent: true,
      trip: nextTrip,
      previousTrip,
      travelerId: defaultTravelerId,
    });
    setJourneyNotice(stays.length === 0 ? '已同步清空旅迹中的计划' : '行程变更已同步到旅迹');
  };

  /** User edits sync automatically once the plan has been saved to 旅迹. */
  const updatePlan = (next: TripPlan) => {
    commit(next);
    syncPlanToJourney(next, data.trip, data.trip);
  };

  const applyTripDraft = (next: Trip) => {
    setTripDraft(next);
    if (!tripError(next)) onTripChange(next);
  };

  const autoOrder = (next: TripPlan, force = false): TripPlan => {
    if (!force && next.manualOrder) return next;
    if (!graph || next.stops.length < 2 || next.stops.length > 7) return next;
    const suggestion = suggestTripOrder(
      graph,
      countries,
      next.origin,
      next.stops.map((code) => ({ code })),
    );
    if (!suggestion || suggestion.same) return next;
    return { ...next, stops: suggestion.order };
  };

  const addStop = (code: string, city?: string) => {
    const normalized = code.toUpperCase();
    if (normalized === 'CN') return;
    const stops = plan.stops.includes(normalized) ? plan.stops : [...plan.stops, normalized];
    const cities = city ? { ...plan.cities, [normalized]: city } : plan.cities;
    const next = autoOrder({ ...plan, stops, cities });
    updatePlan(next);
    setSelectedStop(normalized);
    setFocusVersion((version) => version + 1);
    setSearch('');
  };

  useEffect(() => {
    if (autoOrderedRef.current || !graph) return;
    autoOrderedRef.current = true;
    if (plan.stops.length >= 2) {
      const next = autoOrder(plan);
      if (next !== plan) {
        if (plannerSaved) updatePlan(next);
        else commit(next);
      }
    }
    // Run once when reference data is ready so saved/imported plans are auto-ordered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, countries]);

  useEffect(() => setTripDraft(data.trip), [data.trip]);

  useEffect(() => {
    if (!pendingTripMigration) return;
    if (plannerTripKey(pendingTripMigration) === plannerTripKey(data.trip)) {
      onPlannerTripMigration();
      return;
    }
    if (!hasPlannerStaysInTrip(policy.archive, pendingTripMigration, defaultTravelerId)) {
      onPlannerTripMigration();
      return;
    }
    if (!graph) return;
    const sync = plannerTripChangeSync(
      policy.archive,
      plan,
      graph,
      pendingTripMigration,
      data.trip,
      defaultTravelerId,
    );
    if (!sync) return;
    onPlannerTripMigration();
    onSavePlannedStays(sync.stays, {
      silent: true,
      trip: data.trip,
      previousTrip: pendingTripMigration,
      travelerId: defaultTravelerId,
    });
    setJourneyNotice(
      sync.stays.length === 0 ? '已同步清空旅迹中的计划' : '行程日期变更已同步到旅迹',
    );
  }, [
    pendingTripMigration,
    data.trip,
    graph,
    plan,
    policy.archive,
    defaultTravelerId,
    onPlannerTripMigration,
    onSavePlannedStays,
  ]);

  useEffect(() => {
    if (journeyImportedRef.current || !graph || loading) return;
    journeyImportedRef.current = true;
    if (plan.stops.length > 0) return;
    const derived = planFromPlannedStays(
      policy.archive,
      graph,
      plan.origin,
      data.trip,
      defaultTravelerId,
    );
    if (derived.stops.length > 0) {
      commit(derived);
      setJourneyNotice(`已从旅迹载入 ${derived.stops.length} 站计划行程`);
    }
    // Import planned stays from 旅迹 only once when the planner opens with an empty draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, loading]);

  useEffect(() => {
    if (!graph || journeyPlanRequest <= handledJourneyRequestRef.current) return;
    handledJourneyRequestRef.current = journeyPlanRequest;
    const derived = planFromPlannedStays(
      policy.archive,
      graph,
      plan.origin,
      data.trip,
      defaultTravelerId,
    );
    if (derived.stops.length === 0) {
      setJourneyNotice('当前旅行日期与旅客下没有可载入的计划站点');
      return;
    }
    commit(derived);
    setSelectedStop(null);
    setPolicyCode(null);
    setFocusVersion((version) => version + 1);
    setJourneyNotice(`已从旅迹载入 ${derived.stops.length} 站计划行程`);
    // Load planned stays when the user enters the planner from 旅迹.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journeyPlanRequest, graph]);

  useEffect(() => {
    if (!policyCode) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPolicyCode(null);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [policyCode]);

  useEffect(() => {
    if (externalPlanRevision <= handledExternalPlanRef.current) return;
    handledExternalPlanRef.current = externalPlanRevision;
    setPlan(loadTripPlan());
    setSelectedStop(null);
  }, [externalPlanRevision]);

  const removeStop = (code: string) => {
    const cities = { ...plan.cities };
    delete cities[code];
    updatePlan({ ...plan, stops: plan.stops.filter((stop) => stop !== code), cities });
    if (selectedStop === code) setSelectedStop(null);
  };

  const moveStop = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= plan.stops.length) return;
    const stops = plan.stops.slice();
    [stops[index], stops[target]] = [stops[target], stops[index]];
    updatePlan({ ...plan, stops, manualOrder: true });
  };

  const setStopCity = (code: string, city: string) => {
    updatePlan({ ...plan, cities: { ...plan.cities, [code]: city } });
  };

  const loadPlanFromJourney = () => {
    if (!graph) return;
    const derived = planFromPlannedStays(
      policy.archive,
      graph,
      plan.origin,
      data.trip,
      defaultTravelerId,
    );
    if (derived.stops.length === 0) {
      setJourneyNotice('当前旅行日期与旅客下没有可载入的计划站点');
      return;
    }
    commit(derived);
    setSelectedStop(null);
    setFocusVersion((version) => version + 1);
    setJourneyNotice(`已从旅迹重新载入 ${derived.stops.length} 站计划行程`);
  };

  const savePlanToJourney = () => {
    if (!desiredPlannedStays) {
      if (tripError(data.trip)) {
        setTripDraft(data.trip);
        setTripEditorOpen(true);
      }
      return;
    }
    onSavePlannedStays(desiredPlannedStays, {
      trip: data.trip,
      previousTrip: data.trip,
      travelerId: defaultTravelerId,
    });
    setJourneyNotice('');
  };

  const cityIndex = useMemo(() => {
    if (!graph) return [];
    const rows: {
      code: string;
      city: string;
      cityLabel: string;
      airports: string;
      international: number;
      text: string;
    }[] = [];
    destinations.forEach((destination) => {
      if (destination.code === 'CN') return;
      landingCities(graph, destination.code).forEach((entry) => {
        const cityLabel = cityZhName(entry.city);
        const airports = entry.airports.map((airport) => airport.iata).join('/');
        rows.push({
          code: destination.code,
          city: entry.city,
          cityLabel,
          airports,
          international: entry.international,
          text: `${destination.name} ${destination.english} ${destination.code} ${cityLabel} ${entry.city} ${entry.airports.map((airport) => airport.iata).join(' ')}`.toLowerCase(),
        });
      });
    });
    return rows;
  }, [graph]);

  const matches = useMemo<PlannerMatch[]>(() => {
    const query = search.trim().toLowerCase();
    const tokens = query.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];
    const countryMatches = destinations
      .filter((destination) => destination.code !== 'CN')
      .filter((destination) => {
        const text =
          `${destination.name} ${destination.english} ${destination.code} ${destination.aliases?.join(' ') ?? ''}`.toLowerCase();
        return tokens.every((token) => text.includes(token));
      });
    if (countryMatches.length > 0) {
      return countryMatches.slice(0, 8).map((destination) => ({ destination }));
    }
    const cityRank = (row: (typeof cityIndex)[number]) => {
      const cityText = `${row.cityLabel} ${row.city} ${row.airports}`.toLowerCase();
      if (cityText === query) return 3;
      if (cityText.split(/\s+/).includes(query)) return 2;
      return cityText.includes(query) ? 1 : 0;
    };
    return cityIndex
      .filter((row) => tokens.every((token) => row.text.includes(token)))
      .filter((row) => findDestination(row.code))
      .sort(
        (left, right) =>
          cityRank(right) - cityRank(left) || right.international - left.international,
      )
      .slice(0, 8)
      .map((row) => ({
        destination: findDestination(row.code)!,
        city: row.city,
        cityLabel: row.cityLabel,
        airports: row.airports,
      }));
  }, [search, cityIndex]);

  const citiesByStop = useMemo(() => {
    const map = new Map<string, LandingCity[]>();
    if (!graph) return map;
    plan.stops.forEach((code) => map.set(code, landingCities(graph, code)));
    return map;
  }, [graph, plan.stops]);

  const tourPoints = useMemo(() => {
    if (!graph || plan.stops.length === 0) return [];
    const coordinateOf = (code: string, city?: string): [number, number] | null => {
      const best = city ? cityAirportsOf(graph, code, city)[0] : undefined;
      if (best) {
        const airportIndex = graph.byIata.get(best.iata);
        if (airportIndex !== undefined) {
          return [graph.airports[airportIndex][4], graph.airports[airportIndex][3]];
        }
      }
      const destination = findDestination(code);
      return destination ? destination.center : null;
    };
    const points: {
      id: string;
      label: string;
      kind?: 'origin' | 'stop';
      coordinates: [number, number];
    }[] = [];
    const originIndex = graph.byIata.get(origin.code);
    if (originIndex !== undefined) {
      points.push({
        id: 'origin',
        label: origin.name,
        kind: 'origin',
        coordinates: [graph.airports[originIndex][4], graph.airports[originIndex][3]],
      });
    }
    plan.stops.forEach((code) => {
      const cities = citiesByStop.get(code) ?? [];
      const city = cities.some((item) => item.city === plan.cities[code])
        ? plan.cities[code]
        : cities[0]?.city;
      const coordinates = coordinateOf(code, city);
      if (!coordinates) return;
      const name = findDestination(code)?.name ?? code;
      points.push({
        id: code,
        label: city ? `${name} · ${cityZhName(city)}` : name,
        coordinates,
      });
    });
    return points;
  }, [graph, plan.stops, plan.cities, origin.code, origin.name, citiesByStop]);

  const legs = useMemo<PlannerLeg[]>(() => {
    if (!graph) return [];
    let from = {
      iata: origin.code,
      countryCode: 'CN',
      cityZh: origin.name,
      name: origin.name,
    };
    return plan.stops.map((code, index) => {
      const name = countryName(code);
      const cities = citiesByStop.get(code) ?? [];
      const cityInfo = cities.find((city) => city.city === plan.cities[code]) ?? cities[0] ?? null;
      const toCity = cityInfo?.city ?? '';
      const toCityZh = cityInfo ? cityZhName(cityInfo.city) : '';
      const toAirports = cityInfo ? cityAirportsOf(graph, code, cityInfo.city) : [];
      let direct: PlannerLeg['direct'] = [];
      let hubs: PlannerHub[] = [];
      let two: PlannerLeg['two'] = null;
      let cityLevel = false;
      let dataMissing = false;
      if (from.iata && toAirports.length > 0) {
        const options = hubOptionsToCity(graph, from.iata, code, toCity);
        if (options) {
          cityLevel = true;
          direct = options.direct.map((airport) => ({ fromIata: from.iata, toIata: airport.iata }));
          hubs = options.hubs.slice(0, direct.length > 0 ? 3 : 6).map((hub) => ({
            country: hub.country,
            combos: hub.combos,
            detourKm: hub.detourKm,
            best: hub.airports
              .slice()
              .sort(
                (left, right) =>
                  right.combos - left.combos ||
                  (left.detourRatio ?? 9) - (right.detourRatio ?? 9) ||
                  (left.detourKm ?? 0) - (right.detourKm ?? 0) ||
                  left.iata.localeCompare(right.iata),
              )
              .slice(0, 1)
              .map((airport) => ({
                iata: airport.iata,
                cityZh: cityZhName(airport.city),
                toAirport: airport.toAirports?.[0]?.iata ?? toAirports[0]?.iata ?? '',
              })),
          }));
        }
        const originIndex = graph.byIata.get(from.iata);
        two =
          originIndex !== undefined
            ? twoStopCombos(graph, graph.airports[originIndex][2], code)
            : null;
      } else if (from.iata) {
        const options = hubOptionsFromAirport(graph, from.iata, code);
        if (!options) {
          dataMissing = true;
        } else {
          direct = options.direct.map((airportIndex) => ({
            fromIata: from.iata,
            toIata: graph.airports[airportIndex][0],
          }));
          hubs = options.hubs.slice(0, direct.length > 0 ? 3 : 6).map((hub) => ({
            country: hub.country,
            combos: hub.combos,
            detourKm: hub.detourKm,
            best: hub.airports
              .slice()
              .sort(
                (left, right) =>
                  right.combos - left.combos ||
                  (left.detourRatio ?? 9) - (right.detourRatio ?? 9) ||
                  (left.detourKm ?? 0) - (right.detourKm ?? 0) ||
                  left.iata.localeCompare(right.iata),
              )
              .slice(0, 1)
              .map((airport) => ({
                iata: airport.iata,
                cityZh: cityZhName(airport.city),
                toAirport: mainCityOf(graph, code),
              })),
          }));
          const originIndex = graph.byIata.get(from.iata);
          if (originIndex !== undefined) {
            two = twoStopCombos(graph, graph.airports[originIndex][2], code);
          }
        }
      } else {
        direct = directPairs(graph, from.countryCode, code).map(([fromIndex, toIndex]) => ({
          fromIata: graph.airports[fromIndex][0],
          toIata: graph.airports[toIndex][0],
        }));
        hubs = oneStopHubs(graph, from.countryCode, code)
          .slice(0, direct.length > 0 ? 3 : 6)
          .map((hub) => ({
            country: hub.country,
            combos: hub.combos,
            detourKm: hub.detourKm,
            best: hub.airports
              .slice()
              .sort(
                (left, right) =>
                  right.combos - left.combos ||
                  (left.detourRatio ?? 9) - (right.detourRatio ?? 9) ||
                  (left.detourKm ?? 0) - (right.detourKm ?? 0) ||
                  left.iata.localeCompare(right.iata),
              )
              .slice(0, 1)
              .map((airport) => ({
                iata: airport.iata,
                cityZh: cityZhName(airport.city),
                toAirport: mainCityOf(graph, code),
              })),
          }));
        two = twoStopCombos(graph, from.countryCode, code);
      }
      const leg: PlannerLeg = {
        index,
        fromIata: from.iata,
        fromName: from.name,
        fromCityZh: from.cityZh,
        fromCode: from.countryCode,
        toCode: code,
        toName: name,
        toCity,
        toCityZh,
        toAirports,
        direct,
        hubs,
        two,
        dataMissing,
        cityLevel,
      };
      from = {
        iata: toAirports[0]?.iata ?? '',
        countryCode: code,
        cityZh: toCityZh || name,
        name,
      };
      return leg;
    });
    // countryName resolves names from the destination catalog and reference countries.
  }, [graph, plan.stops, plan.cities, origin.code, origin.name, citiesByStop, countries]);

  const orderSuggestion = useMemo(() => {
    if (!graph || plan.stops.length < 2 || plan.stops.length > 7) return null;
    return suggestTripOrder(
      graph,
      countries,
      plan.origin,
      plan.stops.map((code) => ({ code })),
    );
  }, [graph, plan.stops, plan.origin, countries]);

  const missingItems = useMemo<PlannerMissingItem[]>(() => {
    if (plan.stops.length === 0) return [];
    const items: PlannerMissingItem[] = [];
    if (!graph && !loading) {
      items.push({
        key: 'flights',
        label: '航线数据未加载',
        detail: '全球航线数据加载失败，无法自动判断落地城市与中转方案，请刷新重试。',
      });
    }
    if (passports.length === 0) {
      items.push({
        key: 'passport',
        label: '缺少旅行证件',
        detail: '档案里还没有选中的旅行证件，无法自动判断各站的入境资格。',
        actions: [{ label: '去选择证件', kind: 'account' }],
      });
    }
    const tripIssue = tripError(data.trip);
    if (tripIssue) {
      items.push({
        key: 'trip-dates',
        label: '旅行计划日期不完整',
        detail: `${tripIssue}；入境资格与停留期按旅行计划计算。`,
        actions: [{ label: '补充日期', kind: 'dates' }],
      });
    }
    plan.stops.forEach((code) => {
      const name = findDestination(code)?.name ?? code;
      if (passports.length > 0 && !policy.pending) {
        const eligibility = results[code];
        if (!eligibility) {
          items.push({
            key: `entry:${code}`,
            code,
            label: `${name}：暂无入境判断数据`,
            detail: '请查看目的地政策并人工确认。',
            actions: [{ label: '查看政策', kind: 'policy' }],
          });
        } else {
          const reasons = cleanReasons(eligibility.reasons);
          const arrival = eligibility.status === 'arrival';
          const needsAction = entryNeedsAction(eligibility.status) && !arrival;
          const unknown = eligibility.status === 'unknown';
          if (arrival || needsAction || unknown || reasons.length > 0) {
            const label =
              arrival || needsAction
                ? `${name}：${eligibility.label}`
                : unknown
                  ? `${name}：入境条件待补充`
                  : `${name}：入境条件需确认`;
            items.push({
              key: `entry:${code}`,
              code,
              label,
              detail: arrival
                ? '抵达时需办理落地签，请确认入境口岸、可停留天数、费用与所需材料。'
                : reasons.length > 0
                  ? reasons.join('；')
                  : needsAction
                    ? '需要提前准备对应签证、电子授权或通行许可。'
                    : '当前政策数据不足，请查看政策并人工确认。',
              actions: arrival
                ? [{ label: '查看政策', kind: 'policy' }]
                : needsAction
                  ? [
                      { label: '录入签证 / 许可', kind: 'visa' },
                      { label: '查看政策', kind: 'policy' },
                    ]
                  : [{ label: '查看政策', kind: 'policy' }],
            });
          }
        }
      }
      if (graph) {
        const cities = citiesByStop.get(code) ?? [];
        if (cities.length === 0) {
          items.push({
            key: `city:${code}`,
            code,
            label: `${name}：暂无落地城市数据`,
            detail: '历史航线快照里没有该目的地的国际机场，无法自动选择落地城市或判断航班。',
            actions: [{ label: '查看政策', kind: 'policy' }],
          });
        }
      }
    });
    if (graph) {
      legs.forEach((leg) => {
        if (leg.dataMissing) {
          items.push({
            key: `leg:${leg.index}`,
            label: `第 ${leg.index + 1} 段：航线数据未覆盖`,
            detail: `${leg.fromName} 的出发机场没有航线数据，无法自动判断直达与中转。`,
          });
        } else if (!leg.direct.length && !leg.hubs.length) {
          items.push({
            key: `leg:${leg.index}`,
            label: `第 ${leg.index + 1} 段：未查到直飞或一次中转`,
            detail: `${leg.fromName} → ${leg.toName}：历史航线未覆盖该组合，需要自行确认多次中转或改选落地城市。`,
          });
        }
      });
    }
    return items;
  }, [
    plan.stops,
    graph,
    loading,
    passports.length,
    policy.pending,
    data.trip,
    results,
    citiesByStop,
    legs,
    onInspectDestination,
  ]);

  const entryGaps = missingItems.filter(
    (item) => item.key.startsWith('entry:') || item.key.startsWith('city:'),
  ).length;
  const routeGaps = missingItems.filter(
    (item) => item.key.startsWith('leg:') || item.key === 'flights',
  ).length;
  const setupGaps = missingItems.filter(
    (item) => item.key === 'passport' || item.key === 'trip-dates',
  ).length;
  const tripReady =
    plan.stops.length > 0 && missingItems.length === 0 && passports.length > 0 && !policy.pending;

  const policyDestination = policyCode ? (findDestination(policyCode) ?? null) : null;
  const policyPaths = policyCode ? (policyResultPaths.get(policyCode) ?? []) : [];
  const policySections = policyDestination
    ? prioritizeUsable(
        passports.map((passport) => ({
          passport,
          paths: policyPaths.filter((path) => path.documentId === passport.id),
        })),
        (section) => section.paths.some((path) => path.state === 'eligible' && path.enabled),
      )
    : [];

  const runMissingAction = (item: PlannerMissingItem, kind: PlannerMissingAction) => {
    if (kind === 'visa' && item.code && passports[0]) {
      onAddVisa(passports[0].id, item.code, false);
    } else if (kind === 'policy' && item.code) {
      setPolicyCode(item.code);
    } else if (kind === 'dates') {
      setTripDraft(data.trip);
      setTripEditorOpen(true);
    } else if (kind === 'account') {
      onOpenAccount();
    }
  };

  const selectedStopDestination = selectedStop ? (findDestination(selectedStop) ?? null) : null;

  const plannerSidebar = (
    <div className="planner-plan-part">
      <label className="planner-field">
        <span>出发城市</span>
        <select
          aria-label="出发城市"
          value={plan.origin}
          onChange={(event) => commit(autoOrder({ ...plan, origin: event.target.value }))}
        >
          {ORIGIN_CITIES.map((city) => (
            <option key={city.code} value={city.code}>
              {city.name} {city.code}
            </option>
          ))}
        </select>
      </label>

      <div className="planner-search">
        <label className="search-box">
          <Search size={17} />
          <input
            aria-label="搜索要加入行程的目的地"
            placeholder="搜索国家或城市，如日本、东京、NRT"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {search && (
            <button aria-label="清空搜索" onClick={() => setSearch('')}>
              <X size={15} />
            </button>
          )}
        </label>
        {search.trim() && (
          <ul className="planner-search-results" aria-label="目的地搜索结果">
            {matches.map((match) => (
              <li key={`${match.destination.code}:${match.city ?? ''}`}>
                <button onClick={() => addStop(match.destination.code, match.city)}>
                  <Flag code={match.destination.flagCode ?? match.destination.code} />
                  <span>
                    <strong>
                      {match.destination.name}
                      {match.cityLabel ? ` · ${match.cityLabel}` : ''}
                    </strong>
                    <small>
                      {match.cityLabel
                        ? `${match.airports} · 将自动选用该城市`
                        : match.destination.english}
                    </small>
                  </span>
                  {plan.stops.includes(match.destination.code) ? (
                    <span className="planner-added">已加入</span>
                  ) : (
                    <span className="planner-add">＋ 加入</span>
                  )}
                </button>
              </li>
            ))}
            {matches.length === 0 && (
              <li className="planner-search-empty">
                没有匹配的目的地，试试国家名、城市名或机场三字码。
              </li>
            )}
          </ul>
        )}
      </div>
      <p className="planner-hint">
        <MapPin size={13} />{' '}
        也可以直接点击地图上的国家加入行程；每一站的落地城市会影响前后两段的航线判断。
      </p>

      {plan.stops.length > 0 && (
        <>
          <div
            className={`planner-overview ${tripReady ? 'is-ready' : 'has-gaps'}`}
            aria-label="行程检查结论"
          >
            <div className="planner-overview-head">
              <strong>
                {policy.pending
                  ? '正在自动检查行程…'
                  : tripReady
                    ? '行程可以走通'
                    : `还不能确认走通 · 待补 ${missingItems.length} 项`}
              </strong>
              <span>自动检查</span>
            </div>
            <p>
              {policy.pending
                ? '正在按当前证件与旅行计划计算各站入境资格与路线缺口。'
                : tripReady
                  ? `按当前证件与旅行计划，${plan.stops.length} 站入境资格${plan.stops.length > 1 ? '均已' : '已'}通过，未发现路线缺口。`
                  : entryGaps > 0
                    ? '有站点的入境资格或落地信息还不完整，按下方清单处理后结果会自动更新。'
                    : routeGaps > 0
                      ? '证件基本可用，但部分航段未查到可行路线，请查看下方路线缺口。'
                      : '基础信息还不完整，补齐后会自动重新检查。'}
            </p>
            {!tripReady && !policy.pending && missingItems.length > 0 && (
              <small>
                入境 / 落地 {entryGaps} 项 · 路线 {routeGaps} 项 · 基础信息 {setupGaps} 项
              </small>
            )}
          </div>
          <div className="planner-plan-meta">
            <div className="planner-plan-row">
              <span>旅行计划</span>
              <strong>
                {PURPOSE_LABELS[data.trip.purpose] ?? data.trip.purpose} ·{' '}
                {data.trip.startsOn || '未设日期'} → {data.trip.endsOn || '未设日期'}
              </strong>
              <button
                className="text-button"
                onClick={() => {
                  setTripDraft(data.trip);
                  setTripEditorOpen((open) => !open);
                }}
              >
                {tripEditorOpen ? '收起' : '调整'}
              </button>
            </div>
            {tripEditorOpen && (
              <div className="planner-trip-editor">
                <label>
                  入境目的
                  <select
                    aria-label="行程旅行目的"
                    value={tripDraft.purpose}
                    onChange={(event) =>
                      applyTripDraft({
                        ...tripDraft,
                        purpose: event.target.value as Trip['purpose'],
                      })
                    }
                  >
                    {TRAVEL_PURPOSES.map((purpose) => (
                      <option key={purpose} value={purpose}>
                        {PURPOSE_LABELS[purpose]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  入境日期
                  <input
                    type="date"
                    aria-label="行程入境日期"
                    value={tripDraft.startsOn}
                    onChange={(event) =>
                      applyTripDraft({ ...tripDraft, startsOn: event.target.value })
                    }
                  />
                </label>
                <label>
                  离境日期
                  <input
                    type="date"
                    aria-label="行程离境日期"
                    value={tripDraft.endsOn}
                    onChange={(event) =>
                      applyTripDraft({ ...tripDraft, endsOn: event.target.value })
                    }
                  />
                </label>
                {tripError(tripDraft) && (
                  <p role="alert" className="inline-error">
                    {tripError(tripDraft)}
                  </p>
                )}
              </div>
            )}
            <div className="planner-plan-row">
              <span>当前证件</span>
              <strong>
                {passports.length
                  ? passports.map((passport) => passport.name).join('、')
                  : '未选择旅行证件'}
              </strong>
              <button className="text-button" onClick={onOpenAccount}>
                管理
              </button>
            </div>
            <div className="planner-plan-row">
              <span>旅迹</span>
              <strong>
                {actualVisits.size > 0 ? `已探索 ${actualVisits.size} 国` : '暂无历史旅行'}
                {plannedJourneyStays.length > 0 ? ` · ${plannedJourneyStays.length} 站计划` : ''}
              </strong>
              {plannedJourneyStays.length > 0 && (
                <button className="text-button" onClick={loadPlanFromJourney}>
                  从旅迹载入
                </button>
              )}
              <button className="text-button" onClick={onOpenJourneys}>
                查看旅迹
              </button>
            </div>
            <div className="planner-journey-sync">
              <button
                className={`button detail-action ${plannerSynced ? 'secondary' : 'primary'}`}
                onClick={savePlanToJourney}
                disabled={plan.stops.length === 0 || !desiredPlannedStays || plannerSynced}
              >
                {plan.stops.length === 0
                  ? '保存为旅迹计划'
                  : plannerSaved
                    ? plannerSynced
                      ? '已同步到旅迹'
                      : '有变更 · 更新旅迹计划'
                    : '保存为旅迹计划'}
              </button>
              <small>
                {plan.stops.length === 0
                  ? '先添加行程站点，再保存到旅迹'
                  : desiredPlannedStays
                    ? plannerSaved
                      ? plannerSynced
                        ? `已按旅行日期为 ${plan.stops.length} 站分配停留日期，可在旅迹查看或编辑`
                        : '行程内容或日期已变化，补全日期后会自动同步到旅迹'
                      : `将按 ${data.trip.startsOn} 至 ${data.trip.endsOn} 自动为 ${plan.stops.length} 站分配停留日期`
                    : '补全旅行日期后才能保存到旅迹'}
              </small>
              {journeyNotice && <small className="planner-journey-notice">{journeyNotice}</small>}
            </div>
          </div>
          <div
            className={`planner-missing ${policy.pending ? 'is-clear' : missingItems.length > 0 ? 'has-items' : 'is-clear'}`}
            aria-label="行程待补齐事项"
          >
            <div className="planner-missing-head">
              <Info size={14} />
              <strong>行程还缺</strong>
              <span>
                {policy.pending
                  ? '检查中'
                  : missingItems.length > 0
                    ? `${missingItems.length} 项`
                    : '已齐全'}
              </span>
            </div>
            {policy.pending ? (
              <p>正在按当前证件与旅行计划重新检查，结果会自动更新。</p>
            ) : missingItems.length > 0 ? (
              <ul>
                {missingItems.map((item) => (
                  <li key={item.key}>
                    <div className="planner-missing-main">
                      {item.code && (
                        <Flag code={findDestination(item.code)?.flagCode ?? item.code} />
                      )}
                      <span>
                        <strong>{item.label}</strong>
                        <small className="planner-missing-details">
                          {item.detail.split('；').map((line) => (
                            <span key={line}>· {line}</span>
                          ))}
                        </small>
                      </span>
                    </div>
                    {item.actions && item.actions.length > 0 && (
                      <div className="planner-missing-actions">
                        {item.actions.map((action) => (
                          <button
                            key={action.kind}
                            className={`text-button planner-missing-action ${action.kind === 'visa' ? 'is-primary' : ''}`}
                            onClick={() => runMissingAction(item, action.kind)}
                          >
                            {action.label}
                            {action.kind === 'policy' && <ArrowUpRight size={12} />}
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>当前证件与旅行计划下，所选站点的入境资格与航线信息没有明显缺口。</p>
            )}
          </div>
        </>
      )}

      {plan.stops.length === 0 ? (
        <div className="planner-empty">
          <Route size={26} />
          <p>还没有行程站点</p>
          <small>上方搜索目的地，或在探索地图的目的地详情里点「加入行程规划」。</small>
        </div>
      ) : (
        <ol className="planner-stops">
          {plan.stops.map((code, index) => {
            const destination = findDestination(code);
            const cities = citiesByStop.get(code) ?? [];
            const chosen = cities.some((city) => city.city === plan.cities[code])
              ? plan.cities[code]
              : (cities[0]?.city ?? '');
            const eligibility = results[code];
            const history = actualVisits.get(code);
            const plannedStay = plannedStayByCode.get(code);
            const journeyHint = plannedStay
              ? `旅迹计划 ${plannedStay.entryOn.slice(5).replace('-', '/')}—${plannedStay.exitOn.slice(5).replace('-', '/')}`
              : history
                ? `已去过 ${history.visits} 次`
                : '首次前往';
            return (
              <li
                key={code}
                className={`planner-stop ${selectedStop === code ? 'selected' : ''}`}
                data-stop-index={index}
              >
                <button
                  className="planner-stop-main"
                  onClick={() => {
                    setSelectedStop(code);
                    setFocusVersion((version) => version + 1);
                  }}
                >
                  <span className="planner-stop-index">{index + 1}</span>
                  <Flag code={destination?.flagCode ?? code} />
                  <span className="planner-stop-name">
                    <strong>{destination?.name ?? stopLabel(code)}</strong>
                    <small>
                      {destination?.english ?? code} · {journeyHint}
                    </small>
                  </span>
                  <span
                    className={`planner-stop-status is-${passports.length === 0 ? 'unknown' : (eligibility?.status ?? 'unknown')}`}
                  >
                    {passports.length === 0
                      ? '未选择旅行证件'
                      : policy.pending
                        ? '正在判断…'
                        : (eligibility?.label ?? '暂无规则数据')}
                  </span>
                </button>
                <div className="planner-stop-city">
                  <label>
                    落地城市
                    <select
                      aria-label={`${stopLabel(code)}的落地城市`}
                      value={chosen}
                      disabled={cities.length === 0}
                      onChange={(event) => setStopCity(code, event.target.value)}
                    >
                      {cities.length === 0 && <option value="">暂无航线数据</option>}
                      {cities.map((city) => (
                        <option key={city.city} value={city.city}>
                          {cityZhName(city.city)}（
                          {city.airports.map((airport) => airport.iata).join('/')}）
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="planner-stop-actions">
                  <button
                    className="icon-button"
                    aria-label={`上移${stopLabel(code)}`}
                    disabled={index === 0}
                    onClick={() => moveStop(index, -1)}
                  >
                    <ChevronUp size={15} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`下移${stopLabel(code)}`}
                    disabled={index === plan.stops.length - 1}
                    onClick={() => moveStop(index, 1)}
                  >
                    <ChevronDown size={15} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`移除${stopLabel(code)}`}
                    onClick={() => removeStop(code)}
                  >
                    <X size={15} />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );

  const routeContent = (
    <div className="planner-route">
      {loading && <p className="reference-note">正在读取全球航线数据…</p>}
      {!loading && !graph && (
        <p className="reference-note">
          全球航线数据没有加载成功，暂时无法判断直达与中转，请刷新页面重试。
        </p>
      )}
      {graph && plan.stops.length === 0 && (
        <p className="reference-note">
          先把目的地加入左侧行程，这里会按每站选定的落地城市逐段判断要不要中转、有多少个中转方案可选。
        </p>
      )}
      {graph && plan.stops.length > 0 && (
        <>
          <p className="reference-note">
            从 {origin.name} {origin.code} 出发，共 {plan.stops.length}{' '}
            站；每一站可以改选落地城市，下面按城市逐段判断直达与中转。
          </p>
          <p className="reference-source">{ROUTE_SOURCE_NOTE}</p>
          <div className="planner-entry-summary" aria-label="行程入境资格自动检查">
            <div className="planner-entry-summary-head">
              <ShieldCheck size={14} />
              <strong>入境资格</strong>
              <small>
                按当前证件与档案旅行计划（{PURPOSE_LABELS[data.trip.purpose] ?? data.trip.purpose}，
                {data.trip.startsOn || '未设出发日'} 至 {data.trip.endsOn || '未设返程日'}
                ）自动判断， 各站按分配的停留日期检查
              </small>
            </div>
            <ul>
              {plan.stops.map((code) => {
                const eligibility = results[code];
                const status =
                  passports.length === 0 ? 'unknown' : (eligibility?.status ?? 'unknown');
                return (
                  <li key={`entry:${code}`}>
                    <Flag code={findDestination(code)?.flagCode ?? code} />
                    <span className="planner-entry-name">{countryName(code)}</span>
                    <span className={`planner-stop-status is-${status}`}>
                      {passports.length === 0
                        ? '未选择旅行证件'
                        : policy.pending
                          ? '正在判断…'
                          : (eligibility?.label ?? '暂无规则数据')}
                    </span>
                    {stopDates?.[code] && (
                      <small className="planner-entry-reason">
                        <span>
                          本段 {stopDates[code].entryOn} 至 {stopDates[code].exitOn}（
                          {daysBetween(stopDates[code].entryOn, stopDates[code].exitOn) + 1} 天）
                        </span>
                      </small>
                    )}
                    {eligibility && cleanReasons(eligibility.reasons).length > 0 && (
                      <small className="planner-entry-reason">
                        {cleanReasons(eligibility.reasons).map((reason) => (
                          <span key={reason}>· {reason}</span>
                        ))}
                      </small>
                    )}
                    <button
                      className="text-button planner-policy-button"
                      onClick={() => setPolicyCode(code)}
                    >
                      查看政策 <ArrowUpRight size={12} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          {legs.map((leg) => {
            const toLabel = leg.toCityZh
              ? `${leg.toName} · ${leg.toCityZh} ${leg.toAirports.map((airport) => airport.iata).join('/')}`
              : leg.toName;
            const badge = leg.dataMissing
              ? '数据未覆盖'
              : leg.direct.length > 0
                ? `历史航线有直飞 · ${leg.direct.length} 个城市对`
                : '历史航线未查到直飞';
            const fromKey = leg.fromIata || mainCityOf(graph, leg.fromCode) || leg.fromName;
            const toKey =
              leg.toAirports.length > 0
                ? leg.toAirports[0].iata
                : mainCityOf(graph, leg.toCode) || leg.toName;
            return (
              <article className="planner-leg" key={`${leg.toCode}:${leg.index}`}>
                <div className="planner-leg-head">
                  <strong>
                    第 {leg.index + 1} 段 ·{' '}
                    {leg.fromIata
                      ? `${leg.fromCityZh || leg.fromName} ${leg.fromIata} → ${toLabel}`
                      : `${leg.fromName} ${leg.fromCode} → ${leg.toName}`}
                  </strong>
                  <span
                    className={`planner-leg-badge ${leg.dataMissing ? 'is-missing' : leg.direct.length > 0 ? 'is-direct' : 'is-transfer'}`}
                  >
                    {badge}
                  </span>
                </div>
                {leg.dataMissing ? (
                  <p className="reference-note">航线数据里没有这个出发机场，无法判断。</p>
                ) : (
                  <>
                    {leg.direct.length > 0 ? (
                      <p className="planner-leg-line">
                        历史航线中的直飞城市对（共 {leg.direct.length} 个，列出前{' '}
                        {Math.min(leg.direct.length, 5)} 个）：
                        {leg.direct
                          .slice(0, 5)
                          .map((item) => `${item.fromIata} → ${item.toIata}`)
                          .join('；')}
                      </p>
                    ) : (
                      <p className="planner-leg-line">
                        历史航线数据里没有
                        {leg.toCityZh
                          ? `${leg.fromCityZh || leg.fromName} 到 ${leg.toCityZh}`
                          : '这两地之间'}
                        的直飞航线，通常需要中转。
                      </p>
                    )}
                    {leg.hubs.length > 0 ? (
                      <>
                        <p className="planner-leg-line">
                          {leg.direct.length > 0
                            ? `备选一次中转（已自动过滤明显绕路）：按额外航程由少到多列出 ${leg.hubs.length} 个较顺路的枢纽国家。`
                            : `一次中转方案（已自动过滤明显绕路）：按额外航程由少到多列出 ${leg.hubs.length} 个较顺路的枢纽国家。`}
                        </p>
                        <ol className="planner-hubs">
                          {leg.hubs.map((hub) => {
                            const hubAirport = hub.best[0];
                            const hubCityZh = hubAirport?.cityZh ?? '';
                            const destIata =
                              hubAirport?.toAirport ||
                              leg.toAirports[0]?.iata ||
                              mainCityOf(graph, leg.toCode);
                            return (
                              <li key={`${hub.country}:${hubAirport?.iata ?? ''}`}>
                                <div className="planner-hub-main">
                                  <span>
                                    {countryName(hub.country)} {hub.country} ·{' '}
                                    {hub.best
                                      .map((airport) => `${airport.cityZh} ${airport.iata}`)
                                      .join(' / ')}
                                  </span>
                                  <span className="planner-hub-count">
                                    {hub.combos} 条航线组合
                                    {hub.detourKm !== undefined && hub.detourKm > 0
                                      ? ` · 多飞约 ${Math.round(hub.detourKm)} 公里`
                                      : ''}
                                  </span>
                                </div>
                                <div className="planner-hub-links">
                                  <button
                                    className="text-button planner-policy-button"
                                    onClick={() => {
                                      if (findDestination(hub.country)) setPolicyCode(hub.country);
                                      else onInspectDestination?.(hub.country);
                                    }}
                                  >
                                    查看政策 <ArrowUpRight size={12} />
                                  </button>
                                  {fromKey && hubAirport && (
                                    <>
                                      <a
                                        href={flightLink(provider, fromKey, hubAirport.iata)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                      >
                                        查 {leg.fromCityZh || leg.fromName}→{hubCityZh} 航班
                                      </a>
                                      <a
                                        href={flightLink(provider, hubAirport.iata, destIata)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                      >
                                        查 {hubCityZh}→{leg.toCityZh || leg.toName} 航班
                                      </a>
                                    </>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ol>
                      </>
                    ) : leg.direct.length === 0 ? (
                      <p className="planner-leg-line">
                        也没有查到一次中转的枢纽，需要两次或以上中转。
                      </p>
                    ) : null}
                    {leg.two && leg.direct.length === 0 && (
                      <p className="planner-leg-line">
                        {leg.two.countryPairs > 0
                          ? `两次中转还有 ${leg.two.countryPairs} 种国家组合（只统计数量，不逐条列出）。`
                          : '两次中转的组合也没有查到，请直接向航司或订票平台确认。'}
                      </p>
                    )}
                    <div className="reference-actions planner-leg-actions">
                      <a
                        href={flightLink(provider, fromKey, toKey)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        查 {leg.fromCityZh || leg.fromName}→{leg.toCityZh || leg.toName} 航班{' '}
                        <ArrowUpRight size={13} />
                      </a>
                    </div>
                  </>
                )}
              </article>
            );
          })}

          {plan.stops.length > 7 && (
            <p className="reference-note">
              站点超过 7 个时不做顺序穷举，这里只逐段判断直达与中转。
            </p>
          )}
          {plan.stops.length >= 2 && plan.stops.length <= 7 && !orderSuggestion && (
            <p className="reference-note">缺少坐标或航线数据，无法给出顺序建议。</p>
          )}
          {orderSuggestion && (
            <div className="planner-order-box">
              <strong>顺序建议</strong>
              {orderSuggestion.same ? (
                <p>
                  已自动按「中转最少、总航程最短」排序：{orderSuggestion.best.transfers}{' '}
                  段需要中转，约 {Math.round(orderSuggestion.best.km)} 公里（不含返程）。
                </p>
              ) : (
                <>
                  <p>
                    当前为手动顺序；自动排序建议{' '}
                    {orderSuggestion.order.map((code) => countryName(code)).join(' → ')}：
                    {orderSuggestion.best.transfers} 段需要中转、约{' '}
                    {Math.round(orderSuggestion.best.km)} 公里；当前顺序是{' '}
                    {orderSuggestion.current.transfers} 段、约{' '}
                    {Math.round(orderSuggestion.current.km)} 公里（不含返程）。
                  </p>
                  <button
                    className="button primary detail-action"
                    onClick={() => {
                      const byCode = new Map(plan.stops.map((code) => [code, code]));
                      const nextStops = orderSuggestion.order
                        .map((code) => byCode.get(code))
                        .filter((code): code is string => !!code);
                      if (nextStops.length === plan.stops.length) {
                        const cleared = { ...plan, stops: nextStops };
                        delete cleared.manualOrder;
                        updatePlan(autoOrder(cleared, true));
                      }
                    }}
                  >
                    恢复自动顺序
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );

  return (
    <div
      className="explorer with-detail planner-explorer"
      data-open-panel={panel ?? ''}
      data-has-detail={!!selectedStop}
    >
      <main className="map-stage planner-map-stage">
        {controls}
        <MapBinding
          mode="planner"
          initialRegionId="CN"
          tour={tourPoints}
          statuses={statuses}
          highlightedIds={plan.stops}
          selected={selectedStopDestination}
          focusVersion={focusVersion}
          onSelect={(destination: Destination) =>
            addStop(destination.parentCode ?? destination.code)
          }
          onClear={() => setSelectedStop(null)}
        />
      </main>
      <MapPanelStack
        open={panel}
        onChange={setPanel}
        first={{
          title: '行程规划',
          subtitle: `${origin.name} 出发 · ${plan.stops.length} 站${
            plan.stops.length > 0
              ? policy.pending
                ? ' · 检查中'
                : missingItems.length > 0
                  ? ` · 待补 ${missingItems.length} 项`
                  : ' · 已就绪'
              : ''
          }`,
          icon: <Route size={19} />,
          content: (
            <div className="planner-sidebar">
              {plannerSidebar}
              {plan.stops.length > 0 && routeContent}
              <p className="planner-storage-note">
                <ShieldCheck size={13} /> 行程草稿保存在当前浏览器，不会改动 VisaMap
                的证件与旅迹档案。
              </p>
            </div>
          ),
        }}
        second={{
          contentKey: `${plan.stops.join(',')}`,
          title: '应急清单',
          subtitle:
            plan.stops.length > 0
              ? `应急电话与出行备用清单 · ${plan.stops.length} 站`
              : '应急电话与出行备用清单',
          icon: <ShieldCheck size={19} />,
          content: (
            <div className="planner-sidebar">
              <EmergencyReference codes={plan.stops} showKit />
            </div>
          ),
        }}
      />
      {policyDestination && (
        <div
          className="planner-policy-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPolicyCode(null);
          }}
        >
          <aside
            className="planner-policy-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={`${policyDestination.name} 入境政策`}
          >
            <header className="planner-policy-head">
              <Flag code={policyDestination.flagCode ?? policyDestination.code} />
              <div>
                <h2>{policyDestination.name}</h2>
                <small>
                  {plan.stops.includes(policyDestination.code)
                    ? '行程站点 · 查看入境路径并直接补充证件'
                    : '中转枢纽 · 查看是否需要过境签或入境许可'}
                </small>
              </div>
              {results[policyDestination.code] && (
                <StatusBadge
                  status={results[policyDestination.code].status}
                  label={results[policyDestination.code].label}
                />
              )}
              <button
                className="icon-button"
                aria-label="关闭政策详情"
                onClick={() => setPolicyCode(null)}
              >
                <X size={18} />
              </button>
            </header>
            <div className="planner-policy-body">
              {passports.length === 0 ? (
                <p className="reference-note">
                  当前没有选中的旅行证件，请先选择证件再查看入境路径。
                </p>
              ) : (
                policySections.map(({ passport, paths }) => (
                  <EntryPolicySection
                    key={passport.id}
                    data={data}
                    archive={policy.archive}
                    bundle={policy.bundle}
                    paths={paths}
                    passport={passport}
                    destination={policyDestination}
                    tripDates={policyCode ? stopDates?.[policyCode] : undefined}
                    onArchiveChange={onArchiveChange}
                    onEditPassport={onEditPassport}
                    onEditVisa={onEditVisa}
                    onAddVisa={onAddVisa}
                    onSelect={(destination) => setPolicyCode(destination.code)}
                    onRecordTravel={onRecordTravel}
                    results={results}
                  />
                ))
              )}
              <DestinationReference destination={policyDestination} results={results} />
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
