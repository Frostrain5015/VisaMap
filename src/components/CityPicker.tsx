import { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { CityLocation } from '../model/v2';
import { loadCities, searchCities, scopeCities } from '../cities';
import type { CatalogCity } from '../cities';
import { LoadingState } from './Motion';
import { MotionList, ContentTransition } from './ContentMotion';
import './cities.css';

export default function CityPicker({
  countryId,
  jurisdictionId,
  value,
  onChange,
}: {
  countryId: string;
  jurisdictionId: string;
  value: CityLocation[];
  onChange: (cities: CityLocation[]) => void;
}) {
  const [cities, setCities] = useState<CatalogCity[]>([]),
    [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setCities([]);
    setQuery('');
    void loadCities(countryId, controller.signal)
      .then((items) => scopeCities(items, jurisdictionId, countryId, controller.signal))
      .then((items) => {
        if (!controller.signal.aborted) setCities(items);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted)
          setError(err instanceof Error ? err.message : '城市加载失败');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [countryId, jurisdictionId, retry]);
  const matches = searchCities(cities, query)
    .filter((city) => !value.some((selected) => selected.id === city.id))
    .slice(0, query.trim() ? 20 : 6);
  return (
    <section className="city-picker" aria-label="到访城市">
      <label className="city-search-label">
        到访城市（选填）
        <span className="city-search">
          <Search size={16} />
          <input
            aria-label="搜索到访城市"
            value={query}
            placeholder="搜索城市名称"
            onChange={(event) => setQuery(event.target.value)}
            maxLength={100}
          />
        </span>
      </label>
      <MotionList className="city-selected">
        {value.map((city) => (
          <span key={city.id}>
            {city.name}
            <button
              type="button"
              aria-label={`移除城市：${city.name}`}
              onClick={() => onChange(value.filter((item) => item.id !== city.id))}
            >
              <X size={13} />
            </button>
          </span>
        ))}
      </MotionList>
      <ContentTransition
        identity={`${countryId}:${loading ? 'loading' : error ? 'error' : 'ready'}`}
        className="city-results-transition"
      >
        {loading ? (
          <LoadingState compact label="正在加载城市" />
        ) : error ? (
          <p role="alert">
            {error}{' '}
            <button type="button" className="text-button" onClick={() => setRetry(retry + 1)}>
              重试
            </button>
          </p>
        ) : (
          <>
            <div className="city-results">
              {matches.map((city) => (
                <button
                  type="button"
                  key={city.id}
                  disabled={value.length >= 100}
                  onClick={() => {
                    const { id, name, english, countryId, longitude, latitude } = city;
                    onChange([...value, { id, name, english, countryId, longitude, latitude }]);
                    setQuery('');
                  }}
                >
                  <span>{city.name}</span>
                  <small>
                    {city.english} · {city.admin}
                  </small>
                </button>
              ))}
            </div>
            {!matches.length && <p className="form-note">没有匹配城市，可以继续保存国家记录。</p>}
          </>
        )}
      </ContentTransition>
      <a
        className="city-attribution"
        href="https://www.geonames.org/"
        target="_blank"
        rel="noreferrer"
      >
        GeoNames · CC BY 4.0
      </a>
    </section>
  );
}
