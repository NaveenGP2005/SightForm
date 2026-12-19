/**
 * Newly read pages wait here until a person has seen that nothing is written on
 * them (the server cannot tell handwriting from print).
 *
 *   npm run review               saves each waiting page to .data/review/ to look at
 *   npm run review -- <layoutId> shares that one with other phones
 *
 * Needs TABLE and BUCKET (outputs of the backend stack) and the AWS profile.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { awsStore } from '../blueprint/aws-store';
import { imageSize } from '../blueprint/image';

const { TABLE, BUCKET } = process.env;
if (!TABLE || !BUCKET) throw new Error('set TABLE and BUCKET');
const { store } = awsStore(TABLE, BUCKET);
const approve = process.argv[2];

if (approve) {
  if (!(await store.isHeld(approve))) throw new Error(`${approve} is not waiting`);
  await store.release(approve);
  console.log(`${approve} is now shared`);
} else {
  const dir = fileURLToPath(new URL('../.data/review/', import.meta.url));
  await mkdir(dir, { recursive: true });
  let waiting = 0;
  for (const { layoutId } of await store.layouts()) {
    if (!(await store.isHeld(layoutId))) continue;
    waiting++;
    const image = await store.image(layoutId);
    const file = `${dir}${layoutId}.${image && imageSize(image)?.type === 'image/png' ? 'png' : 'jpg'}`;
    if (image) await writeFile(file, image);
    console.log(layoutId, (await store.blueprint(layoutId))?.formTitle, image ? file : '(page missing)');
  }
  console.log(waiting ? 'Look at each page, then: npm run review -- <layoutId>' : 'Nothing is waiting.');
}
