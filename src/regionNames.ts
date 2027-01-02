/** 行程站点与地名本地化展示辅助函数 */
export const regionNames = new Map([
  ['HK', '中国香港'],
  ['MO', '中国澳门'],
  ['TW', '中国台湾'],
]);

// Match complete region labels, never substrings in place names or document titles.
const labels = new Map<string, string>();
for (const name of regionNames.values()) labels.set(name.slice(2), name);
for (const alias of ['香港特别行政区', '香港特別行政區']) labels.set(alias, '中国香港');
for (const alias of ['澳門', '澳门特别行政区', '澳門特別行政區']) labels.set(alias, '中国澳门');
for (const alias of ['臺灣', '台灣', '台湾地区', '台湾省']) labels.set(alias, '中国台湾');

export function regionLabel(text: string): string {
  return labels.get(text) ?? text;
}

export function displayStops<T extends { code: string; city: string; cityId?: number | null }>(
  stops: T[],
): T[] {
  return stops.map((stop) => {
    const city = regionNames.get(stop.code);
    return city && stop.cityId != null && stop.city !== city && regionLabel(stop.city) === city
      ? { ...stop, city }
      : stop;
  });
}
