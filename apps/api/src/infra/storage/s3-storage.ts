import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Readable } from 'node:stream';
import type { S3StorageEnv } from '../../config/env.js';
import { assertValidKeyPrefix, assertValidObjectKey, type ManagedObjectStorage } from './object-storage.js';

/**
 * Driver S3 compatível (Cloudflare R2, AWS S3, SeaweedFS do profile `s3`). Usado com `STORAGE_DRIVER=s3`, o caminho
 * da migração para a nuvem (ADR-015). `ping()` faz `HeadBucket`: bucket inexistente ou credencial inválida → 503.
 */
export function createS3Storage(env: Omit<S3StorageEnv, 'STORAGE_DRIVER'>): ManagedObjectStorage {
  const client = new S3Client({
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
  });
  const Bucket = env.S3_BUCKET;
  return {
    async put(key, body, contentType, metadata) {
      assertValidObjectKey(key);
      await client.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType, Metadata: metadata }));
    },
    async get(key) {
      assertValidObjectKey(key);
      try {
        const res = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        return { body: res.Body as Readable, contentType: res.ContentType, size: res.ContentLength };
      } catch (error) {
        if ((error as { name?: string }).name === 'NoSuchKey') return null;
        throw error;
      }
    },
    async delete(key) {
      assertValidObjectKey(key);
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
    async ping() {
      await client.send(new HeadBucketCommand({ Bucket }));
    },
    async *listKeys(prefix = '') {
      assertValidKeyPrefix(prefix);
      let ContinuationToken: string | undefined;
      do {
        const page = await client.send(new ListObjectsV2Command({ Bucket, Prefix: prefix || undefined, ContinuationToken }));
        for (const object of page.Contents ?? []) {
          if (object.Key !== undefined) yield object.Key;
        }
        ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (ContinuationToken);
    },
  };
}
