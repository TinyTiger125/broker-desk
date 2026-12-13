import { createHash, randomUUID } from "node:crypto";

type OperationalEvent = {
  event: string;
  requestId?: string;
  tenantId?: string;
  userId?: string;
  jobId?: string;
  outcome?: "accepted" | "deduplicated" | "failed" | "ready";
  detail?: Record<string, string | number | boolean | undefined>;
};

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const allowedEvents = new Set([
  "data_health_check","entry_preview_boundary_failed","entry_preview_completed","entry_preview_file_completed",
  "entry_preview_file_failed","entry_preview_invoked","entry_preview_rejected","entry_preview_started",
  "entry_preview_upload_validation","entry_upload_staging_cleanup","excel_import","identity_import_queue",
  "import_job_process","import_job_queued_for_worker","import_job_status","import_worker_cron","import_worker_processed_job",
  "property_reader_failed","property_reader_output_accepted","property_reader_output_rejected","property_reader_pdf_rejected",
  "property_reader_pdf_validated","property_reader_provider_completed","property_reader_provider_failed",
  "property_reader_provider_started","property_reader_started","identity_import_process","excel_import_process",
]);
const counts = new Set(["durationMs","fileCount","totalBytes","pageCount","candidateCount","processed","failed","succeeded","cleaned"]);
const flags = new Set(["databaseTargetMatches","roleTargetMatches","valid","accepted"]);
export function getRequestId(request: Request) {
  const incoming = request.headers.get("x-request-id")?.trim();
  return incoming && uuid.test(incoming) ? incoming : randomUUID();
}
function reference(namespace:string, value?:string) {
  return value ? createHash("sha256").update(namespace+"|"+value).digest("hex").slice(0,24) : undefined;
}
export function logOperationalEvent(event: OperationalEvent) {
  const detail = Object.fromEntries(Object.entries(event.detail ?? {}).filter(([k,v]) =>
    (counts.has(k) && typeof v==="number" && Number.isSafeInteger(v) && v>=0)
    || (flags.has(k) && typeof v==="boolean")));
  console.info(JSON.stringify({
    type:"broker_desk_operational_event", occurredAt:new Date().toISOString(),
    event: allowedEvents.has(event.event) ? event.event : "unclassified",
    requestId: event.requestId && uuid.test(event.requestId) ? event.requestId : undefined,
    tenantRef:reference("tenant",event.tenantId), userRef:reference("user",event.userId), jobRef:reference("job",event.jobId),
    outcome: event.outcome && ["accepted","deduplicated","failed","ready"].includes(event.outcome) ? event.outcome : undefined,
    detail,
  }));
}
