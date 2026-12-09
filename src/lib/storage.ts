import {
  DeleteObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { env } from './env';

let client: S3Client | undefined;

function s3(): S3Client {
  client ??= new S3Client({
    endpoint: env.s3Endpoint,
    region: env.s3Region,
    forcePathStyle: true,
    credentials: { accessKeyId: env.s3AccessKey, secretAccessKey: env.s3SecretKey },
  });
  return client;
}

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  await s3().send(
    new PutObjectCommand({
      Bucket: env.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      ContentLength: body.length,
    }),
  );
}

export async function getObject(key: string): Promise<Buffer> {
  const res = await s3().send(new GetObjectCommand({ Bucket: env.bucket, Key: key }));
  if (!res.Body) throw new Error(`empty object ${key}`);
  return Buffer.from(await res.Body.transformToByteArray());
}

/** Encode each path segment, keep the slashes. */
export function encodeKey(key: string): string {
  return key.split('/').map(encodeURIComponent).join('/');
}

/** The link handed to models and browsers. */
export function publicUrl(key: string): string {
  return `${env.publicBucketUrl}/${encodeKey(key)}`;
}

/** The bucket key behind a publicUrl (null for any other URL). */
export function keyOfPublicUrl(url: string): string | null {
  const base = `${env.publicBucketUrl}/`;
  return url.startsWith(base) ? url.slice(base.length).split('/').map(decodeURIComponent).join('/') : null;
}

/** The same object as the s2v container reaches it. */
export function internalUrl(key: string): string {
  return `${env.internalBucketUrl}/${encodeKey(key)}`;
}

export const sourceKey = (projectId: string, n: number, path: string) => `projects/${projectId}/v${n}/source/${path}`;
export const outputKey = (projectId: string, n: number, name: string) => `projects/${projectId}/v${n}/output/${name}`;

/** Like getObject, but null when the key does not exist. */
export async function getObjectOrNull(key: string): Promise<Buffer | null> {
  try {
    return await getObject(key);
  } catch (e) {
    const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (err.name === 'NoSuchKey' || err.name === 'NotFound' || err.$metadata?.httpStatusCode === 404) return null;
    throw e;
  }
}

export async function deleteObject(key: string): Promise<void> {
  await s3().send(new DeleteObjectCommand({ Bucket: env.bucket, Key: key }));
}

export const uploadKey = (projectId: string, path: string) => `projects/${projectId}/uploads/${path}`;

export async function objectExists(key: string): Promise<boolean> {
  try {
    await s3().send(new HeadObjectCommand({ Bucket: env.bucket, Key: key }));
    return true;
  } catch (e) {
    const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (err.name === 'NotFound' || err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) return false;
    throw e;
  }
}
