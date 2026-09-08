import { Readable } from 'node:stream';
import { NextResponse } from 'next/server';
import { withAuth } from '@/server/middleware/with-auth';
import { RequestContext } from '@/server/context/request-context';
import { downloadEmployeeDocument } from '@/server/services/employee-document.service';
import { requireEmployeeViewOrSelfService } from '@/server/services/hr-scope.service';

/** Always proxied through here — same discipline as the CRM attachment download route: fetched server-side after the permission + scope check, never a raw storage URL. */
export const GET = withAuth<{ id: string; docId: string }>(async (_req, ctx) => {
  requireEmployeeViewOrSelfService();
  const tenantId = RequestContext.requireTenantId();
  const { id, docId } = await ctx.params;

  const { document, stream } = await downloadEmployeeDocument(tenantId, id, docId);
  const webStream = Readable.toWeb(stream as Readable) as ReadableStream;

  return new NextResponse(webStream, {
    headers: {
      'Content-Type': document.mimeType ?? 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(document.fileName)}"`,
      ...(document.fileSizeBytes ? { 'Content-Length': String(document.fileSizeBytes) } : {}),
    },
  });
}, { actorTypes: ['TENANT_USER'] });
