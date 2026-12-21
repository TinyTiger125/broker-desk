import { getAuthMode, isSupabaseAuthConfigured } from "@/lib/auth-mode";
import { DEFAULT_AI_BASE_URL, resolveAiRuntimeConfig } from "@/lib/ai/model-routing";

type ProductionReadinessCode =
  | "production_database_required"
  | "production_release_not_approved"
  | "production_auth_required"
  | "production_attachment_storage_required"
  | "production_attachment_adapter_required"
  | "production_document_reader_required"
  | "production_document_reader_endpoint_invalid"
  | "production_document_reader_endpoint_not_allowed"
  | "production_migrations_required"
  | "production_database_unavailable"
  | "production_database_query_failed"
  | "production_tenant_scope_required"
  | "production_database_role_unsafe"
  | "production_admin_database_required"
  | "production_rate_limit_required"
  | "production_import_worker_required";

export class ProductionReadinessError extends Error {
  readonly code: ProductionReadinessCode;

  constructor(code: ProductionReadinessCode) {
    super("Production service configuration is incomplete.");
    this.name = "ProductionReadinessError";
    this.code = code;
  }
}

const DATABASE_AVAILABILITY_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  "ETIMEDOUT",
  "53300",
  "57P01",
  "57P02",
  "57P03",
  "EMAXCONNSESSION",
  "pool_exhaustion",
]);

const KNOWN_SESSION_CAPACITY_ERROR = /(?:MaxClientsInSessionMode|too many connections|remaining connection slots|pool[_ -]?exhaustion)/iu;
const KNOWN_CONNECTION_FAILURE_ERROR = /(?:handshake|connection terminated|timeout exceeded when trying to connect)/iu;

export function isProductionDatabaseAvailabilityError(error: unknown): boolean {
  const candidate = error as { code?: unknown; message?: unknown } | null;
  const code = typeof candidate?.code === "string" ? candidate.code : "";
  const message = typeof candidate?.message === "string" ? candidate.message : "";
  // Schema SQLSTATEs must remain schema failures even when a driver or pooler
  // appends unrelated text such as "handshake" to the message.
  if (code === "42P01" || code === "3F000") return false;
  if (/^08[A-Z0-9]{3}$/u.test(code)) return true;
  if (DATABASE_AVAILABILITY_CODES.has(code)) return true;
  if (code === "XX000") return KNOWN_SESSION_CAPACITY_ERROR.test(message);
  return KNOWN_SESSION_CAPACITY_ERROR.test(`${code} ${message}`) || KNOWN_CONNECTION_FAILURE_ERROR.test(`${code} ${message}`);
}

export function isProductionMigrationSchemaError(error: unknown): boolean {
  const code = typeof (error as { code?: unknown } | null)?.code === "string" ? (error as { code: string }).code : "";
  return code === "42P01" || code === "3F000";
}

export function classifyProductionDatabaseError(
  error: unknown,
  options: { allowMigrationClassification?: boolean } = {},
): Extract<ProductionReadinessCode, "production_database_unavailable" | "production_migrations_required" | "production_database_query_failed"> {
  if (isProductionDatabaseAvailabilityError(error)) return "production_database_unavailable";
  if (options.allowMigrationClassification && isProductionMigrationSchemaError(error)) {
    return "production_migrations_required";
  }
  return "production_database_query_failed";
}

export function isProductionRuntime() {
  return process.env.NODE_ENV === "production";
}

/**
 * NODE_ENV describes the optimized Next.js runtime. Preview and staging
 * deployments also run with NODE_ENV=production, so the formal release gate
 * must use the explicit Broker Desk deployment classification instead.
 * Missing or unknown classifications fail closed as formal production.
 */
export function isFormalProductionDeployment() {
  if (!isProductionRuntime()) return false;
  const deploymentEnvironment = process.env.BROKER_DESK_DEPLOYMENT_ENV?.trim().toLowerCase();
  return deploymentEnvironment !== "preview" && deploymentEnvironment !== "staging";
}

export type ImportProcessingMode = "sync" | "worker_queue";
export type ImportRuntimeCapabilityStatus = "ready" | "missing" | "not_required";
export type ImportRuntimeDiagnostics = {
  processingMode: ImportProcessingMode;
  requiredCapability: "import_worker" | "none";
  requiredCapabilityStatus: ImportRuntimeCapabilityStatus;
  deploymentVersion: string;
};

/**
 * Safe, non-sensitive runtime facts for an already authenticated diagnostic
 * surface. The mode deliberately follows the same formal-production gate as
 * the import process route; environment values and credentials never leave
 * this module.
 */
export function getImportRuntimeDiagnostics(): ImportRuntimeDiagnostics {
  const queuedForWorker = isFormalProductionDeployment();
  let requiredCapabilityStatus: ImportRuntimeCapabilityStatus = "not_required";
  if (queuedForWorker) {
    try {
      assertProductionImportWorkerReady();
      requiredCapabilityStatus = "ready";
    } catch (error) {
      if (!(error instanceof ProductionReadinessError)) throw error;
      requiredCapabilityStatus = "missing";
    }
  }

  const candidateDeploymentVersion = process.env.VERCEL_GIT_COMMIT_SHA?.trim() ?? "";
  const deploymentVersion = /^[0-9a-f]{7,64}$/i.test(candidateDeploymentVersion)
    ? candidateDeploymentVersion
    : "unavailable";
  return {
    processingMode: queuedForWorker ? "worker_queue" : "sync",
    requiredCapability: queuedForWorker ? "import_worker" : "none",
    requiredCapabilityStatus,
    deploymentVersion,
  };
}

