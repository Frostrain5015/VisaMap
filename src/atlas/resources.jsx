/**
 * 运行时图集静态资源持有器：
 * 存放首屏拉取的全球地理边界、地名词典、精选点位与政策元信息，供各视图模块同步读取。
 */
import { gateway } from './gateway';
const [directory, bundle] = await Promise.all([gateway.directory(), gateway.policy()]);
const flags = Object.fromEntries(
  Object.entries(
    import.meta.glob('../../public/flags/*.svg', { eager: true, query: '?url', import: 'default' }),
  ).map(([path, url]) => [path.split('/').at(-1).split('.')[0].toUpperCase(), url]),
);
const docs = Object.fromEntries(
  Object.entries(
    import.meta.glob('../../public/document-covers/*.webp', {
      eager: true,
      query: '?url',
      import: 'default',
    }),
  ).map(([path, url]) => [path.split('/').at(-1).split('.')[0], url]),
);
const RES = { ...directory, flags, docs };
const { region, primaryCity } = RES;
export { primaryCity, bundle, RES, region };
