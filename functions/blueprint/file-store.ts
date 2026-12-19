/** The local stand-in for DynamoDB and S3: a folder of files. */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Blueprint } from '../../web/src/types';
import type { Job } from '../shared/api';
import type { Store } from './ports';

export async function fileStore(dir: string): Promise<Store> {
  for (const sub of ['layouts', 'images', 'jobs', 'held']) await mkdir(join(dir, sub), { recursive: true });
  const read = async (path: string): Promise<Buffer | null> => {
    try {
      return await readFile(join(dir, path));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  };
  const json = async <T>(path: string): Promise<T | null> => {
    const data = await read(path);
    return data ? (JSON.parse(data.toString('utf8')) as T) : null;
  };

  return {
    layouts: async () =>
      Promise.all(
        (await readdir(join(dir, 'layouts'))).map(async (file) => {
          const b = (await json<Blueprint>(`layouts/${file}`))!;
          return { layoutId: b.layoutId, templateSignature: b.templateSignature };
        }),
      ),
    blueprint: (id) => json<Blueprint>(`layouts/${id}.json`),
    saveBlueprint: (b) => writeFile(join(dir, `layouts/${b.layoutId}.json`), JSON.stringify(b, null, 2)),
    hold: (id) => writeFile(join(dir, `held/${id}`), ''),
    release: (id) => rm(join(dir, `held/${id}`), { force: true }),
    isHeld: async (id) => (await read(`held/${id}`)) !== null,
    image: (id) => read(`images/${id}`),
    saveImage: (id, image) => writeFile(join(dir, `images/${id}`), image),
    deleteImage: (id) => rm(join(dir, `images/${id}`), { force: true }),
    job: (id) => json<Job>(`jobs/${id}.json`),
    saveJob: (id, job) => writeFile(join(dir, `jobs/${id}.json`), JSON.stringify(job)),
  };
}