/**
 * Preview/Staging runs use NODE_ENV=production on Vercel, but older managed
 * deployments may not have carried the non-sensitive DATA_DRIVER switch. A
 * configured DATABASE_URL is still an explicit target for those environments;
 * infer Postgres there only, while formal production and local development
 * remain fail-closed/explicit respectively.
 */
export function isPostgresDataStoreConfigured() {
  const hasDatabaseUrl = Boolean(process.env.DATABASE_URL);
  const explicitPostgres = process.env.DATA_DRIVER?.trim().toLowerCase() === "postgres";
  if (!hasDatabaseUrl) return false;
  if (explicitPostgres) return true;
  return isProductionRuntime() && !isFormalProductionDeployment();
}

export function assertProductionDataStoreReady() {
  if (!isProductionRuntime()) return;

  if (!isPostgresDataStoreConfigured()) {
    throw new ProductionReadinessError("production_database_required");
  }

  // This explicit gate is only opened after the migration, RLS and restore
  // checks in the operations runbook have been carried out in the real cloud environment.
  if (
    isFormalProductionDeployment() &&
    process.env.BROKER_DESK_PRODUCTION_DATA_RUNTIME_APPROVED !== "true"
  ) {
    throw new ProductionReadinessError("production_release_not_approved");
  }

  assertProductionTenantScopeBindingReady();
}

export function assertProductionTenantScopeBindingReady() {
  if (!isProductionRuntime()) return;

  // The Postgres repository binds the immutable external-auth subject on the
  // same connection as every business query. Its runtime role is verified by
  // the repository before the first production request.
}

export function assertProductionAuthReady() {
  if (!isProductionRuntime()) return;

  const authMode = getAuthMode();
  if (authMode === "supabase") {
    if (!isSupabaseAuthConfigured()) {
      throw new ProductionReadinessError("production_auth_required");
    }
    return;
  }

  if (authMode !== "clerk" || !process.env.CLERK_SECRET_KEY) {
    throw new ProductionReadinessError("production_auth_required");
  }
}

export function assertProductionRateLimitReady() {
  if (!isProductionRuntime()) return;

  // The in-process limiter is intentionally only a fallback. A public service
  // must have an independently deployed, shared policy at its HTTPS edge.
  if (
    process.env.BROKER_DESK_EDGE_RATE_LIMIT_ENFORCED !== "true" ||
    !process.env.BROKER_DESK_EDGE_RATE_LIMIT_POLICY_ID?.trim()
  ) {
    throw new ProductionReadinessError("production_rate_limit_required");
  }
}

export function assertProductionAttachmentStorageReady() {
  if (!isProductionRuntime()) return;

  if (process.env.ATTACHMENT_STORAGE_MODE === "postgres_private") {
    return;
  }

  if (
    process.env.ATTACHMENT_STORAGE_MODE !== "object_private" ||
    !process.env.BROKER_DESK_ATTACHMENT_SIGNED_URL_ENDPOINT
  ) {
    throw new ProductionReadinessError("production_attachment_storage_required");
  }

  // The current repository only provides the local development adapter. Do not
  // let an environment variable make production uploads appear operational
  // before private object-storage upload, signed-download and deletion adapters
  // exist as one audited implementation.
  throw new ProductionReadinessError("production_attachment_adapter_required");
}

export function assertProductionDocumentReaderReady() {
  if (!isProductionRuntime()) return;

  if (process.env.DOCUMENT_READING_PROVIDER?.trim().toLowerCase() === "openai_responses") {
    const config = resolveAiRuntimeConfig();
    if (!config.enabled) {
      throw new ProductionReadinessError("production_document_reader_required");
    }
    if (config.baseUrl !== DEFAULT_AI_BASE_URL) {
      throw new ProductionReadinessError("production_document_reader_endpoint_not_allowed");
    }
    return;
  }

  if (
    process.env.DOCUMENT_READING_PROVIDER !== "remote" ||
    !process.env.DOCUMENT_READING_ENDPOINT ||
    !process.env.DOCUMENT_READING_API_TOKEN
  ) {
    throw new ProductionReadinessError("production_document_reader_required");
  }
  try {
    const endpoint = new URL(process.env.DOCUMENT_READING_ENDPOINT);
    if (endpoint.protocol !== "https:") throw new Error("HTTPS required");

    // The endpoint receives identity document bytes. Requiring an explicit
    // hostname allowlist avoids turning an environment typo into an SSRF path.
    const allowedHosts = (process.env.DOCUMENT_READING_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean);
    if (!allowedHosts.includes(endpoint.hostname.toLowerCase())) {
      throw new ProductionReadinessError("production_document_reader_endpoint_not_allowed");
    }
  } catch (error) {
    if (error instanceof ProductionReadinessError) throw error;
    throw new ProductionReadinessError("production_document_reader_endpoint_invalid");
  }
}

export function assertProductionImportWorkerReady() {
  if (!isProductionRuntime() || !isFormalProductionDeployment()) return;

  // Requests only persist source files and enqueue jobs. A production system
  // must have a separate authenticated worker/scheduler to claim those jobs;
  // otherwise accepted uploads would silently remain queued.
  if (
    process.env.BROKER_DESK_IMPORT_WORKER_ENABLED !== "true" ||
    !process.env.BROKER_DESK_IMPORT_WORKER_SCHEDULE?.trim() ||
    (process.env.BROKER_DESK_IMPORT_WORKER_TOKEN?.trim().length ?? 0) < 32
  ) {
    throw new ProductionReadinessError("production_import_worker_required");
  }
}
