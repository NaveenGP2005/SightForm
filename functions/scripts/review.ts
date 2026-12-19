/**
 * Newly read pages wait here until a person has seen that nothing is written on
 * them (the server cannot tell handwriting from print).
 *
 *   npm run review               saves each waiting page to .data/review/ to look at
 *   npm run review -- <layoutId> shares that one with other phones
 *   npm run review -- --remove <layoutId>  deletes it: blueprint, page and recordings
 *
 * Needs TABLE and BUCKET (outputs of the backend stack) and the AWS profile.
 */
import { DeleteObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { awsStore } from '../blueprint/aws-store';
import { imageSize } from '../blueprint/image';

const { TABLE, BUCKET } = process.env;
if (!TABLE || !BUCKET) throw new Error('set TABLE and BUCKET');
const { store } = awsStore(TABLE, BUCKET);
const [approve, remove] = process.argv[2] === '--remove' ? [undefined, process.argv[3]] : [process.argv[2]];

if (process.argv[2] === '--remove') {
  if (!remove || !(await store.blueprint(remove))) throw new Error(`no form ${remove ?? '(give its id)'}`);
  const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  const s3 = new S3Client({});
  // The entry goes first, so no phone is offered a form whose files are going.
  for (const pk of [`layout#${remove}`, `held#${remove}`]) await db.send(new DeleteCommand({ TableName: TABLE, Key: { pk } }));
  const { Contents = [] } = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: `forms/${remove}` }));
  for (const { Key } of Contents) await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key }));
  console.log(`removed ${remove} and ${Contents.length} stored files`);
} else if (approve) {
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
