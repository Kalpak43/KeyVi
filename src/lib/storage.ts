import {
  DeleteObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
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

// presigned URLs are used by the render gateway: no default checksum (a signed CRC of an empty body would break the PUT)
let signer: S3Client | undefined;

function s3Signer(): S3Client {
  signer ??= new S3Client({
    endpoint: env.s3Endpoint,
    region: env.s3Region,
    forcePathStyle: true,
    credentials: { accessKeyId: env.s3AccessKey, secretAccessKey: env.s3SecretKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return signer;
}

/** A presigned GET of `key`, valid `expiresIn` seconds, on S3_ENDPOINT (so S3_ENDPOINT must be reachable by whoever uses it). */
export function presignGet(key: string, expiresIn: number): Promise<string> {
  return getSignedUrl(s3Signer(), new GetObjectCommand({ Bucket: env.bucket, Key: key }), { expiresIn });
}

/** A presigned PUT of `key`; the upload must send exactly this Content-Type. */
export function presignPut(key: string, contentType: string, expiresIn: number): Promise<string> {
  return getSignedUrl(s3Signer(), new PutObjectCommand({ Bucket: env.bucket, Key: key, ContentType: contentType }), { expiresIn });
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
