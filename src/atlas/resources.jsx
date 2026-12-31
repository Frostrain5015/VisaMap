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
const RES = { ...directory, flags, docs, vectors: new Set(directory.keys) };
const { region, primaryCity } = RES;
export { primaryCity, bundle, RES, region };
