import { createHash } from "node:crypto";
import { addAuditLog } from "@/lib/data";
import type { RequestContext } from "@/lib/visibility-resolver";

// Denied IDs can be arbitrary user input. Keep a reference, never the raw input.
export async function auditDisclosure(context: RequestContext, kind:"client"|"attachment"|"output", id:string,
  action:"read"|"preview"|"download"|"change", allowed:boolean) {
  const ref = createHash("sha256").update(JSON.stringify([context.tenantId,kind,id])).digest("hex");
  await addAuditLog({tenantId:context.tenantId, actorId:context.userId,
    action:"disclosure_"+action+(allowed ? "_allowed" : "_denied"),
    targetType:kind==="attachment" ? "source_file" : kind,
    targetId:allowed ? id : undefined, message:"access_decision", context:{ref,allowed}});
}
