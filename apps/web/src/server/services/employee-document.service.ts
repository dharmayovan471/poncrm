import { and, desc, eq, isNull } from 'drizzle-orm';
import type { VerifyEmployeeDocumentInput } from '@pon/shared';
import { db, documentTypes, employeeDocuments, employees, tenants, users } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { assertEmployeeInScope } from './hr-scope.service';
import { buildKey, deleteFile, isS3Configured, streamFile, uploadFile } from './s3-storage.service';

/**
 * Employee Documents — its own table rather than an extension of the CRM
 * `attachments` table (see employees.schema.ts's doc comment for why); reuses
 * the exact same S3 flow (`s3-storage.service.ts`) as `attachment.service.ts`.
 * `status` (Valid / Expiring Soon / Expired) is computed here from
 * `expiryDate`, never stored — see §46.
 */
const EXPIRING_SOON_DAYS = 30;

export type EmployeeDocumentStatus = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED';

export function documentStatus(expiryDate: string | null): EmployeeDocumentStatus | null {
  if (!expiryDate) return null;
  const days = (new Date(expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
  if (days < 0) return 'EXPIRED';
  if (days <= EXPIRING_SOON_DAYS) return 'EXPIRING_SOON';
  return 'VALID';
}

export async function listEmployeeDocuments(tenantId: string, employeeId: string) {
  await assertEmployeeInScope(employeeId);
  const rows = await db
    .select({ document: employeeDocuments, documentTypeName: documentTypes.name, verifiedByName: users.firstName })
    .from(employeeDocuments)
    .leftJoin(documentTypes, eq(documentTypes.id, employeeDocuments.documentTypeId))
    .leftJoin(users, eq(users.id, employeeDocuments.verifiedBy))
    .where(
      and(eq(employeeDocuments.tenantId, tenantId), eq(employeeDocuments.employeeId, employeeId), isNull(employeeDocuments.deletedAt)),
    )
    .orderBy(desc(employeeDocuments.createdAt));

  return rows.map(({ document, documentTypeName, verifiedByName }) => ({
    ...document,
    documentTypeName,
    verifiedByName,
    status: documentStatus(document.expiryDate),
  }));
}

export async function uploadEmployeeDocument(
  tenantId: string,
  employeeId: string,
  meta: { documentTypeId?: string; issueDate?: string; expiryDate?: string },
  file: { name: string; type: string; buffer: Buffer },
  uploadedBy: string,
) {
  if (!isS3Configured()) {
    throw new ConflictError('File storage is not configured yet — ask an administrator to finish the S3 setup.');
  }
  await assertEmployeeInScope(employeeId);

  const [tenant, employee] = await Promise.all([
    db.query.tenants.findFirst({ where: eq(tenants.id, tenantId) }),
    db.query.employees.findFirst({ where: and(eq(employees.id, employeeId), eq(employees.tenantId, tenantId), isNull(employees.deletedAt)) }),
  ]);
  if (!tenant || !employee) throw new NotFoundError('Employee');

  const key = buildKey(tenant.tenantCode, employee.employeeCode, file.name);
  const { storageKey } = await uploadFile(key, file.type, file.buffer);

  const [row] = await db
    .insert(employeeDocuments)
    .values({
      tenantId,
      employeeId,
      documentTypeId: meta.documentTypeId,
      fileName: file.name,
      mimeType: file.type,
      fileSizeBytes: file.buffer.byteLength,
      storageKey,
      issueDate: meta.issueDate,
      expiryDate: meta.expiryDate,
      uploadedBy,
    })
    .returning();
  if (!row) throw new ConflictError('Failed to record the upload');
  return { ...row, status: documentStatus(row.expiryDate) };
}

async function getEmployeeDocumentOrThrow(tenantId: string, employeeId: string, id: string) {
  const row = await db.query.employeeDocuments.findFirst({
    where: and(
      eq(employeeDocuments.id, id),
      eq(employeeDocuments.tenantId, tenantId),
      eq(employeeDocuments.employeeId, employeeId),
      isNull(employeeDocuments.deletedAt),
    ),
  });
  if (!row) throw new NotFoundError('Document');
  return row;
}

export async function downloadEmployeeDocument(tenantId: string, employeeId: string, id: string) {
  await assertEmployeeInScope(employeeId);
  const document = await getEmployeeDocumentOrThrow(tenantId, employeeId, id);
  if (!document.storageKey) throw new ConflictError('This file was never fully uploaded');
  const stream = await streamFile(document.storageKey);
  return { document, stream };
}

/** §3's document verification workflow (Verified by / Verified date) — a dedicated action rather than a generic PATCH, since it also stamps who verified it and when. */
export async function verifyEmployeeDocument(
  tenantId: string,
  employeeId: string,
  id: string,
  input: VerifyEmployeeDocumentInput,
  verifiedBy: string,
) {
  await assertEmployeeInScope(employeeId);
  await getEmployeeDocumentOrThrow(tenantId, employeeId, id);

  const [updated] = await db
    .update(employeeDocuments)
    .set({ verificationStatus: input.verificationStatus, verifiedBy, verifiedAt: new Date() })
    .where(and(eq(employeeDocuments.id, id), eq(employeeDocuments.tenantId, tenantId)))
    .returning();
  if (!updated) throw new NotFoundError('Document');
  return { ...updated, status: documentStatus(updated.expiryDate) };
}

export async function deleteEmployeeDocument(tenantId: string, employeeId: string, id: string) {
  await assertEmployeeInScope(employeeId);
  const document = await getEmployeeDocumentOrThrow(tenantId, employeeId, id);
  if (document.storageKey && isS3Configured()) {
    await deleteFile(document.storageKey);
  }
  await db
    .update(employeeDocuments)
    .set({ deletedAt: new Date() })
    .where(and(eq(employeeDocuments.id, id), eq(employeeDocuments.tenantId, tenantId)));
  return document;
}
