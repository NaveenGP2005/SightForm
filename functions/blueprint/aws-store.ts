/**
 * DynamoDB holds blueprints, job states and the daily count; S3 holds the blank
 * pages. Uploads are deleted as soon as they are read, and by a one-day rule.
 */
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { Blueprint } from '../../web/src/types';
import type { Job } from '../shared/api';
import type { Store } from './ports';

const DAY = 86_400;

/** Compiled forms are kept; uploads waiting to be read are not. */
const key = (id: string) => (id.startsWith('form-') ? `forms/${id}` : `uploads/${id}`);

export function awsStore(table: string, bucket: string) {
  const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  const s3 = new S3Client({});

  const get = async (pk: string) => (await db.send(new GetCommand({ TableName: table, Key: { pk } }))).Item;
  const put = (pk: string, item: Record<string, unknown>) => db.send(new PutCommand({ TableName: table, Item: { pk, ...item } }));
  const expires = () => Math.floor(Date.now() / 1000) + DAY;

  const store: Store = {
    layouts: async () => {
      const out: { layoutId: string; templateSignature: string }[] = [];
      let from: Record<string, unknown> | undefined;
      do {
        const page = await db.send(
          new ScanCommand({
            TableName: table,
            FilterExpression: 'begins_with(pk, :p)',
            ExpressionAttributeValues: { ':p': 'layout#' },
            ProjectionExpression: 'layoutId, templateSignature',
            ExclusiveStartKey: from,
          }),
        );
        out.push(...((page.Items ?? []) as typeof out));
        from = page.LastEvaluatedKey;
      } while (from);
      return out;
    },
    blueprint: async (id) => {
      const item = await get(`layout#${id}`);
      return item ? (JSON.parse(item.json as string) as Blueprint) : null;
    },
    saveBlueprint: async (b) => {
      await put(`layout#${b.layoutId}`, { layoutId: b.layoutId, templateSignature: b.templateSignature, json: JSON.stringify(b) });
    },
    hold: async (id) => {
      await put(`held#${id}`, {});
    },
    release: async (id) => {
      await db.send(new DeleteCommand({ TableName: table, Key: { pk: `held#${id}` } }));
    },
    isHeld: async (id) => (await get(`held#${id}`)) !== undefined,
    image: async (id) => {
      try {
        const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key(id) }));
        return await object.Body!.transformToByteArray();
      } catch (error) {
        if ((error as Error).name === 'NoSuchKey') return null;
        throw error;
      }
    },
    saveImage: async (id, image) => {
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key(id), Body: image }));
    },
    deleteImage: async (id) => {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key(id) }));
    },
    job: async (id) => {
      const item = await get(`job#${id}`);
      return item ? (JSON.parse(item.json as string) as Job) : null;
    },
    saveJob: async (id, job) => {
      await put(`job#${id}`, { json: JSON.stringify(job), expires: expires() });
    },
  };

  /** Cost guard: true if one more compile is allowed today. */
  const takeCompile = async (day: string, limit: number): Promise<boolean> => {
    try {
      await db.send(
        new UpdateCommand({
          TableName: table,
          Key: { pk: `count#${day}` },
          UpdateExpression: 'ADD used :one SET expires = :e',
          ConditionExpression: 'attribute_not_exists(used) OR used < :max',
          ExpressionAttributeValues: { ':one': 1, ':max': limit, ':e': expires() + DAY },
        }),
      );
      return true;
    } catch (error) {
      if ((error as Error).name === 'ConditionalCheckFailedException') return false;
      throw error;
    }
  };

  return { store, takeCompile };
}
