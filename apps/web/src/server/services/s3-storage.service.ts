import { randomUUID } from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { HttpError } from '@/lib/http';

/**
 * All S3 access goes through this file. Objects are keyed
 * `tenantCode/entityLabel/<uuid>-fileName`, no ACLs, never publicly readable —
 * downloads are always proxied through our own API so the normal
 * `requirePermission` + tenant-ownership check applies to every byte that
 * leaves the server.
 */

/**
 * S3_* names first: Vercel (and AWS Lambda generally) reserves AWS_REGION,
 * AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY for the platform's own role, so
 * they cannot be set there - and if read, would hand us the platform's
 * credentials instead of ours. The AWS_* fallback keeps local dev and IIS
 * working with existing .env files.
 */
function s3Settings() {
  return {
    region: process.env.S3_REGION || process.env.AWS_REGION,
    accessKeyId: process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY,
  };
}

export function isS3Configured(): boolean {
  const { region, accessKeyId, secretAccessKey } = s3Settings();
  return !!(accessKeyId && secretAccessKey && region && process.env.S3_BUCKET_NAME);
}

class S3NotConfiguredError extends HttpError {
  constructor() {
    super(503, 'File storage is not configured yet — ask an administrator to set up S3.', 'STORAGE_NOT_CONFIGURED');
  }
}

let s3Client: S3Client | null = null;

function getClient(): S3Client {
  if (s3Client) return s3Client;
  if (!isS3Configured()) throw new S3NotConfiguredError();
  const { region, accessKeyId, secretAccessKey } = s3Settings();
  s3Client = new S3Client({
    region: region!,
    credentials: { accessKeyId: accessKeyId!, secretAccessKey: secretAccessKey! },
  });
  return s3Client;
}

function bucketName(): string {
  const name = process.env.S3_BUCKET_NAME;
  if (!name) throw new S3NotConfiguredError();
  return name;
}

/** A file name safe to embed in an S3 key — strips path separators and anything non-portable. */
function sanitizeFileName(name: string): string {
  return name.replace(/[/\\]/g, '_').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-200);
}

export function buildKey(tenantCode: string, entityLabel: string, fileName: string): string {
  return `${tenantCode}/${entityLabel}/${randomUUID()}-${sanitizeFileName(fileName)}`;
}

export async function uploadFile(key: string, mimeType: string, buffer: Buffer): Promise<{ storageKey: string }> {
  const client = getClient();
  await client.send(new PutObjectCommand({ Bucket: bucketName(), Key: key, Body: buffer, ContentType: mimeType }));
  return { storageKey: key };
}

/** Streams a file's bytes back — used only by the authenticated download route, never exposed as a direct link. */
export async function streamFile(key: string): Promise<NodeJS.ReadableStream> {
  const client = getClient();
  const res = await client.send(new GetObjectCommand({ Bucket: bucketName(), Key: key }));
  if (!res.Body) throw new Error('S3 did not return a file body');
  return res.Body as unknown as NodeJS.ReadableStream;
}

export async function deleteFile(key: string): Promise<void> {
  const client = getClient();
  await client.send(new DeleteObjectCommand({ Bucket: bucketName(), Key: key }));
}
