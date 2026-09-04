import { Readable } from 'node:stream';
import { NextResponse } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { downloadAttachment } from '@/server/services/attachment.service';

/**
 * Always proxied through here — the file's bytes are fetched from Drive
 * server-side and streamed back only after the normal permission + tenant
 * check, so a Drive share link is never what stands between a client's
 * technical drawing and an unauthorized user.
 */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.ATTACHMENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { attachment, stream } = await downloadAttachment(tenantId, id);
  const webStream = Readable.toWeb(stream as Readable) as ReadableStream;

  return new NextResponse(webStream, {
    headers: {
      'Content-Type': attachment.mimeType ?? 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(attachment.fileName)}"`,
      ...(attachment.fileSizeBytes ? { 'Content-Length': String(attachment.fileSizeBytes) } : {}),
    },
  });
}, { actorTypes: ['TENANT_USER'] });
