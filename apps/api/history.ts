import type { Database } from './database';
import {
  NormalizedArchiveRepository,
  InvalidNormalizedArchive,
  NormalizedArchiveConflict,
} from './normalizedArchive';
import { parseStay } from '../../src/model/v2';
export class HistoryRepository {
  private readonly archives: NormalizedArchiveRepository;
  constructor(db: Database) {
    this.archives = new NormalizedArchiveRepository(db);
  }
  async load(owner: string) {
    const { data, revision } = await this.archives.load(owner);
    return { revision, items: data?.stays ?? [] };
  }
  async save(owner: string, revision: number, input: unknown, id?: string) {
    const stay = parseStay(input);
    if (!stay || (id !== undefined && stay.id !== id))
      throw new InvalidNormalizedArchive('旅行记录格式无效');
    const archive = await this.archives.load(owner);
    if (archive.revision !== revision) throw new NormalizedArchiveConflict();
    if (!archive.data) throw new InvalidNormalizedArchive('请先建立用户档案');
    if (id !== undefined && !archive.data.stays.some((s) => s.id === id))
      throw new InvalidNormalizedArchive('旅行记录不存在');
    if (id === undefined && archive.data.stays.some((s) => s.id === stay.id))
      throw new InvalidNormalizedArchive('旅行记录ID已存在');
    return this.archives.save(owner, revision, {
      ...archive.data,
      stays:
        id === undefined
          ? [...archive.data.stays, stay]
          : archive.data.stays.map((s) => (s.id === id ? stay : s)),
    });
  }
  async remove(owner: string, revision: number, id: string) {
    const archive = await this.archives.load(owner);
    if (archive.revision !== revision) throw new NormalizedArchiveConflict();
    if (!archive.data || !archive.data.stays.some((s) => s.id === id))
      throw new InvalidNormalizedArchive('旅行记录不存在');
    return this.archives.save(owner, revision, {
      ...archive.data,
      stays: archive.data.stays.filter((s) => s.id !== id),
    });
  }
}
