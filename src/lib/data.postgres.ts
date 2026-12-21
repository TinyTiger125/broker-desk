import type { CustomerKind, DirectoryMember, OperationsInput, DirectoryRecord } from "@/lib/platform-operations";
import { isEmptyModelDestination, isObjectImportCaseFieldManuallyCleared, isSafeModelAutoSave, recordObjectImportManualCaseClears, validateObjectImportReview, type ObjectImportReviewInput, type ObjectImportReviewResult } from "@/lib/object-import-review";
import { isCorporateCustomerRecord } from "@/lib/customer-identity-field-catalog";
import {
  buildObjectVersionFingerprint,
  getObjectImportPropertyBusinessField,
  getObjectImportPropertyRecordValue,
  resolveObjectImportFeatureReadiness,
  writeObjectImportPropertyBusinessField,
  type ObjectImportFeatureReadiness,
} from "@/lib/object-import-contract";
import { readCaseAssociationDraft } from "@/lib/case-associations";
import { PostgresObjectImportRepository, mapObjectImportTarget, mapObjectImportCandidate } from "@/lib/object-import-repository.postgres";
import type { ObjectImportRetryResult } from "@/lib/object-import-repository";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { buildDatabasePoolConnectionConfig, getDatabasePoolMax } from "@/lib/database-connection";
import { cache } from "react";
import { computeQuote } from "@/lib/quote";
import {
  type AmlCheckStatus,
  type BrokerageContractType,
  type BudgetType,
  type ClientStage,
  type FollowUpType,
  type LoanPreApprovalStatus,
  type Purpose,
  type QuoteStatus,
  type TaskStatus,
  type Temperature,
} from "@/lib/domain";
import { buildFollowUpPriorityList } from "@/lib/followup-priority";
import type { Locale } from "@/lib/locale";
import { getStageLabel } from "@/lib/options";
import { buildComplianceAlertList, type ComplianceAlertType } from "@/lib/compliance-alerts";
import { StageTransitionBlockedError, validateStageTransition } from "@/lib/workflow-engine";
import {
  getDefaultOutputTemplateSettings,
  type OutputTemplateSettings,
  type OutputTemplateSettingsInput,
} from "@/lib/output-doc";
import { DEFAULT_TENANT_ID } from "@/lib/tenant-constants";
import {
  buildHealthBindingDetail,
  buildHealthFailureCause,
  parseHealthBindingTarget,
  type HealthBindingDetail,
} from "@/lib/health-diagnostics";
import {
  assertProductionDataStoreReady,
  classifyProductionDatabaseError,
  isProductionRuntime,
  isPostgresDataStoreConfigured,
  ProductionReadinessError,
} from "@/lib/production-readiness";
import type {
  Attachment,
  AttachmentLink,
  AttachmentTargetType,
  ObjectAttachmentCategory,
  ObjectAttachmentTargetType,
  Client,
  AuditLogFilter,
  ClientListFilter,
  ClientListSort,
  DashboardQuoteItem,
  FollowUp,
  GeneratedOutput,
  ImportJob,
  ImportJobStatus,
  ImportSourceType,
  ImportTargetEntity,
  BrokerageCase,
  BrokerageCaseStatus,
  BrokerageCaseType,
  CorrectionEvent,
  CorrectionEventChangeType,
  CorrectionEventScopeCandidate,
  CorrectionEventTrigger,
  AiExperienceDraft,
  AiExperienceDraftStatus,
  ExtractionReviewItem,
  ExtractionReviewStatus,
  GuaranteeApplicationDraft,
  GuaranteeApplicationDraftStatus,
  Property,
  Quotation,
  Task,
  Tenant,
  TenantAccountSummary,
  TenantInvitationDeliveryContext,
  TenantMemberListItem,
  TenantMembership,
  TenantMembershipStatus,
  TenantStatus,
  User,
  AuditLog,
  RecentPropertyActivity,
  CaseWorkbenchFieldRule,
  CaseWorkbenchFieldRuleInput,
  GuaranteeTemplateLayoutVersion,
  TenantGuaranteeTemplateInstall,
  OutputTemplateVersion,
  GuaranteeBlankForm,
  GuaranteeBlankFormVersion,
  GuaranteeCompanyMask,
  GuaranteeCompanyMaskVersion,
  GuaranteeMaskMatch,
  GuaranteePreviewConfirmation,
  GuaranteePreviewConfirmationClaim,
  GuaranteePreviewOutputInput,
  MemberVisibilityDefault,
  SetRecordLifecycleWithAuditInput,
  VisibleRecordCounts,
  VisibleRecordSearchHit,
  WorkCenterClientSummary,
  WorkCenterSnapshot,
  SaveCaseWorkbenchWithObjectReviewInput,
  SaveCaseWorkbenchWithObjectReviewResult,
  RefreshObjectImportReviewInput,
  RefreshObjectImportReviewResult,
  PreparePropertyRowImportResult,
  ClosedBetaDemoResult,
  EntryRequestTargetType,
  EntryRequestClaimResult,
  EntryPreviewReviewGraphInput,
  EntryPreviewReviewGraphResult,
  CalendarModuleDisableSummary,
  CalendarModuleState,
  SetCalendarModuleStateInput,
  SetCalendarModuleStateResult,
} from "@/lib/data.memory";
import { normalizeInvitationDeliveryState } from "@/lib/invitation-delivery-state";
import type { VisibleBrokerageCase, VisibleProperty } from "@/lib/data.memory";
import type { TenantRole, TenantCapabilityPreset } from "@/lib/tenant-permissions";
import { capabilityHasTenantPermission, isTenantRole, roleHasTenantPermission } from "@/lib/tenant-permissions";
import type { LifecycleFilter, LifecycleStatus } from "@/lib/record-lifecycle";
import { getTenantDeploymentEnvironment } from "@/lib/tenant-bootstrap-policy";
import {
  normalizeOwnerResolutionStatus,
  normalizeVisibilityScope,
  type VisibilityObjectType,
  type VisibilityScope,
} from "@/lib/visibility-foundation";
import { assertNoForbiddenRecordInput } from "@/lib/record-input-guard";
import { parsePropertyReviewState, type PropertyReviewState } from "@/lib/property-review-state";
import { normalizePropertyBusinessFields } from "@/lib/property-business-field-catalog";
import {
  resolveRecordVisibility, clientSummary, sharedCaseSummary, validGrantChange, isRequestContext,
  type DisclosureGrant, type DisclosureTarget, type GrantChange,
  type RequestContext,
  type VisibilityRecord,
  type VisibilityRecordResult,
} from "@/lib/visibility-resolver";
import { matchesClientNameSearch } from "@/lib/client-name-search";
import { validateTenantServicePeriod } from "@/lib/tenant-service";
import { deriveTenantServiceState, isTenantServiceOperational } from "@/lib/tenant-service";
import {
  buildClosedBetaDemoFixture,
  CLOSED_BETA_DEMO_FIXTURE_VERSION,
  CLOSED_BETA_DEMO_LABEL,
  ClosedBetaDemoSeedError,
  type ClosedBetaDemoFixture,
} from "@/lib/closed-beta-demo-fixture";
import {
  ENTRY_UPLOAD_CHUNK_SIZE_BYTES,
  ENTRY_UPLOAD_STAGING_MAX_ACTIVE_BYTES,
  ENTRY_UPLOAD_STAGING_MAX_ACTIVE_FILES,
  ENTRY_UPLOAD_STAGING_MAX_FILE_BYTES,
  ENTRY_UPLOAD_STAGING_TTL_MS,
  type CreateEntryUploadStagingInput,
  type EntryUploadStagingReadInput,
  type EntryUploadStagingRecord,
  type EntryUploadStagingScope,
  type PutEntryUploadStagingChunkInput,
} from "@/lib/entry-upload-staging-contract";

export type TenantSessionLookup = {
  user: User;
  membership: TenantMembership;
  tenant: Tenant;
};

type BrokerDeskGlobal = typeof globalThis & {
  __brokerDeskPostgresPool?: Pool;
  __brokerDeskPostgresWarmup?: Promise<void> | null;
  __brokerDeskPostgresSchemaEnsured?: boolean;
  __brokerDeskPostgresSchemaEnsure?: Promise<void> | null;
};

type PostgresRequestScope = {
  externalAuthSubject: string;
};

const brokerDeskGlobal = globalThis as BrokerDeskGlobal;
let pool: Pool | null = brokerDeskGlobal.__brokerDeskPostgresPool ?? null;
let poolWarmupPromise: Promise<void> | null = brokerDeskGlobal.__brokerDeskPostgresWarmup ?? null;
let schemaEnsured = brokerDeskGlobal.__brokerDeskPostgresSchemaEnsured ?? false;
let schemaEnsurePromise: Promise<void> | null = brokerDeskGlobal.__brokerDeskPostgresSchemaEnsure ?? null;
const postgresRequestScope = new AsyncLocalStorage<PostgresRequestScope>();
let productionRuntimeRoleCheck: Promise<void> | null = null;

function wrapProductionDatabaseError(error: unknown, allowMigrationClassification = false): ProductionReadinessError {
  const code = classifyProductionDatabaseError(error, { allowMigrationClassification });
  const readinessError = new ProductionReadinessError(code);
  Object.defineProperty(readinessError, "cause", {
    value: buildHealthFailureCause(error, "ledger_query"),
    enumerable: false,
    configurable: false,
    writable: false,
  });
  return readinessError;
}

const REQUIRED_PRODUCTION_MIGRATIONS = [
  "20260727_000_baseline_schema.sql",
  "20260727_001_tenant_rls.sql",
  "20260729_002_force_tenant_rls.sql",
  "20260805_003_guarantee_template_layout_versions.sql",
  "20260805_004_tenant_guarantee_template_installs.sql",
  "20260808_001_record_lifecycle.sql",
  "20260809_001_external_auth_lifecycle_functions.sql",
  "20260809_002_force_tenant_template_installs_rls.sql",
  "20260809_003_private_attachment_blobs.sql",
  "20260809_004_import_job_execution_state.sql",
  "20260809_005_import_worker_claim.sql",
  "20260819_001_guarantee_slice1_objects.sql",
  "20260819_002_tenant_capabilities_invitation_contract.sql",
  "20260819_003_tenant_owner_create_path.sql",
  "20260819_004_invited_user_bootstrap.sql",
  "20260819_005_pending_invitations_read_function.sql",
  "20260819_006_fix_invitation_acceptance_scope.sql",
  "20260819_007_tenant_member_lifecycle_functions.sql",
  "20260819_008_current_user_membership_state_function.sql",
  "20260819_009_tenant_owner_lifecycle_lock.sql",
  "20260820_010_tenant_creation_idempotency.sql",
  "20260820_011_bind_invited_clerk_identity.sql",
  "20260820_012_current_tenant_member_read.sql",
  "20260821_013_fix_removed_invitation_return.sql",
  "20260824_001_visibility_foundation.sql",
  "20260824_002_visibility_record_rls.sql",
  "20260824_003_creator_immutability.sql",
  "20260825_001_legacy_output_provenance_marker.sql",
  "20260828_001_tenant_service_period.sql",
  "20260830_001_object_attachment_links.sql",
  "20260830_002_object_attachment_runtime_grant.sql",
  "20260902_001_current_external_auth_user_bootstrap.sql",
  "20260902_002_runtime_migration_ledger_read.sql",
  "20260902_003_runtime_acl_baseline.sql",
  "20260904_001_runtime_external_auth_subject_execute.sql",
  "20260908_001_preimport_upload_lifecycle.sql",
  "20260921_001_supabase_auth_lifecycle.sql",
  "20260924_001_admin_preimport_helper_execute.sql",
  "20260924_002_admin_worker_identity_read.sql",
  "20260924_003_runtime_object_import_case_lookup.sql",
  "20260924_004_official_template_publish.sql",
  "20261002_001_invitation_delivery_claim.sql",
  "20261008_001_closed_beta_atomic_provisioning.sql",
  "20261012_002_unified_profiles.sql",
  "20261102_001_entry_request_claims.sql",
  "20261102_002_entry_request_payload_digest.sql",
  "20261102_003_entry_request_intent_key.sql",
  "20261102_004_entry_request_claim_fencing.sql",
  "20261102_005_entry_request_claims_runtime_acl.sql",
  "20261102_006_entry_request_claims_authenticated_acl.sql",
  "20261114_001_client_personal_name_fields.sql",
  "20261116_001_entry_upload_staging.sql",
  "20261116_002_entry_upload_staging_acl_fix.sql",
  "20261116_003_entry_preview_review_candidates.sql",
  "20261117_001_entry_preview_review_cleanup_guards.sql",
  "20261117_002_entry_upload_staging_cleanup_acl.sql",
  "20261204_001_property_business_fields.sql",
  "20261211_001_property_review_state.sql",
] as const;

const OPEN_STAGES: ClientStage[] = ["lead", "contacted", "quoted", "viewing", "negotiating"];
const STAGE_JA_LABEL: Record<ClientStage, string> = {
  lead: "新規受付",
  contacted: "初回接触済み",
  quoted: "提案送付済み",
  viewing: "内見済み",
  negotiating: "申込・条件調整",
  won: "成約",
  lost: "見送り",
};

function getRawPool(): Pool {
  pool = pool ?? brokerDeskGlobal.__brokerDeskPostgresPool ?? null;
  if (!pool) {
    // Local development uses the migration-owner connection so existing
    // fixtures and internal setup screens remain usable. Public runtimes must
    // use the restricted role from DATABASE_URL; RLS then enforces tenancy.
    const rawConnectionString = isProductionRuntime()
      ? process.env.DATABASE_URL
      : process.env.DATABASE_DEVELOPMENT_URL ?? process.env.DATABASE_URL;
    const connectionConfig = buildDatabasePoolConnectionConfig(rawConnectionString);
    pool = new Pool({
      ...connectionConfig,
      // Neon connection setup is materially slower than a normal indexed read.
      // Keep a small number of authenticated sessions alive so each route does
      // not fan out into a new cold connection for every independent query.
      max: getDatabasePoolMax(2),
      // Keep one development connection available while the local app is being
      // tested. Production can scale idle connections back to zero.
      min: process.env.NODE_ENV === "development" ? 1 : 0,
      idleTimeoutMillis: process.env.NODE_ENV === "development" ? 15 * 60 * 1000 : 60 * 1000,
      connectionTimeoutMillis: 10 * 1000,
    });
    brokerDeskGlobal.__brokerDeskPostgresPool = pool;
    // node-postgres emits this when the database closes an idle client. The
    // pool removes it itself; this listener prevents an automatic reconnect
    // from becoming an uncaught application error.
    pool.on("error", () => {});
  }
  return pool;
}

function getRequestScope(): PostgresRequestScope | undefined {
  return postgresRequestScope.getStore();
}

export async function withPostgresAuthContext<T>(
  externalAuthSubject: string,
  operation: () => Promise<T>,
): Promise<T> {
  const normalizedSubject = externalAuthSubject.trim();
  if (!normalizedSubject) {
    throw new ProductionReadinessError("production_tenant_scope_required");
  }

  // Nested repository calls from one server render must preserve the original
  // Clerk subject rather than creating competing request scopes.
  const currentScope = getRequestScope();
  if (currentScope?.externalAuthSubject === normalizedSubject) {
    return operation();
  }

  return postgresRequestScope.run({ externalAuthSubject: normalizedSubject }, operation);
}

function requireRequestScope(): PostgresRequestScope | undefined {
  const scope = getRequestScope();
  if (isProductionRuntime() && !scope?.externalAuthSubject) {
    throw new ProductionReadinessError("production_tenant_scope_required");
  }
  return scope;
}

async function applyRequestScope(client: PoolClient): Promise<boolean> {
  const scope = requireRequestScope();
  if (!scope) return false;
  // The caller must already have opened a transaction. A transaction-local
  // setting keeps the Clerk subject on the same Neon transaction as the
  // business query, even when the upstream pool uses transaction pooling.
  await client.query("SELECT set_config('app.external_auth_subject', $1, true)", [scope.externalAuthSubject]);
  return true;
}

async function queryWithinRequestScope(rawPool: Pool, args: unknown[]) {
  const client = await rawPool.connect();
  let transactionStarted = false;
  let releaseWithError = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await applyRequestScope(client);
    const result = await (client.query as (...queryArgs: unknown[]) => Promise<unknown>)(...args);
    await client.query("COMMIT");
    transactionStarted = false;
    return result;
  } catch (error) {
    releaseWithError = true;
    if (transactionStarted) {
      await client.query("ROLLBACK").catch(() => undefined);
    }
    throw error;
  } finally {
    if (transactionStarted) {
      releaseWithError = true;
    }
    client.release(releaseWithError);
  }
}

function getPool(): Pool {
  const rawPool = getRawPool();
  // The local trusted-header acceptance harness opts into the same
  // transaction-local subject binding used in production. This branch is
  // explicitly non-production and inert unless the harness sets the flag;
  // it prevents a database-wide synthetic subject from masking cross-actor
  // authorization results during local UI verification.
  const bindLocalTestRequestScope = !isProductionRuntime() && process.env.BROKER_DESK_TEST_REQUEST_SCOPE === "1";
  if (!isProductionRuntime() && !bindLocalTestRequestScope) return rawPool;

  // Pool.query does not keep a caller-selected connection. Use a proxy so the
  // session variable and business query always run on the same client, then
  // clear the variable before that client returns to Neon’s pool.
  return new Proxy(rawPool, {
    get(target, property, receiver) {
      if (property === "query") {
        return (...args: unknown[]) => queryWithinRequestScope(target, args);
      }
      return Reflect.get(target, property, receiver);
    },
  }) as Pool;
}

export function warmPostgresPool(): Promise<void> {
  if (!isPostgresDataStoreConfigured()) {
    return Promise.resolve();
  }
  if (!poolWarmupPromise) {
    // One warm connection is enough for the first request. Opening four
    // remote Neon connections in parallel makes cold navigation slower without
    // improving the first page render.
    poolWarmupPromise = getRawPool().query("SELECT 1")
      .then(() => undefined)
      .catch((error) => {
        poolWarmupPromise = null;
        brokerDeskGlobal.__brokerDeskPostgresWarmup = null;
        throw wrapProductionDatabaseError(error);
      });
    brokerDeskGlobal.__brokerDeskPostgresWarmup = poolWarmupPromise;
  }
  return poolWarmupPromise;
}

function toDate(value: unknown): Date | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return undefined;
  return date;
}

/** Preserve a SQL DATE as a calendar date instead of interpreting it as UTC midnight. */
function toDateOnly(value: unknown): Date | undefined {
  if (value == null) return undefined;
  if (typeof value === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return undefined;
  const usesUtcMidnight = date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0 && date.getHours() !== 0;
  return usesUtcMidnight
    ? new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
    : new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function toSqlDateOnly(value?: Date): string | null {
  if (!value) return null;
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function resolveTenantId(tenantId?: string): string {
  const resolvedTenantId = tenantId?.trim();
  if (resolvedTenantId) return resolvedTenantId;

  if (isProductionRuntime()) {
    throw new ProductionReadinessError("production_tenant_scope_required");
  }

  return DEFAULT_TENANT_ID;
}

/**
 * Mutations must not trust a caller-provided local user id when PostgreSQL has
 * already bound the request to a Clerk subject.  Non-production memory-style
 * harnesses may have no request GUC; production remains fail-closed.
 */
async function databaseActorMatches(
  client: Pool | PoolClient,
  actorUserId: string,
): Promise<boolean> {
  const result = await client.query(
    "SELECT brokerdesk_private.current_user_id() AS user_id",
  );
  const databaseActorId = String(result.rows[0]?.user_id ?? "").trim();
  if (!databaseActorId) return !isProductionRuntime();
  return databaseActorId === actorUserId;
}

async function resolveMemberVisibilityScope(
  tenantId: string,
  memberUserId: string,
  objectType: VisibilityObjectType,
  client: Pool | PoolClient = getPool(),
): Promise<VisibilityScope> {
  const result = await client.query(
    `SELECT d.visibility_scope
       FROM tenant_memberships m
       LEFT JOIN tenant_member_visibility_defaults d
         ON d.tenant_id = m.tenant_id
        AND d.membership_id = m.id
        AND d.member_user_id = m.user_id
        AND d.object_type = $3
      WHERE m.tenant_id = $1
        AND m.user_id = $2
        AND m.status = 'active'
      LIMIT 1`,
    [tenantId, memberUserId, objectType],
  );
  return normalizeVisibilityScope(result.rows[0]?.visibility_scope);
}

function mapMemberVisibilityDefault(row: Record<string, unknown>): MemberVisibilityDefault {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    membershipId: String(row.membership_id),
    memberUserId: String(row.member_user_id),
    objectType: String(row.object_type) as VisibilityObjectType,
    visibilityScope: normalizeVisibilityScope(row.visibility_scope),
    createdAt: toDate(row.created_at) ?? new Date(),
    updatedAt: toDate(row.updated_at) ?? new Date(),
  };
}

export async function listMemberVisibilityDefaults(input: {
  tenantId?: string;
  actorUserId: string;
  memberUserId?: string;
}): Promise<MemberVisibilityDefault[]> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  const actorUserId = input.actorUserId.trim();
  if (!actorUserId || (input.memberUserId?.trim() && input.memberUserId.trim() !== actorUserId)) return [];
  const poolClient = getPool();
  if (!(await databaseActorMatches(poolClient, actorUserId))) return [];
  const result = await getPool().query(
    `SELECT * FROM tenant_member_visibility_defaults
      WHERE tenant_id = $1
        AND member_user_id = $2
        AND membership_id IN (
          SELECT id FROM tenant_memberships
           WHERE tenant_id = $1 AND user_id = $2 AND status = 'active'
        )
      ORDER BY object_type`,
    [tenantId, actorUserId],
  );
  return result.rows.map(mapMemberVisibilityDefault);
}

export async function setMemberVisibilityDefault(input: {
  tenantId?: string;
  membershipId?: string;
  memberUserId: string;
  actorUserId: string;
  objectType: VisibilityObjectType;
  visibilityScope: VisibilityScope;
}): Promise<MemberVisibilityDefault | null> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  const scope = normalizeVisibilityScope(input.visibilityScope);
  return withTransaction(async (client) => {
    if (!(await databaseActorMatches(client, input.actorUserId))) return null;
    const membership = await client.query(
      `SELECT id FROM tenant_memberships
        WHERE tenant_id = $1 AND user_id = $2 AND status = 'active'
          AND ($3::text IS NULL OR id = $3)
        LIMIT 1`,
      [tenantId, input.memberUserId, input.membershipId?.trim() || null],
    );
    const membershipId = String(membership.rows[0]?.id ?? "");
    if (!membershipId || input.actorUserId !== input.memberUserId) return null;
    const result = await client.query(
      `INSERT INTO tenant_member_visibility_defaults
         (id, tenant_id, membership_id, member_user_id, object_type, visibility_scope, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())
       ON CONFLICT (tenant_id, membership_id, member_user_id, object_type)
       DO UPDATE SET visibility_scope = EXCLUDED.visibility_scope, updated_at = NOW()
       RETURNING *`,
      [genId("visibility_default"), tenantId, membershipId, input.memberUserId, input.objectType, scope],
    );
    await client.query(
      `INSERT INTO audit_logs
        (id, tenant_id, user_id, actor_id, action, target_type, target_id, message, context_json, created_at)
       VALUES ($1,$2,$3,$3,'visibility_default_changed','tenant_membership',$4,$5,$6::jsonb,NOW())`,
      [
        genId("audit"),
        tenantId,
        input.actorUserId,
        membershipId,
        `资料默认可见范围已更新: ${input.objectType}`,
        JSON.stringify({ objectType: input.objectType, visibilityScope: scope }),
      ],
    );
    return result.rows[0] ? mapMemberVisibilityDefault(result.rows[0]) : null;
  });
}

export async function setRecordVisibilityScope(input: {
  tenantId?: string;
  objectType: VisibilityObjectType;
  recordId: string;
  actorUserId: string;
  visibilityScope: VisibilityScope;
}): Promise<Client | Property | BrokerageCase | null> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  const scope = normalizeVisibilityScope(input.visibilityScope);
  return withTransaction(async (client) => {
    if (!(await databaseActorMatches(client, input.actorUserId))) return null;
    const activeMembership = await client.query(
      "SELECT 1 FROM tenant_memberships WHERE tenant_id = $1 AND user_id = $2 AND status = 'active' LIMIT 1",
      [tenantId, input.actorUserId],
    );
    if (!activeMembership.rows[0]) return null;

    let result: { rows: Array<Record<string, unknown>> };
    if (input.objectType === "person") {
      result = await client.query(
        `UPDATE clients
            SET visibility_scope = $4, updated_at = NOW()
          WHERE id = $1 AND tenant_id = $2
            AND current_owner_user_id = $3
            AND owner_resolution_status = 'resolved'
          RETURNING *`,
        [input.recordId, tenantId, input.actorUserId, scope],
      );
    } else if (input.objectType === "case") {
      result = await client.query(
        `UPDATE brokerage_cases
            SET visibility_scope = $4, updated_at = NOW()
          WHERE id = $1 AND tenant_id = $2
            AND current_owner_user_id = $3
            AND owner_resolution_status = 'resolved'
          RETURNING *`,
        [input.recordId, tenantId, input.actorUserId, scope],
      );
    } else {
      result = await client.query(
        `UPDATE properties
            SET visibility_scope = $4, updated_at = NOW()
          WHERE id = $1 AND tenant_id = $2
            AND current_owner_user_id = $3
            AND owner_resolution_status = 'resolved'
          RETURNING *`,
        [input.recordId, tenantId, input.actorUserId, scope],
      );
    }
    if (!result.rows[0]) return null;
    await client.query(
      `INSERT INTO audit_logs
        (id, tenant_id, user_id, actor_id, action, target_type, target_id, message, context_json, created_at)
       VALUES ($1,$2,$3,$3,'visibility_scope_changed',$4,$5,$6,$7::jsonb,NOW())`,
      [
        genId("audit"),
        tenantId,
        input.actorUserId,
        input.objectType,
        input.recordId,
        "资料可见范围已更新",
        JSON.stringify({ visibilityScope: scope }),
      ],
    );
    if (input.objectType === "person") return mapClient(result.rows[0]);
    if (input.objectType === "case") return mapBrokerageCase(result.rows[0]);
    return mapProperty(result.rows[0]);
  });
}

/**
 * Invitation RPCs compare their actor argument with current_user_id(), which
 * is derived from the request's Clerk subject inside PostgreSQL. In the
 * production runtime, use that same database-bound identity instead of
 * trusting a caller-provided local user id.
 */
async function getAuthenticatedInvitationActorId(fallbackActorId?: string): Promise<string> {
  if (!isProductionRuntime()) {
    const fallback = fallbackActorId?.trim();
    if (!fallback) throw new Error("invitation actor is required");
    return fallback;
  }

  const result = await getPool().query(
    "SELECT brokerdesk_private.current_user_id() AS user_id",
  );
  const actorId = String(result.rows[0]?.user_id ?? "").trim();
  if (!actorId) throw new Error("authenticated invitation actor is required");
  return actorId;
}

export function isTenantAccessibleStatus(status: TenantStatus): boolean {
  return status === "trial" || status === "active";
}

function normalizePurchasedSeatCount(value: unknown): number {
  const count = Number(value);
  if (!Number.isFinite(count)) return 1;
  return Math.max(1, Math.floor(count));
}

function mapUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    passwordHash: String(row.password_hash),
    externalAuthSubject: row.external_auth_subject ? String(row.external_auth_subject) : undefined,
    createdAt: toDate(row.created_at) ?? new Date(),
  };
}

function toCalendarDate(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  const normalized = String(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized) ? normalized : undefined;
}

function mapTenant(row: Record<string, unknown>): Tenant {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    accountType: String(row.account_type ?? "company") as Tenant["accountType"],
    status: String(row.status ?? "active") as TenantStatus,
    purchasedSeatCount: Number(row.purchased_seat_count ?? 1),
    serviceStartAt: toCalendarDate(row.service_start_at),
    serviceEndAt: toCalendarDate(row.service_end_at),
    createdAt: toDate(row.created_at) ?? new Date(),
    updatedAt: toDate(row.updated_at) ?? new Date(),
  };
}

function mapCalendarModuleState(row: Record<string, unknown>): CalendarModuleState {
  return {
    tenantId: String(row.tenant_id),
    module: "calendar",
    enabled: Boolean(row.enabled),
    version: Number(row.version ?? 1),
    updatedAt: (toDate(row.updated_at) ?? new Date()).toISOString(),
    updatedBy: row.updated_by_id == null ? null : String(row.updated_by_id),
  };
}

function mapCalendarModuleDisableSummary(row: Record<string, unknown>): CalendarModuleDisableSummary {
  return {
    tenantId: String(row.tenant_id),
    module: "calendar",
    activeAppointmentCount: Number(row.active_appointment_count ?? 0),
    pendingResultCount: Number(row.pending_result_count ?? 0),
    scheduledReminderCount: Number(row.scheduled_reminder_count ?? 0),
  };
}

function mapTenantMembership(row: Record<string, unknown>): TenantMembership {
  const status = String(row.status ?? "active") as TenantMembershipStatus;
  const invitationExpiresAt = toDate(row.invitation_expires_at);
  const rawInvitationStatus = String(row.invitation_status ?? (row.status === "active" ? "accepted" : "not_sent")) as TenantMembership["invitationStatus"];
  const invitationStatus = status === "invited"
    && rawInvitationStatus !== "revoked"
    && rawInvitationStatus !== "expired"
    && invitationExpiresAt
    && invitationExpiresAt.getTime() <= Date.now()
    ? "expired"
    : rawInvitationStatus;
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    userId: String(row.user_id),
    role: String(row.role) as TenantMembership["role"],
    capability: row.capability ? String(row.capability) as TenantCapabilityPreset : undefined,
    status,
    invitationProvider: String(row.invitation_provider ?? (row.status === "active" ? "manual" : "none")) as TenantMembership["invitationProvider"],
    invitationStatus,
    invitationDeliveryState: normalizeInvitationDeliveryState(row.invitation_delivery_state, {
      invitationStatus: rawInvitationStatus,
      providerInvitationId: row.provider_invitation_id ? String(row.provider_invitation_id) : undefined,
      invitationError: row.invitation_error ? String(row.invitation_error) : undefined,
    }),
    providerInvitationId: row.provider_invitation_id ? String(row.provider_invitation_id) : undefined,
    invitationUrl: row.invitation_url ? String(row.invitation_url) : undefined,
    invitationSentAt: toDate(row.invitation_sent_at),
    invitationAcceptedAt: toDate(row.invitation_accepted_at),
    invitationError: row.invitation_error ? String(row.invitation_error) : undefined,
    invitedEmail: row.invited_email ? String(row.invited_email) : undefined,
    invitedByUserId: row.invited_by_user_id ? String(row.invited_by_user_id) : undefined,
    invitationExpiresAt,
    invitationToken: row.invitation_token ? String(row.invitation_token) : undefined,
    createdAt: toDate(row.created_at) ?? new Date(),
    updatedAt: toDate(row.updated_at) ?? new Date(),
  };
}

function mapClient(row: Record<string, unknown>): Client {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    name: String(row.name),
    nameLatin: row.name_latin ? String(row.name_latin) : undefined,
    nameKanji: row.name_kanji ? String(row.name_kanji) : undefined,
    nameKatakana: row.name_katakana ? String(row.name_katakana) : undefined,
    phone: String(row.phone),
    lineId: row.line_id ? String(row.line_id) : undefined,
    email: row.email ? String(row.email) : undefined,
    furigana: row.furigana ? String(row.furigana) : undefined,
    birthDate: toDateOnly(row.birth_date),
    gender: row.gender ? String(row.gender) : undefined,
    currentPostalCode: row.current_postal_code ? String(row.current_postal_code) : undefined,
    currentAddress: row.current_address ? String(row.current_address) : undefined,
    employerName: row.employer_name ? String(row.employer_name) : undefined,
    employerAddress: row.employer_address ? String(row.employer_address) : undefined,
    employerPhone: row.employer_phone ? String(row.employer_phone) : undefined,
    employerFax: row.employer_fax ? String(row.employer_fax) : undefined,
    annualIncome: row.annual_income != null ? Number(row.annual_income) : undefined,
    annualIncomeAsOf: toDateOnly(row.annual_income_as_of),
    annualIncomeSource: row.annual_income_source ? String(row.annual_income_source) : undefined,
    budgetMin: row.budget_min != null ? Number(row.budget_min) : undefined,
    budgetMax: row.budget_max != null ? Number(row.budget_max) : undefined,
    budgetType: (row.budget_type ? String(row.budget_type) : "total_price") as BudgetType,
    preferredArea: row.preferred_area ? String(row.preferred_area) : undefined,
    firstChoiceArea: row.first_choice_area ? String(row.first_choice_area) : undefined,
    secondChoiceArea: row.second_choice_area ? String(row.second_choice_area) : undefined,
    purpose: String(row.purpose) as Purpose,
    loanPreApprovalStatus: (row.loan_pre_approval_status ? String(row.loan_pre_approval_status) : "not_applied") as LoanPreApprovalStatus,
    desiredMoveInPeriod: row.desired_move_in_period ? String(row.desired_move_in_period) : undefined,
    stage: String(row.stage) as ClientStage,
    temperature: String(row.temperature) as Temperature,
    brokerageContractType: (row.brokerage_contract_type ? String(row.brokerage_contract_type) : "none") as BrokerageContractType,
    brokerageContractSignedAt: toDate(row.brokerage_contract_signed_at),
    brokerageContractExpiresAt: toDate(row.brokerage_contract_expires_at),
    importantMattersExplainedAt: toDate(row.important_matters_explained_at),
    contractDocumentDeliveredAt: toDate(row.contract_document_delivered_at),
    personalInfoConsentAt: toDate(row.personal_info_consent_at),
    amlCheckStatus: (row.aml_check_status ? String(row.aml_check_status) : "not_required") as AmlCheckStatus,
    nextFollowUpAt: toDate(row.next_follow_up_at),
    lastContactedAt: toDate(row.last_contacted_at),
    notes: row.notes ? String(row.notes) : undefined,
    ownerUserId: String(row.owner_user_id),
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : undefined,
    currentOwnerUserId: row.current_owner_user_id ? String(row.current_owner_user_id) : undefined,
    visibilityScope: normalizeVisibilityScope(row.visibility_scope),
    ownerResolutionStatus: normalizeOwnerResolutionStatus(row.owner_resolution_status ?? (row.current_owner_user_id ? "resolved" : "pending_confirmation")),
    createdAt: toDate(row.created_at) ?? new Date(),
    updatedAt: toDate(row.updated_at) ?? new Date(),
    lifecycleStatus: (row.lifecycle_status ?? "active") as LifecycleStatus,
    archivedAt: toDate(row.archived_at),
    archivedById: row.archived_by_id ? String(row.archived_by_id) : undefined,
  };
}

function mapProperty(row: Record<string, unknown>): Property {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    name: String(row.name),
    area: row.area ? String(row.area) : undefined,
    address: row.address ? String(row.address) : undefined,
    furigana: row.furigana ? String(row.furigana) : undefined,
    roomNumber: row.room_number ? String(row.room_number) : undefined,
    postalCode: row.postal_code ? String(row.postal_code) : undefined,
    usage: row.usage ? String(row.usage) : undefined,
    listingPrice: Number(row.listing_price ?? 0),
    listingRent: row.listing_rent != null ? Number(row.listing_rent) : undefined,
    listingCommonFee: row.listing_common_fee != null ? Number(row.listing_common_fee) : undefined,
    sizeSqm: row.size_sqm != null ? Number(row.size_sqm) : undefined,
    managementFee: row.management_fee != null ? Number(row.management_fee) : undefined,
    repairFee: row.repair_fee != null ? Number(row.repair_fee) : undefined,
    notes: row.notes ? String(row.notes) : undefined,
    businessFields: normalizePropertyBusinessFields(row.business_fields),
    reviewState: row.review_state == null ? undefined : parsePropertyReviewState(row.review_state),
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : undefined,
    currentOwnerUserId: row.current_owner_user_id ? String(row.current_owner_user_id) : undefined,
    visibilityScope: normalizeVisibilityScope(row.visibility_scope),
    ownerResolutionStatus: normalizeOwnerResolutionStatus(row.owner_resolution_status ?? (row.current_owner_user_id ? "resolved" : "pending_confirmation")),
    createdAt: toDate(row.created_at) ?? new Date(),
    lifecycleStatus: (row.lifecycle_status ?? "active") as LifecycleStatus,
    archivedAt: toDate(row.archived_at),
    archivedById: row.archived_by_id ? String(row.archived_by_id) : undefined,
  };
}

function mapQuotation(row: Record<string, unknown>): Quotation {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    clientId: String(row.client_id),
    propertyId: row.property_id ? String(row.property_id) : undefined,
    quoteTitle: String(row.quote_title),
    listingPrice: Number(row.listing_price ?? 0),
    brokerageFee: Number(row.brokerage_fee ?? 0),
    taxFee: Number(row.tax_fee ?? 0),
    managementFee: Number(row.management_fee ?? 0),
    repairFee: Number(row.repair_fee ?? 0),
    otherFee: Number(row.other_fee ?? 0),
    downPayment: Number(row.down_payment ?? 0),
    loanAmount: Number(row.loan_amount ?? 0),
    interestRate: Number(row.interest_rate ?? 0),
    loanYears: Number(row.loan_years ?? 0),
    monthlyPaymentEstimate: Number(row.monthly_payment_estimate ?? 0),
    totalInitialCost: Number(row.total_initial_cost ?? 0),
    monthlyTotalCost: Number(row.monthly_total_cost ?? 0),
    summaryText: String(row.summary_text ?? ""),
    status: String(row.status ?? "draft") as QuoteStatus,
    createdAt: toDate(row.created_at) ?? new Date(),
    updatedAt: toDate(row.updated_at) ?? new Date(),
  };
}

function mapFollowUp(row: Record<string, unknown>): FollowUp {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    clientId: String(row.client_id),
    type: String(row.type) as FollowUpType,
    content: String(row.content),
    nextAction: row.next_action ? String(row.next_action) : undefined,
    nextFollowUpAt: toDate(row.next_follow_up_at),
    createdById: String(row.created_by_id),
    createdAt: toDate(row.created_at) ?? new Date(),
  };
}

function mapTask(row: Record<string, unknown>): Task {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    clientId: row.client_id ? String(row.client_id) : undefined,
    title: String(row.title),
    dueAt: toDate(row.due_at),
    status: String(row.status) as Task["status"],
    createdById: String(row.created_by_id),
    createdAt: toDate(row.created_at) ?? new Date(),
  };
}

function mapAuditLog(row: Record<string, unknown>): AuditLog {
  const actorId = row.actor_id ? String(row.actor_id) : String(row.user_id);
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    actorId,
    userId: actorId,
    action: String(row.action),
    targetType: String(row.target_type) as AuditLog["targetType"],
    targetId: row.target_id ? String(row.target_id) : undefined,
    message: String(row.message),
    context:
      row.context_json && typeof row.context_json === "object"
        ? (row.context_json as Record<string, unknown>)
        : undefined,
    createdAt: toDate(row.created_at) ?? new Date(),
  };
}

function mapOutputTemplateSettings(row: Record<string, unknown>): OutputTemplateSettings {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    userId: String(row.user_id),
    companyName: String(row.company_name ?? ""),
    department: String(row.department ?? ""),
    representative: String(row.representative ?? ""),
    licenseNumber: String(row.license_number ?? ""),
    postalAddress: String(row.postal_address ?? ""),
    phone: String(row.phone ?? ""),
    email: String(row.email ?? ""),
    proposalTitle: String(row.proposal_title ?? "購入提案書"),
    estimateSheetTitle: String(row.estimate_sheet_title ?? "費用見積明細書"),
    fundingPlanTitle: String(row.funding_plan_title ?? "資金計画書（ローン試算）"),
    assumptionMemoTitle: String(row.assumption_memo_title ?? "試算前提条件説明書"),
    documentClassification: String(row.document_classification ?? "社外提出用（案）"),
    disclaimerLine1: String(
      row.disclaimer_line1 ?? "本書は媒介業務における説明補助資料であり、契約条項を確定するものではありません。"
    ),
    disclaimerLine2: String(
      row.disclaimer_line2 ?? "最終条件は重要事項説明書・売買契約書・金融機関提示条件をご確認ください。"
    ),
    disclaimerLine3: String(
      row.disclaimer_line3 ?? "本書の再配布時は最新版番号（文書番号・版数）をご確認ください。"
    ),
    showApprovalSection: Boolean(row.show_approval_section ?? true),
    showLegalStatusDigest: Boolean(row.show_legal_status_digest ?? true),
    showOutstandingBalanceTable: Boolean(row.show_outstanding_balance_table ?? true),
    updatedAt: toDate(row.updated_at) ?? new Date(),
  };
}

function toTemplateSettingsInput(settings: OutputTemplateSettings): OutputTemplateSettingsInput {
  return {
    companyName: settings.companyName,
    department: settings.department,
    representative: settings.representative,
    licenseNumber: settings.licenseNumber,
    postalAddress: settings.postalAddress,
    phone: settings.phone,
    email: settings.email,
    proposalTitle: settings.proposalTitle,
    estimateSheetTitle: settings.estimateSheetTitle,
    fundingPlanTitle: settings.fundingPlanTitle,
    assumptionMemoTitle: settings.assumptionMemoTitle,
    documentClassification: settings.documentClassification,
    disclaimerLine1: settings.disclaimerLine1,
    disclaimerLine2: settings.disclaimerLine2,
    disclaimerLine3: settings.disclaimerLine3,
    showApprovalSection: settings.showApprovalSection,
    showLegalStatusDigest: settings.showLegalStatusDigest,
    showOutstandingBalanceTable: settings.showOutstandingBalanceTable,
  };
}

function mapImportJob(row: Record<string, unknown>): ImportJob {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    userId: String(row.user_id),
    sourceType: String(row.source_type) as ImportSourceType,
    title: String(row.title),
    targetEntity: String(row.target_entity) as ImportTargetEntity,
    status: String(row.status) as ImportJobStatus,
    notes: row.notes ? String(row.notes) : undefined,
    mappingJson: (row.mapping_json as Record<string, string> | null) ?? undefined,
    validationMessage: row.validation_message ? String(row.validation_message) : undefined,
    processingStartedAt: toDate(row.processing_started_at),
    completedAt: toDate(row.completed_at),
    failedAt: toDate(row.failed_at),
    attemptCount: Number(row.attempt_count ?? 0),
    errorCode: row.error_code ? String(row.error_code) : undefined,
    errorSummary: row.error_summary ? String(row.error_summary) : undefined,
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : undefined,
    uploadLifecycleVersion: Number(row.upload_lifecycle_version ?? 0),
    finalImportStartedAt: toDate(row.final_import_started_at),
    sourceReferencedAt: toDate(row.source_referenced_at),
    createdAt: toDate(row.created_at) ?? new Date(),
    updatedAt: toDate(row.updated_at) ?? new Date(),
  };
}

function mapBrokerageCase(row: Record<string, unknown>): BrokerageCase {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    userId: String(row.user_id),
    caseType: String(row.case_type) as BrokerageCaseType,
    caseTitle: String(row.case_title),
    primaryPropertyId: row.primary_property_id ? String(row.primary_property_id) : undefined,
    status: String(row.status ?? "reviewed") as BrokerageCaseStatus,
    confirmedDataJson:
      row.confirmed_data_json && typeof row.confirmed_data_json === "object"
        ? (row.confirmed_data_json as Record<string, unknown>)
        : {},
    sourceImportJobIds: Array.isArray(row.source_import_job_ids)
      ? (row.source_import_job_ids as unknown[]).map(String)
      : [],
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : undefined,
    currentOwnerUserId: row.current_owner_user_id ? String(row.current_owner_user_id) : undefined,
    visibilityScope: normalizeVisibilityScope(row.visibility_scope),
    ownerResolutionStatus: normalizeOwnerResolutionStatus(row.owner_resolution_status ?? (row.current_owner_user_id ? "resolved" : "pending_confirmation")),
    createdAt: toDate(row.created_at) ?? new Date(),
    updatedAt: toDate(row.updated_at) ?? new Date(),
    lifecycleStatus: (row.lifecycle_status ?? "active") as LifecycleStatus,
    archivedAt: toDate(row.archived_at),
    archivedById: row.archived_by_id ? String(row.archived_by_id) : undefined,
  };
}

function mapExtractionReviewItem(row: Record<string, unknown>): ExtractionReviewItem {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    userId: String(row.user_id),
    caseId: String(row.case_id),
    importJobId: String(row.import_job_id),
    fieldKey: String(row.field_key),
    label: String(row.label),
    extractedValue: String(row.extracted_value ?? ""),
    normalizedValue: String(row.normalized_value ?? ""),
    editedValue: row.edited_value ? String(row.edited_value) : undefined,
    finalValue: row.final_value ? String(row.final_value) : undefined,
    sourceSheet: String(row.source_sheet ?? ""),
    sourceCell: row.source_cell ? String(row.source_cell) : undefined,
    sourceRange: row.source_range ? String(row.source_range) : undefined,
    method: String(row.method ?? ""),
    confidence: Number(row.confidence ?? 0),
    reviewStatus: String(row.review_status ?? "suggested") as ExtractionReviewStatus,
    sourceFileHash: String(row.source_file_hash ?? ""),
    templateVersion: String(row.template_version ?? ""),
    reviewedById: row.reviewed_by_id ? String(row.reviewed_by_id) : undefined,
    reviewedAt: toDate(row.reviewed_at) ?? new Date(),
    createdAt: toDate(row.created_at) ?? new Date(),
  };
}

function mapCorrectionEvent(row: Record<string, unknown>): CorrectionEvent {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    userId: String(row.user_id),
    caseId: String(row.case_id),
    trigger: String(row.trigger) as CorrectionEventTrigger,
    fieldKey: String(row.field_key),
    fieldLabel: String(row.field_label),
    aiValue: row.ai_value ? String(row.ai_value) : undefined,
    confirmedValue: row.confirmed_value ? String(row.confirmed_value) : undefined,
    changeType: String(row.change_type) as CorrectionEventChangeType,
    sourceImportJobId: row.source_import_job_id ? String(row.source_import_job_id) : undefined,
    sourceLocation: row.source_location ? String(row.source_location) : undefined,
    extractionMethod: row.extraction_method ? String(row.extraction_method) : undefined,
    confidenceBefore: row.confidence_before === null || row.confidence_before === undefined ? undefined : Number(row.confidence_before),
    templateId: row.template_id ? String(row.template_id) : undefined,
    scopeCandidate: String(row.scope_candidate ?? "case_only") as CorrectionEventScopeCandidate,
    sourceEvidenceJson:
      row.source_evidence_json && typeof row.source_evidence_json === "object"
        ? (row.source_evidence_json as Record<string, unknown>)
        : undefined,
    createdAt: toDate(row.created_at) ?? new Date(),
  };
}

function mapAiExperienceDraft(row: Record<string, unknown>): AiExperienceDraft {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    userId: String(row.user_id),
    status: String(row.status ?? "draft") as AiExperienceDraftStatus,
    title: String(row.title ?? ""),
    bodyMarkdown: String(row.body_markdown ?? ""),
    eventIds: Array.isArray(row.event_ids) ? (row.event_ids as unknown[]).map(String) : [],
    fieldKey: row.field_key ? String(row.field_key) : undefined,
    templateId: row.template_id ? String(row.template_id) : undefined,
    changeType: String(row.change_type) as CorrectionEventChangeType,
    scopeCandidate: String(row.scope_candidate ?? "case_only") as CorrectionEventScopeCandidate,
    evidenceSummaryJson:
      row.evidence_summary_json && typeof row.evidence_summary_json === "object"
        ? (row.evidence_summary_json as Record<string, unknown>)
        : undefined,
    createdAt: toDate(row.created_at) ?? new Date(),
    updatedAt: toDate(row.updated_at) ?? new Date(),
  };
}

function mapGuaranteeApplicationDraft(row: Record<string, unknown>): GuaranteeApplicationDraft {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    userId: String(row.user_id),
    caseId: String(row.case_id),
    templateId: String(row.template_id),
    companyCode: String(row.company_code ?? "friends_guarantee") as GuaranteeApplicationDraft["companyCode"],
    status: String(row.status ?? "draft") as GuaranteeApplicationDraftStatus,
    fieldValuesJson:
      row.field_values_json && typeof row.field_values_json === "object"
        ? (row.field_values_json as Record<string, unknown>)
        : {},
    fieldStatusesJson:
      row.field_statuses_json && typeof row.field_statuses_json === "object"
        ? (row.field_statuses_json as Record<string, string>)
        : {},
    lastReviewedAt: toDate(row.last_reviewed_at),
    createdAt: toDate(row.created_at) ?? new Date(),
    updatedAt: toDate(row.updated_at) ?? new Date(),
  };
}

function mapAttachment(row: Record<string, unknown>): Attachment {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    userId: String(row.user_id),
    targetType: String(row.target_type) as AttachmentTargetType,
    targetId: String(row.target_id),
    fileName: String(row.file_name),
    fileType: row.file_type ? String(row.file_type) : undefined,
    fileSizeBytes: row.file_size_bytes != null ? Number(row.file_size_bytes) : undefined,
    storagePath: row.storage_path ? String(row.storage_path) : undefined,
    uploadedAt: toDate(row.uploaded_at) ?? new Date(),
  };
}

function mapAttachmentLink(row: Record<string, unknown>): AttachmentLink {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    attachmentId: String(row.attachment_id),
    targetType: String(row.target_type) as ObjectAttachmentTargetType,
    targetId: String(row.target_id),
    category: String(row.category ?? "other") as ObjectAttachmentCategory,
    sourceImportJobId: row.source_import_job_id ? String(row.source_import_job_id) : undefined,
    createdByUserId: String(row.created_by_user_id),
    createdAt: toDate(row.created_at) ?? new Date(),
  };
}

function mapGeneratedOutput(row: Record<string, unknown>): GeneratedOutput {
  const actorId = row.actor_id ? String(row.actor_id) : String(row.user_id);
  const quoteId = row.quote_id ? String(row.quote_id) : undefined;
  const sourceQuoteId = row.source_quote_id ? String(row.source_quote_id) : quoteId;
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    actorId,
    userId: actorId,
    sourceQuoteId,
    quoteId,
    propertyId: row.property_id ? String(row.property_id) : undefined,
    partyId: row.party_id ? String(row.party_id) : undefined,
    outputType: String(row.output_type) as GeneratedOutput["outputType"],
    outputFormat: String(row.output_format) as GeneratedOutput["outputFormat"],
    language: String(row.language) as Locale,
    title: String(row.title),
    documentNumber: String(row.document_number ?? ""),
    templateVersionId: row.template_version_id ? String(row.template_version_id) : undefined,
    caseId: row.case_id ? String(row.case_id) : undefined,
    templateId: row.template_id ? String(row.template_id) : undefined,
    inputDataSnapshot: row.input_data_snapshot && typeof row.input_data_snapshot === "object" ? row.input_data_snapshot as Record<string, unknown> : undefined,
    draftValueSnapshot: row.draft_value_snapshot && typeof row.draft_value_snapshot === "object" ? row.draft_value_snapshot as Record<string, unknown> : undefined,
    fieldMappingSnapshot: row.field_mapping_snapshot && typeof row.field_mapping_snapshot === "object" ? row.field_mapping_snapshot as Record<string, unknown> : undefined,
    layoutSnapshot: row.layout_snapshot && typeof row.layout_snapshot === "object" ? row.layout_snapshot as Record<string, unknown> : undefined,
    generatedAt: toDate(row.generated_at) ?? new Date(),
    fileAttachmentId: row.file_attachment_id ? String(row.file_attachment_id) : undefined,
    fileSha256: row.file_sha256 ? String(row.file_sha256) : undefined,
    fileSizeBytes: row.file_size_bytes != null ? Number(row.file_size_bytes) : undefined,
    fileMimeType: row.file_mime_type ? String(row.file_mime_type) : undefined,
    fileStatus: row.file_status === "ready" ? "ready" : row.file_status === "unavailable" ? "unavailable" : undefined,
    blankFormVersionId: row.blank_form_version_id ? String(row.blank_form_version_id) : undefined,
    blankFormSha256: row.blank_form_sha256 ? String(row.blank_form_sha256) : undefined,
    companyMaskVersionId: row.company_mask_version_id ? String(row.company_mask_version_id) : undefined,
    fieldCatalogVersion: row.field_catalog_version ? String(row.field_catalog_version) : undefined,
    previewConfirmationId: row.preview_confirmation_id ? String(row.preview_confirmation_id) : undefined,
    caseInputSnapshotHash: row.case_input_snapshot_hash ? String(row.case_input_snapshot_hash) : undefined,
    sourceProvenanceVersion: row.source_provenance_version ? String(row.source_provenance_version) : undefined,
  };
}

function mapGuaranteeBlankForm(row: Record<string, unknown>): GuaranteeBlankForm {
  return { id: String(row.id), tenantId: String(row.tenant_id), name: String(row.name), recipientOrPurpose: row.recipient_or_purpose ? String(row.recipient_or_purpose) : undefined, activeVersionId: row.active_version_id ? String(row.active_version_id) : undefined, createdByUserId: String(row.created_by_user_id), createdAt: toDate(row.created_at) ?? new Date(), archivedAt: toDate(row.archived_at) };
}
function mapGuaranteeBlankFormVersion(row: Record<string, unknown>): GuaranteeBlankFormVersion {
  return { id: String(row.id), blankFormId: String(row.blank_form_id), tenantId: String(row.tenant_id), attachmentId: String(row.attachment_id), uploadedByUserId: String(row.uploaded_by_user_id), versionNumber: Number(row.version_number), sha256: String(row.sha256), fileSizeBytes: Number(row.file_size_bytes), mimeType: "application/pdf", pageCount: Number(row.page_count), pageWidth: Number(row.page_width), pageHeight: Number(row.page_height), status: String(row.status) as GuaranteeBlankFormVersion["status"], createdAt: toDate(row.created_at) ?? new Date(), statusChangedByUserId: row.status_changed_by_user_id ? String(row.status_changed_by_user_id) : undefined };
}
function mapGuaranteeCompanyMask(row: Record<string, unknown>): GuaranteeCompanyMask { return { id: String(row.id), tenantId: String(row.tenant_id), blankFormId: String(row.blank_form_id), activeVersionId: row.active_version_id ? String(row.active_version_id) : undefined, createdByUserId: String(row.created_by_user_id), createdAt: toDate(row.created_at) ?? new Date() }; }
function mapGuaranteeCompanyMaskVersion(row: Record<string, unknown>): GuaranteeCompanyMaskVersion { return { id: String(row.id), maskId: String(row.mask_id), tenantId: String(row.tenant_id), blankFormId: String(row.blank_form_id), blankFormVersionId: String(row.blank_form_version_id), sourcePlatformMaskId: row.source_platform_mask_id ? String(row.source_platform_mask_id) : undefined, versionNumber: Number(row.version_number), status: String(row.status) as GuaranteeCompanyMaskVersion["status"], fieldCatalogVersion: String(row.field_catalog_version), layoutSnapshot: (row.layout_snapshot as Record<string, unknown>) ?? {}, createdByUserId: String(row.created_by_user_id), publishedByUserId: row.published_by_user_id ? String(row.published_by_user_id) : undefined, testedByUserId: row.tested_by_user_id ? String(row.tested_by_user_id) : undefined, testedAt: toDate(row.tested_at), testedPdfSha256: row.tested_pdf_sha256 ? String(row.tested_pdf_sha256) : undefined, testedLayoutDigest: row.tested_layout_digest ? String(row.tested_layout_digest) : undefined, testConfirmedByUserId: row.test_confirmed_by_user_id ? String(row.test_confirmed_by_user_id) : undefined, testConfirmedAt: toDate(row.test_confirmed_at), createdAt: toDate(row.created_at) ?? new Date(), publishedAt: toDate(row.published_at) }; }
function mapGuaranteeMaskMatch(row: Record<string, unknown>): GuaranteeMaskMatch { return { id: String(row.id), tenantId: String(row.tenant_id), blankFormVersionId: String(row.blank_form_version_id), maskVersionId: String(row.mask_version_id), status: String(row.status) as GuaranteeMaskMatch["status"], evaluatedAt: toDate(row.evaluated_at), evaluatedByUserId: row.evaluated_by_user_id ? String(row.evaluated_by_user_id) : undefined, reason: row.reason ? String(row.reason) : undefined, blankFormSha256: row.blank_form_sha256 ? String(row.blank_form_sha256) : undefined, pageWidth: row.page_width == null ? undefined : Number(row.page_width), pageHeight: row.page_height == null ? undefined : Number(row.page_height) }; }
function mapGuaranteePreviewConfirmation(row: Record<string, unknown>): GuaranteePreviewConfirmation { return { id: String(row.id), tenantId: String(row.tenant_id), actorUserId: String(row.actor_user_id), caseId: String(row.case_id), caseInputSnapshotHash: String(row.case_input_snapshot_hash), blankFormVersionId: String(row.blank_form_version_id), blankFormSha256: String(row.blank_form_sha256), companyMaskVersionId: String(row.company_mask_version_id), fieldCatalogVersion: String(row.field_catalog_version), supplementSnapshot: (row.supplement_snapshot as Record<string, unknown>) ?? {}, supplementHash: String(row.supplement_hash), expiresAt: toDate(row.expires_at) ?? new Date(0), status: String(row.status) as GuaranteePreviewConfirmation["status"], processingExpiresAt: toDate(row.processing_expires_at), processingToken: row.processing_token ? String(row.processing_token) : undefined, generatedOutputId: row.generated_output_id ? String(row.generated_output_id) : undefined, createdAt: toDate(row.created_at) ?? new Date(), consumedAt: toDate(row.consumed_at) }; }

function mapOutputTemplateVersion(row: Record<string, unknown>): OutputTemplateVersion {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    userId: String(row.user_id),
    versionNumber: Number(row.version_number ?? 0),
    versionLabel: String(row.version_label ?? ""),
    changeNote: row.change_note ? String(row.change_note) : undefined,
    settingsSnapshot: row.settings_snapshot as OutputTemplateSettingsInput,
    isActive: Boolean(row.is_active),
    createdAt: toDate(row.created_at) ?? new Date(),
  };
}

function mapGuaranteeTemplateLayoutVersion(row: Record<string, unknown>): GuaranteeTemplateLayoutVersion {
  return {
    id: String(row.id),
    templateId: String(row.template_id),
    versionNumber: Number(row.version_number ?? 0),
    baselineVersion: String(row.baseline_version ?? ""),
    assetFingerprint: String(row.asset_fingerprint ?? ""),
    layoutSnapshot:
      row.layout_snapshot && typeof row.layout_snapshot === "object"
        ? (row.layout_snapshot as Record<string, unknown>)
        : {},
    changeNote: row.change_note ? String(row.change_note) : undefined,
    publishedByUserId: row.published_by_user_id ? String(row.published_by_user_id) : undefined,
    isActive: Boolean(row.is_active),
    createdAt: toDate(row.created_at) ?? new Date(),
    publishedAt: toDate(row.published_at) ?? new Date(),
  };
}

function mapTenantGuaranteeTemplateInstall(row: Record<string, unknown>): TenantGuaranteeTemplateInstall {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    templateId: String(row.template_id),
    sourceLayoutVersionId: String(row.source_layout_version_id),
    sourceVersionNumber: Number(row.source_version_number ?? 0),
    sourceAssetFingerprint: String(row.source_asset_fingerprint ?? ""),
    displayName: String(row.display_name ?? ""),
    layoutSnapshot:
      row.layout_snapshot && typeof row.layout_snapshot === "object"
        ? (row.layout_snapshot as Record<string, unknown>)
        : {},
    revisionNumber: Number(row.revision_number ?? 1),
    status: String(row.status) === "archived" ? "archived" : "active",
    installedByUserId: row.installed_by_user_id ? String(row.installed_by_user_id) : undefined,
    installedAt: toDate(row.installed_at) ?? new Date(),
    updatedAt: toDate(row.updated_at) ?? new Date(),
  };
}

function mapCaseWorkbenchFieldRule(row: Record<string, unknown>): CaseWorkbenchFieldRule {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id ?? DEFAULT_TENANT_ID),
    userId: String(row.user_id),
    fieldKey: String(row.field_key),
    requirement: String(row.requirement) === "required" ? "required" : "optional",
    updatedAt: toDate(row.updated_at) ?? new Date(),
  };
}

async function assertProductionMigrationsApplied(db: Pool) {
  try {
    const result = await db.query("SELECT name FROM broker_desk_schema_migrations");
    const appliedMigrations = new Set(result.rows.map((row) => String(row.name)));
    const hasRequiredMigrations = REQUIRED_PRODUCTION_MIGRATIONS.every((name) => appliedMigrations.has(name));

    if (!hasRequiredMigrations) {
      throw new ProductionReadinessError("production_migrations_required");
    }
  } catch (error) {
    if (error instanceof ProductionReadinessError) throw error;
    throw wrapProductionDatabaseError(error, true);
  }
}

async function assertProductionRuntimeRoleSafe(db: Pool) {
  if (!isProductionRuntime()) return;

  if (!productionRuntimeRoleCheck) {
    productionRuntimeRoleCheck = db
      .query("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user")
      .then((result) => {
        if (!result.rows[0] || Boolean(result.rows[0].rolsuper) || Boolean(result.rows[0].rolbypassrls)) {
          throw new ProductionReadinessError("production_database_role_unsafe");
        }
      })
      .catch((error) => {
        productionRuntimeRoleCheck = null;
        if (error instanceof ProductionReadinessError) throw error;
        throw wrapProductionDatabaseError(error);
      });
  }

  await productionRuntimeRoleCheck;
}

async function ensureSchema() {
  if (schemaEnsured) return;

  if (!schemaEnsurePromise) {
    schemaEnsurePromise = (async () => {
      assertProductionDataStoreReady();
      // A new Neon/Supabase connection can take materially longer than the
      // actual indexed query. Await the shared warmup before the first schema
      // check so parallel page data requests reuse ready connections.
      await warmPostgresPool();
      const db = getRawPool();

      // PostgreSQL schema changes are migration-owned in every environment.
      // Runtime DDL can race on concurrent requests and makes shared beta
      // environments drift from the migration ledger.
      await assertProductionMigrationsApplied(db);
      await assertProductionRuntimeRoleSafe(db);
      schemaEnsured = true;
      brokerDeskGlobal.__brokerDeskPostgresSchemaEnsured = true;
    })().catch((error) => {
      schemaEnsurePromise = null;
      brokerDeskGlobal.__brokerDeskPostgresSchemaEnsure = null;
      throw error;
    });
    brokerDeskGlobal.__brokerDeskPostgresSchemaEnsure = schemaEnsurePromise;
  }

  await schemaEnsurePromise;
}

// Kept temporarily only to read historical local databases during migration
// investigations. Runtime code exclusively calls ensureSchema(), which is
// migration-owned and never executes DDL. Remove this after the public-beta
// data migration window closes.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function ensureSchemaLegacyForUnversionedDevelopment() {
  if (schemaEnsured) return;
  assertProductionDataStoreReady();
  await warmPostgresPool();
  const db = getRawPool();

  if (isProductionRuntime()) {
    await assertProductionMigrationsApplied(db);
    await assertProductionRuntimeRoleSafe(db);
    schemaEnsured = true;
    brokerDeskGlobal.__brokerDeskPostgresSchemaEnsured = true;
    return;
  }

  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      external_auth_subject TEXT UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      account_type TEXT NOT NULL DEFAULT 'company',
      status TEXT NOT NULL DEFAULT 'active',
      purchased_seat_count INTEGER NOT NULL DEFAULT 1,
      service_start_at DATE,
      service_end_at DATE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tenant_memberships (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      invitation_provider TEXT NOT NULL DEFAULT 'none',
      invitation_status TEXT NOT NULL DEFAULT 'not_sent',
      provider_invitation_id TEXT,
      invitation_url TEXT,
      invitation_sent_at TIMESTAMPTZ,
      invitation_accepted_at TIMESTAMPTZ,
      invitation_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (tenant_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS clients (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      name TEXT NOT NULL,
      name_latin TEXT,
      name_kanji TEXT,
      name_katakana TEXT,
      phone TEXT NOT NULL,
      line_id TEXT,
      email TEXT,
      furigana TEXT,
      birth_date DATE,
      gender TEXT,
      current_postal_code TEXT,
      current_address TEXT,
      employer_name TEXT,
      employer_address TEXT,
      employer_phone TEXT,
      employer_fax TEXT,
      annual_income INTEGER,
      annual_income_as_of DATE,
      annual_income_source TEXT,
      budget_min INTEGER,
      budget_max INTEGER,
      budget_type TEXT NOT NULL DEFAULT 'total_price',
      preferred_area TEXT,
      first_choice_area TEXT,
      second_choice_area TEXT,
      purpose TEXT NOT NULL,
      loan_pre_approval_status TEXT NOT NULL DEFAULT 'not_applied',
      desired_move_in_period TEXT,
      stage TEXT NOT NULL,
      temperature TEXT NOT NULL,
      brokerage_contract_type TEXT NOT NULL DEFAULT 'none',
      brokerage_contract_signed_at TIMESTAMPTZ,
      brokerage_contract_expires_at TIMESTAMPTZ,
      important_matters_explained_at TIMESTAMPTZ,
      contract_document_delivered_at TIMESTAMPTZ,
      personal_info_consent_at TIMESTAMPTZ,
      aml_check_status TEXT NOT NULL DEFAULT 'not_required',
      next_follow_up_at TIMESTAMPTZ,
      last_contacted_at TIMESTAMPTZ,
      notes TEXT,
      owner_user_id TEXT NOT NULL REFERENCES users(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS properties (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      name TEXT NOT NULL,
      area TEXT,
      address TEXT,
      furigana TEXT,
      room_number TEXT,
      postal_code TEXT,
      usage TEXT,
      listing_price INTEGER NOT NULL,
      listing_rent INTEGER,
      listing_common_fee INTEGER,
      size_sqm DOUBLE PRECISION,
      management_fee INTEGER,
      repair_fee INTEGER,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS quotations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      client_id TEXT NOT NULL REFERENCES clients(id),
      property_id TEXT REFERENCES properties(id),
      quote_title TEXT NOT NULL,
      listing_price INTEGER NOT NULL,
      brokerage_fee INTEGER NOT NULL,
      tax_fee INTEGER NOT NULL,
      management_fee INTEGER NOT NULL,
      repair_fee INTEGER NOT NULL,
      other_fee INTEGER NOT NULL,
      down_payment INTEGER NOT NULL,
      loan_amount INTEGER NOT NULL,
      interest_rate DOUBLE PRECISION NOT NULL,
      loan_years INTEGER NOT NULL,
      monthly_payment_estimate INTEGER NOT NULL,
      total_initial_cost INTEGER NOT NULL,
      monthly_total_cost INTEGER NOT NULL,
      summary_text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS follow_ups (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      client_id TEXT NOT NULL REFERENCES clients(id),
      type TEXT NOT NULL,
      content TEXT NOT NULL,
      next_action TEXT,
      next_follow_up_at TIMESTAMPTZ,
      created_by_id TEXT NOT NULL REFERENCES users(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      client_id TEXT REFERENCES clients(id),
      title TEXT NOT NULL,
      due_at TIMESTAMPTZ,
      status TEXT NOT NULL DEFAULT 'pending',
      created_by_id TEXT NOT NULL REFERENCES users(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      user_id TEXT NOT NULL REFERENCES users(id),
      actor_id TEXT REFERENCES users(id),
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      message TEXT NOT NULL,
      context_json JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS case_workbench_field_rules (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      user_id TEXT NOT NULL REFERENCES users(id),
      field_key TEXT NOT NULL,
      requirement TEXT NOT NULL DEFAULT 'optional',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (tenant_id, user_id, field_key)
    );

    CREATE TABLE IF NOT EXISTS output_template_settings (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      user_id TEXT NOT NULL REFERENCES users(id),
      company_name TEXT NOT NULL,
      department TEXT NOT NULL,
      representative TEXT NOT NULL,
      license_number TEXT NOT NULL,
      postal_address TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      proposal_title TEXT NOT NULL,
      estimate_sheet_title TEXT NOT NULL,
      funding_plan_title TEXT NOT NULL,
      assumption_memo_title TEXT NOT NULL,
      document_classification TEXT NOT NULL,
      disclaimer_line1 TEXT NOT NULL,
      disclaimer_line2 TEXT NOT NULL,
      disclaimer_line3 TEXT NOT NULL,
      show_approval_section BOOLEAN NOT NULL DEFAULT TRUE,
      show_legal_status_digest BOOLEAN NOT NULL DEFAULT TRUE,
      show_outstanding_balance_table BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS output_template_versions (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      user_id TEXT NOT NULL REFERENCES users(id),
      version_number INTEGER NOT NULL,
      version_label TEXT NOT NULL,
      change_note TEXT,
      settings_snapshot JSONB NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS guarantee_template_layout_versions (
      id TEXT PRIMARY KEY,
      template_id TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      baseline_version TEXT NOT NULL,
      asset_fingerprint TEXT NOT NULL,
      layout_snapshot JSONB NOT NULL,
      change_note TEXT,
      published_by_user_id TEXT REFERENCES users(id),
      is_active BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (template_id, version_number)
    );

    CREATE TABLE IF NOT EXISTS import_jobs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      user_id TEXT NOT NULL REFERENCES users(id),
      source_type TEXT NOT NULL,
      title TEXT NOT NULL,
      target_entity TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      notes TEXT,
      mapping_json JSONB,
      validation_message TEXT,
      processing_started_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ,
      failed_at TIMESTAMPTZ,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      error_code TEXT,
      error_summary TEXT,
      idempotency_key TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS brokerage_cases (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      user_id TEXT NOT NULL REFERENCES users(id),
      case_type TEXT NOT NULL DEFAULT 'unit_sale',
      case_title TEXT NOT NULL,
      primary_property_id TEXT,
      status TEXT NOT NULL DEFAULT 'reviewed',
      confirmed_data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      source_import_job_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS extraction_review_items (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      user_id TEXT NOT NULL REFERENCES users(id),
      case_id TEXT NOT NULL REFERENCES brokerage_cases(id) ON DELETE CASCADE,
      import_job_id TEXT NOT NULL REFERENCES import_jobs(id),
      field_key TEXT NOT NULL,
      label TEXT NOT NULL,
      extracted_value TEXT NOT NULL DEFAULT '',
      normalized_value TEXT NOT NULL DEFAULT '',
      edited_value TEXT,
      final_value TEXT,
      source_sheet TEXT NOT NULL DEFAULT '',
      source_cell TEXT,
      source_range TEXT,
      method TEXT NOT NULL DEFAULT '',
      confidence DOUBLE PRECISION NOT NULL DEFAULT 0,
      review_status TEXT NOT NULL,
      source_file_hash TEXT NOT NULL DEFAULT '',
      template_version TEXT NOT NULL DEFAULT '',
      reviewed_by_id TEXT,
      reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS guarantee_application_drafts (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      user_id TEXT NOT NULL REFERENCES users(id),
      case_id TEXT NOT NULL REFERENCES brokerage_cases(id) ON DELETE CASCADE,
      template_id TEXT NOT NULL,
      company_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      field_values_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      field_statuses_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      last_reviewed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(tenant_id, user_id, case_id, template_id)
    );

    CREATE TABLE IF NOT EXISTS correction_events (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      user_id TEXT NOT NULL REFERENCES users(id),
      case_id TEXT NOT NULL REFERENCES brokerage_cases(id) ON DELETE CASCADE,
      trigger TEXT NOT NULL,
      field_key TEXT NOT NULL,
      field_label TEXT NOT NULL,
      ai_value TEXT,
      confirmed_value TEXT,
      change_type TEXT NOT NULL,
      source_import_job_id TEXT,
      source_location TEXT,
      extraction_method TEXT,
      confidence_before DOUBLE PRECISION,
      template_id TEXT,
      scope_candidate TEXT NOT NULL DEFAULT 'case_only',
      source_evidence_json JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS ai_experience_drafts (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      user_id TEXT NOT NULL REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'draft',
      title TEXT NOT NULL,
      body_markdown TEXT NOT NULL,
      event_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
      field_key TEXT,
      template_id TEXT,
      change_type TEXT NOT NULL,
      scope_candidate TEXT NOT NULL DEFAULT 'case_only',
      evidence_summary_json JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      user_id TEXT NOT NULL REFERENCES users(id),
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_type TEXT,
      file_size_bytes INTEGER,
      storage_path TEXT,
      uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS attachment_links (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'other',
      source_import_job_id TEXT,
      created_by_user_id TEXT NOT NULL REFERENCES users(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (tenant_id, attachment_id, target_type, target_id)
    );

    CREATE TABLE IF NOT EXISTS generated_outputs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry',
      user_id TEXT NOT NULL REFERENCES users(id),
      actor_id TEXT REFERENCES users(id),
      quote_id TEXT REFERENCES quotations(id),
      source_quote_id TEXT,
      property_id TEXT,
      party_id TEXT,
      output_type TEXT NOT NULL,
      output_format TEXT NOT NULL DEFAULT 'pdf',
      language TEXT NOT NULL DEFAULT 'ja',
      title TEXT NOT NULL,
      document_number TEXT,
      template_version_id TEXT,
      case_id TEXT,
      template_id TEXT,
      input_data_snapshot JSONB,
      draft_value_snapshot JSONB,
      field_mapping_snapshot JSONB,
      layout_snapshot JSONB,
      generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS guarantee_blank_forms (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, recipient_or_purpose TEXT, active_version_id TEXT, created_by_user_id TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), archived_at TIMESTAMPTZ);
    CREATE TABLE IF NOT EXISTS guarantee_blank_form_versions (id TEXT PRIMARY KEY, blank_form_id TEXT NOT NULL, tenant_id TEXT NOT NULL, attachment_id TEXT NOT NULL, uploaded_by_user_id TEXT NOT NULL, version_number INTEGER NOT NULL, sha256 TEXT NOT NULL, file_size_bytes INTEGER NOT NULL, mime_type TEXT NOT NULL DEFAULT 'application/pdf', page_count INTEGER NOT NULL, page_width DOUBLE PRECISION NOT NULL, page_height DOUBLE PRECISION NOT NULL, status TEXT NOT NULL DEFAULT 'uploaded', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), status_changed_by_user_id TEXT, UNIQUE(blank_form_id, version_number));
    CREATE TABLE IF NOT EXISTS guarantee_company_masks (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, blank_form_id TEXT NOT NULL, active_version_id TEXT, created_by_user_id TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(tenant_id, blank_form_id));
    CREATE TABLE IF NOT EXISTS guarantee_company_mask_versions (id TEXT PRIMARY KEY, mask_id TEXT NOT NULL, tenant_id TEXT NOT NULL, blank_form_id TEXT NOT NULL, blank_form_version_id TEXT NOT NULL, source_platform_mask_id TEXT, version_number INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'draft', field_catalog_version TEXT NOT NULL, layout_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb, created_by_user_id TEXT NOT NULL, tested_by_user_id TEXT, tested_at TIMESTAMPTZ, tested_pdf_sha256 TEXT, tested_layout_digest TEXT, test_confirmed_by_user_id TEXT, test_confirmed_at TIMESTAMPTZ, published_by_user_id TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), published_at TIMESTAMPTZ, UNIQUE(mask_id, version_number));
    ALTER TABLE guarantee_company_mask_versions ADD COLUMN IF NOT EXISTS tested_by_user_id TEXT;
    ALTER TABLE guarantee_company_mask_versions ADD COLUMN IF NOT EXISTS tested_at TIMESTAMPTZ;
    ALTER TABLE guarantee_company_mask_versions ADD COLUMN IF NOT EXISTS tested_pdf_sha256 TEXT;
    ALTER TABLE guarantee_company_mask_versions ADD COLUMN IF NOT EXISTS tested_layout_digest TEXT;
    ALTER TABLE guarantee_company_mask_versions ADD COLUMN IF NOT EXISTS test_confirmed_by_user_id TEXT;
    ALTER TABLE guarantee_company_mask_versions ADD COLUMN IF NOT EXISTS test_confirmed_at TIMESTAMPTZ;
    CREATE TABLE IF NOT EXISTS guarantee_mask_matches (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, blank_form_version_id TEXT NOT NULL, mask_version_id TEXT NOT NULL, status TEXT NOT NULL, evaluated_at TIMESTAMPTZ, evaluated_by_user_id TEXT, reason TEXT, blank_form_sha256 TEXT, page_width DOUBLE PRECISION, page_height DOUBLE PRECISION, UNIQUE(tenant_id, blank_form_version_id, mask_version_id));
    CREATE TABLE IF NOT EXISTS guarantee_preview_confirmations (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, actor_user_id TEXT NOT NULL, case_id TEXT NOT NULL, case_input_snapshot_hash TEXT NOT NULL, blank_form_version_id TEXT NOT NULL, blank_form_sha256 TEXT NOT NULL, company_mask_version_id TEXT NOT NULL, field_catalog_version TEXT NOT NULL, supplement_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb, supplement_hash TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, status TEXT NOT NULL DEFAULT 'issued', processing_expires_at TIMESTAMPTZ, processing_token TEXT, generated_output_id TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), consumed_at TIMESTAMPTZ);
    ALTER TABLE guarantee_preview_confirmations ADD COLUMN IF NOT EXISTS processing_token TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS file_attachment_id TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS file_sha256 TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS file_size_bytes INTEGER;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS file_mime_type TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS file_status TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS blank_form_version_id TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS blank_form_sha256 TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS company_mask_version_id TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS field_catalog_version TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS preview_confirmation_id TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS case_input_snapshot_hash TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS guarantee_outputs_confirmation_unique ON generated_outputs(preview_confirmation_id) WHERE preview_confirmation_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS guarantee_outputs_file_unique ON generated_outputs(file_attachment_id) WHERE file_attachment_id IS NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_tenant_memberships_user_status ON tenant_memberships(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_tenant_memberships_tenant_role ON tenant_memberships(tenant_id, role);
    CREATE INDEX IF NOT EXISTS idx_clients_tenant_owner_stage ON clients(tenant_id, owner_user_id, stage);
    CREATE INDEX IF NOT EXISTS idx_properties_tenant_created ON properties(tenant_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_quotes_tenant_created ON quotations(tenant_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_clients_owner_stage ON clients(owner_user_id, stage);
    CREATE INDEX IF NOT EXISTS idx_clients_next_followup ON clients(next_follow_up_at);
    CREATE INDEX IF NOT EXISTS idx_quotes_client_created ON quotations(client_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_followups_client_created ON follow_ups(client_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tasks_client_status_due ON tasks(client_id, status, due_at);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_user_created ON audit_logs(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created ON audit_logs(actor_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_case_workbench_field_rules_user ON case_workbench_field_rules(tenant_id, user_id, field_key);
    ALTER TABLE output_template_settings DROP CONSTRAINT IF EXISTS output_template_settings_user_id_key;
    DROP INDEX IF EXISTS idx_output_template_user;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_output_template_tenant_user ON output_template_settings(tenant_id, user_id);
    DROP INDEX IF EXISTS idx_output_template_version_user_number;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_output_template_version_tenant_user_number ON output_template_versions(tenant_id, user_id, version_number);
    CREATE INDEX IF NOT EXISTS idx_output_template_version_user_created ON output_template_versions(user_id, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_guarantee_template_layout_active
      ON guarantee_template_layout_versions(template_id) WHERE is_active;
    CREATE INDEX IF NOT EXISTS idx_guarantee_template_layout_versions_template
      ON guarantee_template_layout_versions(template_id, version_number DESC);
    CREATE TABLE IF NOT EXISTS tenant_guarantee_template_installs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id),
      template_id TEXT NOT NULL,
      source_layout_version_id TEXT NOT NULL REFERENCES guarantee_template_layout_versions(id),
      source_version_number INTEGER NOT NULL,
      source_asset_fingerprint TEXT NOT NULL,
      display_name TEXT NOT NULL,
      layout_snapshot JSONB NOT NULL,
      revision_number INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      installed_by_user_id TEXT REFERENCES users(id),
      installed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_tenant_guarantee_template_active
      ON tenant_guarantee_template_installs(tenant_id, template_id) WHERE status = 'active';
    CREATE INDEX IF NOT EXISTS idx_tenant_guarantee_template_installs_tenant
      ON tenant_guarantee_template_installs(tenant_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_import_jobs_user_created ON import_jobs(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_import_jobs_tenant_user_created ON import_jobs(tenant_id, user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_import_jobs_tenant_status_created ON import_jobs(tenant_id, status, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_import_jobs_tenant_processing_started ON import_jobs(tenant_id, processing_started_at ASC)
      WHERE status = 'processing';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_import_jobs_tenant_idempotency_unique ON import_jobs(tenant_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_brokerage_cases_user_updated ON brokerage_cases(user_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_brokerage_cases_tenant_user_updated ON brokerage_cases(tenant_id, user_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_extraction_review_case ON extraction_review_items(case_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_extraction_review_tenant_case ON extraction_review_items(tenant_id, case_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_extraction_review_import_job ON extraction_review_items(import_job_id);
    CREATE INDEX IF NOT EXISTS idx_guarantee_drafts_case_template ON guarantee_application_drafts(user_id, case_id, template_id);
    CREATE INDEX IF NOT EXISTS idx_guarantee_drafts_tenant_case_template ON guarantee_application_drafts(tenant_id, user_id, case_id, template_id);
    ALTER TABLE guarantee_application_drafts DROP CONSTRAINT IF EXISTS guarantee_application_drafts_user_id_case_id_template_id_key;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_guarantee_drafts_tenant_user_case_template_unique ON guarantee_application_drafts(tenant_id, user_id, case_id, template_id);
    CREATE INDEX IF NOT EXISTS idx_correction_events_case_created ON correction_events(user_id, case_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_correction_events_tenant_case_created ON correction_events(tenant_id, user_id, case_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_correction_events_change_type ON correction_events(change_type, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_experience_drafts_user_status_created ON ai_experience_drafts(user_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_experience_drafts_tenant_status_created ON ai_experience_drafts(tenant_id, user_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_experience_drafts_scope ON ai_experience_drafts(scope_candidate, template_id, field_key);
    CREATE INDEX IF NOT EXISTS idx_attachments_user_target ON attachments(user_id, target_type, target_id);
    CREATE INDEX IF NOT EXISTS idx_attachments_tenant_user_target ON attachments(tenant_id, user_id, target_type, target_id);
    CREATE INDEX IF NOT EXISTS idx_attachment_links_target ON attachment_links(tenant_id, target_type, target_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_attachment_links_attachment ON attachment_links(tenant_id, attachment_id);
    CREATE INDEX IF NOT EXISTS idx_generated_outputs_user_created ON generated_outputs(user_id, generated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_generated_outputs_tenant_user_created ON generated_outputs(tenant_id, user_id, generated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_generated_outputs_actor_created ON generated_outputs(actor_id, generated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_generated_outputs_quote ON generated_outputs(quote_id, generated_at DESC);

    ALTER TABLE clients ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE properties ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE quotations ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE follow_ups ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE case_workbench_field_rules ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE case_workbench_field_rules ADD COLUMN IF NOT EXISTS requirement TEXT NOT NULL DEFAULT 'optional';
    ALTER TABLE case_workbench_field_rules ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE output_template_versions ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE brokerage_cases ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE extraction_review_items ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE guarantee_application_drafts ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE correction_events ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE ai_experience_drafts ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE attachments ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'tenant_cherry';

    ALTER TABLE clients ADD COLUMN IF NOT EXISTS budget_type TEXT NOT NULL DEFAULT 'total_price';
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS name_latin TEXT;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS name_kanji TEXT;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS name_katakana TEXT;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS first_choice_area TEXT;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS second_choice_area TEXT;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS employer_fax TEXT;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS loan_pre_approval_status TEXT NOT NULL DEFAULT 'not_applied';
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS desired_move_in_period TEXT;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS brokerage_contract_type TEXT NOT NULL DEFAULT 'none';
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS brokerage_contract_signed_at TIMESTAMPTZ;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS brokerage_contract_expires_at TIMESTAMPTZ;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS important_matters_explained_at TIMESTAMPTZ;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS contract_document_delivered_at TIMESTAMPTZ;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS personal_info_consent_at TIMESTAMPTZ;
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS aml_check_status TEXT NOT NULL DEFAULT 'not_required';

    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS company_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT '';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS representative TEXT NOT NULL DEFAULT '';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS license_number TEXT NOT NULL DEFAULT '';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS postal_address TEXT NOT NULL DEFAULT '';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS proposal_title TEXT NOT NULL DEFAULT '購入提案書';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS estimate_sheet_title TEXT NOT NULL DEFAULT '費用見積明細書';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS funding_plan_title TEXT NOT NULL DEFAULT '資金計画書（ローン試算）';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS assumption_memo_title TEXT NOT NULL DEFAULT '試算前提条件説明書';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS document_classification TEXT NOT NULL DEFAULT '社外提出用（案）';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS disclaimer_line1 TEXT NOT NULL DEFAULT '本書は媒介業務における説明補助資料であり、契約条項を確定するものではありません。';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS disclaimer_line2 TEXT NOT NULL DEFAULT '最終条件は重要事項説明書・売買契約書・金融機関提示条件をご確認ください。';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS disclaimer_line3 TEXT NOT NULL DEFAULT '本書の再配布時は最新版番号（文書番号・版数）をご確認ください。';
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS show_approval_section BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS show_legal_status_digest BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS show_outstanding_balance_table BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE output_template_settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

    ALTER TABLE output_template_versions ADD COLUMN IF NOT EXISTS version_label TEXT NOT NULL DEFAULT 'テンプレート改訂記録';
    ALTER TABLE output_template_versions ADD COLUMN IF NOT EXISTS change_note TEXT;
    ALTER TABLE output_template_versions ADD COLUMN IF NOT EXISTS settings_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE output_template_versions ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE output_template_versions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

    ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS notes TEXT;
    ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS mapping_json JSONB;
    ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS validation_message TEXT;
    ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ;
    ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
    ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS failed_at TIMESTAMPTZ;
    ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS error_code TEXT;
    ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS error_summary TEXT;
    ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
    ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

    ALTER TABLE attachments ADD COLUMN IF NOT EXISTS file_type TEXT;
    ALTER TABLE attachments ADD COLUMN IF NOT EXISTS file_size_bytes INTEGER;
    ALTER TABLE attachments ADD COLUMN IF NOT EXISTS storage_path TEXT;
    ALTER TABLE attachments ADD COLUMN IF NOT EXISTS uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS output_format TEXT NOT NULL DEFAULT 'pdf';
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'ja';
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS actor_id TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS property_id TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS party_id TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS source_quote_id TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS document_number TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS template_version_id TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS case_id TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS template_id TEXT;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS input_data_snapshot JSONB;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS draft_value_snapshot JSONB;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS field_mapping_snapshot JSONB;
    ALTER TABLE generated_outputs ADD COLUMN IF NOT EXISTS layout_snapshot JSONB;
    ALTER TABLE generated_outputs ALTER COLUMN quote_id DROP NOT NULL;

    ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor_id TEXT;
    ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS context_json JSONB;
    ALTER TABLE tenants ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'company';
    ALTER TABLE tenants ADD COLUMN IF NOT EXISTS purchased_seat_count INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE tenants ADD COLUMN IF NOT EXISTS service_start_at DATE;
    ALTER TABLE tenants ADD COLUMN IF NOT EXISTS service_end_at DATE;
    ALTER TABLE tenant_memberships ADD COLUMN IF NOT EXISTS invitation_provider TEXT NOT NULL DEFAULT 'none';
    ALTER TABLE tenant_memberships ADD COLUMN IF NOT EXISTS invitation_status TEXT NOT NULL DEFAULT 'not_sent';
    ALTER TABLE tenant_memberships ADD COLUMN IF NOT EXISTS provider_invitation_id TEXT;
    ALTER TABLE tenant_memberships ADD COLUMN IF NOT EXISTS invitation_url TEXT;
    ALTER TABLE tenant_memberships ADD COLUMN IF NOT EXISTS invitation_sent_at TIMESTAMPTZ;
    ALTER TABLE tenant_memberships ADD COLUMN IF NOT EXISTS invitation_accepted_at TIMESTAMPTZ;
    ALTER TABLE tenant_memberships ADD COLUMN IF NOT EXISTS invitation_error TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS external_auth_subject TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_external_auth_subject ON users(external_auth_subject);

    UPDATE generated_outputs SET source_quote_id = quote_id WHERE source_quote_id IS NULL;
    UPDATE generated_outputs SET actor_id = user_id WHERE actor_id IS NULL;
    UPDATE generated_outputs SET document_number = id WHERE document_number IS NULL;
    UPDATE audit_logs SET actor_id = user_id WHERE actor_id IS NULL;
    UPDATE audit_logs SET context_json = '{}'::jsonb WHERE context_json IS NULL;
    UPDATE tenant_memberships
       SET invitation_provider = 'manual',
           invitation_status = 'accepted',
           invitation_accepted_at = COALESCE(invitation_accepted_at, updated_at)
     WHERE status = 'active'
       AND invitation_status = 'not_sent';
    UPDATE users SET external_auth_subject = 'demo:user_demo' WHERE id = 'user_demo' AND external_auth_subject IS NULL;
    UPDATE users SET external_auth_subject = 'demo:user_ops' WHERE id = 'user_ops' AND external_auth_subject IS NULL;
  `);

  const userCount = await db.query("SELECT COUNT(*)::int AS count FROM users");
  const count = Number(userCount.rows[0]?.count ?? 0);
  if (count === 0) {
    await db.query(
      `INSERT INTO users (id, name, email, password_hash, external_auth_subject)
       VALUES
        ($1, $2, $3, $4, $5),
        ($6, $7, $8, $9, $10)`,
      [
        "user_demo",
        "QA Demo User 01",
        "qa-demo-user-01@example.test",
        "fixture-password-hash-01",
        "demo:user_demo",
        "user_ops",
        "QA Ops User",
        "qa-ops-user@example.test",
        "fixture-password-hash-02",
        "demo:user_ops",
      ]
    );
  }

  await db.query(
    `INSERT INTO users (id, name, email, password_hash, external_auth_subject)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET
      external_auth_subject = COALESCE(users.external_auth_subject, EXCLUDED.external_auth_subject)`,
    ["user_ops", "QA Ops User", "qa-ops-user@example.test", "fixture-password-hash-02", "demo:user_ops"]
  );

  await db.query(
    `INSERT INTO tenants (id, name, slug, account_type, status, purchased_seat_count)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      slug = EXCLUDED.slug,
      account_type = EXCLUDED.account_type,
      status = EXCLUDED.status,
      purchased_seat_count = GREATEST(tenants.purchased_seat_count, EXCLUDED.purchased_seat_count),
      updated_at = NOW()`,
    ["tenant_cherry", "Cherry Investment株式会社", "cherry-investment", "company", "active", 5]
  );
  await db.query(
    `INSERT INTO tenant_memberships (
       id, tenant_id, user_id, role, capability, status, invitation_provider, invitation_status, invitation_accepted_at
     )
     VALUES
      ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW()),
      ($10, $11, $12, $13, $14, $15, $16, $17, NOW())
     ON CONFLICT (tenant_id, user_id) DO UPDATE SET
      role = EXCLUDED.role,
      capability = EXCLUDED.capability,
      status = EXCLUDED.status,
      invitation_provider = EXCLUDED.invitation_provider,
      invitation_status = EXCLUDED.invitation_status,
      invitation_accepted_at = COALESCE(tenant_memberships.invitation_accepted_at, EXCLUDED.invitation_accepted_at),
      updated_at = NOW()`,
    [
      "membership_cherry_owner",
      "tenant_cherry",
      "user_demo",
      "tenant_owner",
      "company_owner",
      "active",
      "manual",
      "accepted",
      "membership_cherry_admin",
      "tenant_cherry",
      "user_ops",
      "tenant_admin",
      "ordinary_member",
      "active",
      "manual",
      "accepted",
    ]
  );

  const templateCount = await db.query(
    "SELECT COUNT(*)::int AS count FROM output_template_settings WHERE user_id = $1",
    ["user_demo"]
  );
  if (Number(templateCount.rows[0]?.count ?? 0) === 0) {
    const defaults = getDefaultOutputTemplateSettings("user_demo");
    await db.query(
      `INSERT INTO output_template_settings (
        id, user_id, company_name, department, representative, license_number, postal_address, phone, email,
        proposal_title, estimate_sheet_title, funding_plan_title, assumption_memo_title,
        document_classification, disclaimer_line1, disclaimer_line2, disclaimer_line3,
        show_approval_section, show_legal_status_digest, show_outstanding_balance_table, updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,
        $10,$11,$12,$13,
        $14,$15,$16,$17,
        $18,$19,$20,$21
      )`,
      [
        defaults.id,
        defaults.userId,
        defaults.companyName,
        defaults.department,
        defaults.representative,
        defaults.licenseNumber,
        defaults.postalAddress,
        defaults.phone,
        defaults.email,
        defaults.proposalTitle,
        defaults.estimateSheetTitle,
        defaults.fundingPlanTitle,
        defaults.assumptionMemoTitle,
        defaults.documentClassification,
        defaults.disclaimerLine1,
        defaults.disclaimerLine2,
        defaults.disclaimerLine3,
        defaults.showApprovalSection,
        defaults.showLegalStatusDigest,
        defaults.showOutstandingBalanceTable,
        defaults.updatedAt,
      ]
    );
  }

  const versionCount = await db.query(
    "SELECT COUNT(*)::int AS count FROM output_template_versions WHERE user_id = $1",
    ["user_demo"]
  );
  if (Number(versionCount.rows[0]?.count ?? 0) === 0) {
    const defaults = getDefaultOutputTemplateSettings("user_demo");
    await db.query(
      `INSERT INTO output_template_versions (
        id, user_id, version_number, version_label, change_note, settings_snapshot, is_active, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)`,
      [
        "tplver_user_demo_001",
        "user_demo",
        1,
        "標準版 v1",
        "初期標準テンプレート",
        JSON.stringify(toTemplateSettingsInput(defaults)),
        true,
        defaults.updatedAt,
      ]
    );
  }

  const importCount = await db.query(
    "SELECT COUNT(*)::int AS count FROM import_jobs WHERE user_id = $1",
    ["user_demo"]
  );
  if (Number(importCount.rows[0]?.count ?? 0) === 0) {
    await db.query(
      `INSERT INTO import_jobs (
        id, user_id, source_type, title, target_entity, status, notes, mapping_json, validation_message, created_at, updated_at
      ) VALUES
      ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$10),
      ($11,$2,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$19),
      ($20,$2,$21,$22,$23,$24,$25,NULL,NULL,$26,$26)`,
      [
        "import_001",
        "user_demo",
        "excel",
        "物件台帳_2026Q1.xlsx",
        "properties",
        "completed",
        "物件31件を保存",
        JSON.stringify({
          物件名: "name",
          所在地: "address",
          エリア: "area",
          売出価格: "listing_price",
        }),
        "必須項目を充足（4/4）",
        new Date(Date.now() - 4 * 24 * 60 * 60 * 1000),
        "import_002",
        "pdf",
        "旧契約書一括登録（5件）",
        "contracts",
        "mapped",
        "契約種別の確認待ち",
        JSON.stringify({
          契約番号: "contract_number",
          契約種別: "contract_type",
          物件ID: "property_id",
        }),
        "必須項目が不足（署名日）",
        new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
        "import_003",
        "manual",
        "修繕依頼履歴_手入力",
        "service_requests",
        "queued",
        null,
        new Date(Date.now() - 12 * 60 * 60 * 1000),
      ]
    );
  }

  const attachmentCount = await db.query(
    "SELECT COUNT(*)::int AS count FROM attachments WHERE user_id = $1",
    ["user_demo"]
  );
  if (Number(attachmentCount.rows[0]?.count ?? 0) === 0) {
    await db.query(
      `INSERT INTO attachments (
        id, user_id, target_type, target_id, file_name, file_type, file_size_bytes, storage_path, uploaded_at
      ) VALUES
      ($1,$2,$3,$4,$5,$6,$7,$8,$9),
      ($10,$2,$11,$12,$13,$14,$15,$16,$17),
      ($18,$2,$19,$20,$21,$22,$23,$24,$25)`,
      [
        "att_prop_shibuya_floor",
        "user_demo",
        "property",
        "prop_shibuya",
        "渋谷駅徒歩8分マンション_間取り図.pdf",
        "application/pdf",
        842311,
        "demo/property/prop_shibuya/floorplan.pdf",
        new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
        "att_contract_1",
        "contract",
        "quote_lin_a",
        "売買契約書ドラフト_高橋様.pdf",
        "application/pdf",
        1032022,
        "demo/contracts/quote_lin_a/draft.pdf",
        new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
        "att_import_1",
        "import_job",
        "import_002",
        "旧契約書一括.zip",
        "application/zip",
        4245321,
        "demo/import/import_002/source.zip",
        new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      ]
    );
  }

  schemaEnsured = true;
  brokerDeskGlobal.__brokerDeskPostgresSchemaEnsured = true;
}

function genId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>) {
  const client = await getRawPool().connect();
  let transactionStarted = false;
  let releaseWithError = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await applyRequestScope(client);
    const result = await fn(client);
    await client.query("COMMIT");
    transactionStarted = false;
    return result;
  } catch (error) {
    releaseWithError = true;
    if (transactionStarted) {
      await client.query("ROLLBACK").catch(() => undefined);
    }
    throw error;
  } finally {
    if (transactionStarted) {
      releaseWithError = true;
    }
    client.release(releaseWithError);
  }
}

/** Narrow transaction seam for object-import CAS; general writers remain private. */
export async function runObjectImportTransaction<T>(fn: (client: PoolClient) => Promise<T>) {
  return withTransaction(fn);
}

/**
 * Claim the request key inside a transaction. The primary key is the actual
 * concurrency fence; the follow-up row lock only resolves the state after a
 * competing INSERT has committed.
 */
export async function claimEntryRequest(input: {
  tenantId?: string;
  userId: string;
  targetType: EntryRequestTargetType;
  requestKey: string;
  payloadDigest: string;
  targetId?: string;
}): Promise<EntryRequestClaimResult> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  const userId = input.userId.trim();
  const requestKey = input.requestKey.trim();
  const payloadDigest = input.payloadDigest.trim();
  const targetId = input.targetId?.trim() || undefined;
  if (!userId || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestKey) || !/^[a-f0-9]{64}$/.test(payloadDigest)) throw new Error("entry_request_key_invalid");
  if (targetId && !/^[A-Za-z0-9_-]{1,160}$/.test(targetId)) throw new Error("entry_target_id_invalid");
  return withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO entry_request_claims (tenant_id, user_id, request_key, target_type, payload_digest, target_id, claim_token)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (tenant_id, user_id, request_key, target_type) DO NOTHING
       RETURNING state, target_id, claim_token`,
      [tenantId, userId, requestKey, input.targetType, payloadDigest, targetId ?? null, randomUUID()],
    );
    if (inserted.rows[0]) {
      return { state: "claimed", claimToken: String(inserted.rows[0].claim_token ?? ""), ...(inserted.rows[0].target_id ? { targetId: String(inserted.rows[0].target_id) } : {}) };
    }
    const current = await client.query(
      `SELECT state, target_id, updated_at, payload_digest, claim_token
         FROM entry_request_claims
        WHERE tenant_id=$1 AND user_id=$2 AND request_key=$3 AND target_type=$4
        FOR UPDATE`,
      [tenantId, userId, requestKey, input.targetType],
    );
    const row = current.rows[0];
    if (!row) throw new Error("entry_request_claim_conflict");
    if (row.state === "failed") {
      await client.query(
        `UPDATE entry_request_claims
            SET state='claimed', payload_digest=$5, target_id=COALESCE(target_id,$6), claim_token=$7, updated_at=NOW()
          WHERE tenant_id=$1 AND user_id=$2 AND request_key=$3 AND target_type=$4`,
        [tenantId, userId, requestKey, input.targetType, payloadDigest, targetId ?? null, randomUUID()],
      );
      const refreshed = await client.query(
        `SELECT claim_token, target_id FROM entry_request_claims
          WHERE tenant_id=$1 AND user_id=$2 AND request_key=$3 AND target_type=$4`,
        [tenantId, userId, requestKey, input.targetType],
      );
      return { state: "claimed", claimToken: String(refreshed.rows[0]?.claim_token ?? ""), ...(refreshed.rows[0]?.target_id ? { targetId: String(refreshed.rows[0].target_id) } : {}) };
    }
    if (String(row.payload_digest ?? "") !== payloadDigest) return { state: "payload_mismatch" };
    if (row.state === "completed" && row.target_id) return { state: "existing", targetId: String(row.target_id) };
    const stale = new Date(String(row.updated_at)).getTime() < Date.now() - 10 * 60 * 1000;
    if (stale) {
      const fenced = await client.query(
        `UPDATE entry_request_claims
            SET state='claimed', target_id=COALESCE(target_id,$5), claim_token=$6, updated_at=NOW()
          WHERE tenant_id=$1 AND user_id=$2 AND request_key=$3 AND target_type=$4 AND state='claimed'
          RETURNING claim_token, target_id`,
        [tenantId, userId, requestKey, input.targetType, targetId ?? null, randomUUID()],
      );
      if (!fenced.rows[0]) throw new Error("entry_request_claim_fence_failed");
      return { state: "claimed", claimToken: String(fenced.rows[0].claim_token), ...(fenced.rows[0].target_id ? { targetId: String(fenced.rows[0].target_id) } : {}) };
    }
    return { state: "in_progress", ...(row.target_id ? { targetId: String(row.target_id) } : {}) };
  });
}

export async function completeEntryRequest(input: {
  tenantId?: string;
  userId: string;
  targetType: EntryRequestTargetType;
  requestKey: string;
  targetId: string;
  claimToken: string;
}): Promise<boolean> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  return withTransaction(async (client) => {
    const result = await client.query(
      `UPDATE entry_request_claims
          SET state='completed', target_id=$5, updated_at=NOW()
        WHERE tenant_id=$1 AND user_id=$2 AND request_key=$3 AND target_type=$4
          AND state='claimed' AND claim_token=$6
        RETURNING target_id`,
      [tenantId, input.userId.trim(), input.requestKey.trim(), input.targetType, input.targetId, input.claimToken.trim()],
    );
    if (result.rowCount) return true;
    const existing = await client.query(
      `SELECT target_id, claim_token FROM entry_request_claims
        WHERE tenant_id=$1 AND user_id=$2 AND request_key=$3 AND target_type=$4 AND state='completed'`,
      [tenantId, input.userId.trim(), input.requestKey.trim(), input.targetType],
    );
    return String(existing.rows[0]?.target_id ?? "") === input.targetId && String(existing.rows[0]?.claim_token ?? "") === input.claimToken.trim();
  });
}

export async function releaseEntryRequest(input: {
  tenantId?: string;
  userId: string;
  targetType: EntryRequestTargetType;
  requestKey: string;
  claimToken: string;
}): Promise<boolean> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  return withTransaction(async (client) => {
    const result = await client.query(
      `UPDATE entry_request_claims
          SET state='failed', updated_at=NOW()
        WHERE tenant_id=$1 AND user_id=$2 AND request_key=$3 AND target_type=$4 AND state='claimed' AND claim_token=$5
        RETURNING tenant_id`,
      [tenantId, input.userId.trim(), input.requestKey.trim(), input.targetType, input.claimToken.trim()],
    );
    return Boolean(result.rowCount);
  });
}

function isValidImportStatusTransition(from: ImportJobStatus, to: ImportJobStatus, allowRetry: boolean): boolean {
  if (from === to) return true;
  if (allowRetry && from === "failed" && to === "queued") return true;
  if (from === "queued" && to === "failed") return true;
  if (from === "queued" && to === "processing") return true;
  if (from === "queued" && to === "mapped") return true;
  if (from === "processing" && (to === "mapped" || to === "failed" || to === "completed")) return true;
  if (from === "mapped" && (to === "queued" || to === "completed" || to === "failed")) return true;
  return false;
}

export async function listUsers(limit = 50): Promise<User[]> {
  await ensureSchema();
  const result = await getPool().query("SELECT * FROM users ORDER BY created_at ASC LIMIT $1", [limit]);
  return result.rows.map(mapUser);
}

export async function getUserById(userId: string): Promise<User | null> {
  await ensureSchema();
  const result = await getPool().query("SELECT * FROM users WHERE id = $1 LIMIT 1", [userId]);
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}

/** Read a user on an already-held transaction client; never acquires or releases another connection. */
export async function getUserByIdWithClient(input: { client: PoolClient; userId: string }): Promise<User | null> {
  const result = await input.client.query("SELECT * FROM users WHERE id = $1 LIMIT 1", [input.userId]);
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}

export async function getUserByExternalAuthSubject(subject: string): Promise<User | null> {
  await ensureSchema();
  const normalized = subject.trim();
  if (!normalized) return null;
  const result = await getPool().query("SELECT * FROM users WHERE external_auth_subject = $1 LIMIT 1", [normalized]);
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}

export async function ensureUserForExternalAuth(input: {
  subject: string;
  email?: string;
  name?: string;
}): Promise<User | null> {
  await ensureSchema();
  const subject = input.subject.trim();
  if (!subject) return null;

  const email = input.email?.trim().toLowerCase() || null;
  const name = input.name?.trim() || email || subject;

  return withTransaction(async (client) => {
    await client.query("SELECT set_config('app.broker_desk_deployment_env', $1, true)", [getTenantDeploymentEnvironment()]);
    const result = await client.query(
      `SELECT * FROM brokerdesk_private.ensure_current_external_auth_user($1, $2)`,
      [email, name],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  });
}

/**
 * Bind a Clerk identity only to an existing, valid pending invitation. The
 * restricted SQL function performs the email, expiry, tenant-status and
 * unbound-placeholder checks under one transaction; this adapter never
 * provisions an arbitrary user.
 */
export async function bindCurrentClerkIdentityToPendingInvitation(input: {
  subject: string;
  email?: string;
  name?: string;
}): Promise<User | null> {
  await ensureSchema();
  const subject = input.subject.trim();
  const email = input.email?.trim().toLowerCase();
  if (!subject || !email) return null;

  try {
    const result = await getPool().query(
      `SELECT brokerdesk_private.bind_current_clerk_identity_to_pending_invitation($1, $2, $3) AS user_id`,
      [subject, email, input.name?.trim() || null],
    );
    if (!result.rows[0]?.user_id) return null;
    return getUserByExternalAuthSubject(subject);
  } catch (error) {
    // The append-only function is intentionally not part of the currently
    // applied migration set. Until it is applied, retain the honest
    // no-binding result rather than turning an unconfigured invite path into
    // a generic page failure.
    if ((error as { code?: string })?.code === "42883") return null;
    throw error;
  }
}

export async function bindCurrentSupabaseIdentityToPendingInvitation(input: {
  subject: string;
  email?: string;
  name?: string;
}): Promise<User | null> {
  await ensureSchema();
  const subject = input.subject.trim();
  const email = input.email?.trim().toLowerCase();
  if (!subject || !email) return null;
  try {
    const result = await getPool().query(
      `SELECT brokerdesk_private.bind_current_supabase_identity_to_pending_invitation($1, $2, $3) AS user_id`,
      [subject, email, input.name?.trim() || null],
    );
    if (!result.rows[0]?.user_id) return null;
    return getUserByExternalAuthSubject(subject);
  } catch (error) {
    if ((error as { code?: string })?.code === "42883") return null;
    throw error;
  }
}

export async function suspendUserForExternalAuthSubject(subject: string): Promise<{ userId?: string; suspendedMembershipCount: number }> {
  await ensureSchema();
  const normalized = subject.trim();
  if (!normalized) return { suspendedMembershipCount: 0 };
  return withTransaction(async (client) => {
    const found = await client.query("SELECT * FROM users WHERE external_auth_subject = $1 LIMIT 1", [normalized]);
    if (!found.rows[0]) return { suspendedMembershipCount: 0 };
    const user = mapUser(found.rows[0]);
    await client.query("UPDATE users SET external_auth_subject = NULL WHERE id = $1", [user.id]);
    const suspended = await client.query(
      `UPDATE tenant_memberships
       SET status = 'suspended',
           invitation_status = 'revoked',
           updated_at = NOW()
       WHERE user_id = $1
         AND (
           status = 'active'
           OR (status = 'invited' AND invitation_status NOT IN ('revoked', 'expired') AND (invitation_expires_at IS NULL OR invitation_expires_at > NOW()))
         )
       RETURNING id`,
      [user.id],
    );
    return { userId: user.id, suspendedMembershipCount: suspended.rowCount ?? 0 };
  });
}

export async function getDefaultUser(preferredUserId?: string) {
  await ensureSchema();
  if (preferredUserId) {
    const found = await getUserById(preferredUserId);
    if (found) return found;
  }
  const result = await getPool().query("SELECT * FROM users ORDER BY created_at ASC LIMIT 1");
  const row = result.rows[0];
  return row ? mapUser(row) : null;
}

export async function getTenantById(tenantId: string): Promise<Tenant | null> {
  await ensureSchema();
  const result = await getPool().query("SELECT * FROM tenants WHERE id = $1 LIMIT 1", [tenantId]);
  return result.rows[0] ? mapTenant(result.rows[0]) : null;
}

function mapTenantAccountSummary(row: Record<string, unknown>): TenantAccountSummary {
  const tenant = mapTenant(row);
  const activeSeatCount = Number(row.active_seat_count ?? 0);
  const invitedSeatCount = Number(row.invited_seat_count ?? 0);
  const suspendedSeatCount = Number(row.suspended_seat_count ?? 0);
  const usedSeatCount = activeSeatCount + invitedSeatCount + suspendedSeatCount;
  return {
    ...tenant,
    activeSeatCount,
    invitedSeatCount,
    suspendedSeatCount,
    usedSeatCount,
    availableSeatCount: Math.max(0, tenant.purchasedSeatCount - usedSeatCount),
    ownerMembers: [],
  };
}

function mapPlatformTenantAccountFunctionRow(row: Record<string, unknown>): TenantAccountSummary {
  const tenantRecord = row.tenant_record as Record<string, unknown>;
  const summary = mapTenantAccountSummary({
    ...tenantRecord,
    active_seat_count: row.active_seat_count,
    invited_seat_count: row.invited_seat_count,
    suspended_seat_count: row.suspended_seat_count,
  });
  const ownerRecords = Array.isArray(row.owner_members) ? row.owner_members : [];
  return {
    ...summary,
    ownerMembers: ownerRecords.map((entry) => {
      const record = entry as { membership: Record<string, unknown>; user: Record<string, unknown> };
      const membership = mapTenantMembership(record.membership);
      const user = mapUser(record.user);
      return {
        ...membership,
        tenantName: summary.name,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          externalAuthSubject: user.externalAuthSubject,
          createdAt: user.createdAt,
        },
        isBoundToExternalAuth: Boolean(user.externalAuthSubject),
      };
    }),
  };
}

function mapTenantMemberJoinedRow(row: Record<string, unknown>): TenantMemberListItem {
  const membership = mapTenantMembership(row);
  return {
    ...membership,
    tenantName: row.tenant_name ? String(row.tenant_name) : undefined,
    user: {
      id: membership.userId,
      name: String(row.user_name ?? ""),
      email: String(row.user_email ?? ""),
      externalAuthSubject: row.user_external_auth_subject ? String(row.user_external_auth_subject) : undefined,
      createdAt: toDate(row.user_created_at) ?? new Date(),
    },
  };
}

function parseJsonArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mapPlatformDirectoryRow(row: Record<string, unknown>): DirectoryRecord {
  const members = parseJsonArray(row.members).map((value) => {
    const member = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
    return {
      id: String(member.id ?? ""),
      name: String(member.name ?? ""),
      email: String(member.email ?? ""),
      role: String(member.role ?? ""),
      status: String(member.status ?? "suspended") as DirectoryMember["status"],
      invitationStatus: String(member.invitationStatus ?? "not_sent") as DirectoryMember["invitationStatus"],
      invitationDeliveryState: normalizeInvitationDeliveryState(member.invitationDeliveryState, {
        invitationStatus: String(member.invitationStatus ?? "not_sent") as DirectoryMember["invitationStatus"],
      }),
      isBoundToExternalAuth: member.isBoundToExternalAuth === true,
      invitationExpiresAt: member.invitationExpiresAt ? String(member.invitationExpiresAt) : null,
      lastLoginAt: member.lastLoginAt ? String(member.lastLoginAt) : null,
    };
  });
  const history = parseJsonArray(row.history).map((value) => {
    const entry = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
    return {
      at: String(entry.at ?? ""),
      action: String(entry.action ?? ""),
      ...(entry.status ? { status: String(entry.status) as TenantStatus } : {}),
      ...(entry.seats != null ? { seats: String(entry.seats) } : {}),
      ...(entry.end != null ? { end: String(entry.end) } : {}),
    };
  });
  return {
    id: String(row.id),
    customerKind: String(row.customer_kind ?? "unclassified") as CustomerKind,
    operationsNote: String(row.operations_note ?? ""),
    updatedAt: (toDate(row.updated_at) ?? new Date(0)).toISOString(),
    kind: String(row.customer_kind ?? "unclassified") as CustomerKind,
    note: String(row.operations_note ?? ""),
    members,
    history,
  };
}

function mapTenantInvitationDeliveryContext(row: Record<string, unknown>): TenantInvitationDeliveryContext {
  const tenant = mapTenant(row.tenant_record as Record<string, unknown>);
  const record = row.member_record as { membership: Record<string, unknown>; user: Record<string, unknown>; delivery_blocked?: unknown };
  const membership = mapTenantMembership(record.membership);
  const user = mapUser(record.user);
  const deliveryMarker = record.delivery_blocked === "sending" || record.delivery_blocked === "unknown"
    ? record.delivery_blocked
    : undefined;
  const invitationDeliveryBlocked = Object.prototype.hasOwnProperty.call(record, "delivery_blocked")
    ? deliveryMarker
    : membership.invitationDeliveryState === "sending" || membership.invitationDeliveryState === "unknown"
      ? membership.invitationDeliveryState
      : undefined;
  const member: TenantMemberListItem = {
    ...membership,
    tenantName: tenant.name,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      externalAuthSubject: user.externalAuthSubject,
      createdAt: user.createdAt,
    },
  };
  return {
    ...member,
    tenant,
    member,
    invitationDeliveryBlocked,
  };
}

export async function listPlatformDirectory(actorId: string): Promise<DirectoryRecord[]> {
  await ensureSchema();
  const result = await getPool().query<DirectoryRecord>(
    "SELECT organization_id AS id, customer_kind, operations_note, updated_at, members, history FROM brokerdesk_private.account_directory() WHERE brokerdesk_private.current_user_id()=$1 ORDER BY updated_at DESC, organization_id",
    [actorId],
  );
  return result.rows.map(mapPlatformDirectoryRow);
}

async function writeAccountProfile(client: PoolClient, id: string, data: OperationsInput, expected?: string) {
  await client.query("SELECT brokerdesk_private.save_account_operations($1,$2,$3,$4)",
    [id, data.customerKind, data.operationsNote, expected ?? data.expectedUpdatedAt]);
}

export async function listPlatformTenantAccounts(): Promise<TenantAccountSummary[]> {
  await ensureSchema();
  const result = await getPool().query(
    "SELECT * FROM brokerdesk_private.list_platform_tenant_accounts()",
  );
  return result.rows.map(mapPlatformTenantAccountFunctionRow);
}

export async function getCalendarModuleState(tenantId: string): Promise<CalendarModuleState | null> {
  await ensureSchema();
  const result = await getPool().query(
    "SELECT * FROM brokerdesk_private.get_calendar_module_state($1)",
    [tenantId.trim()],
  );
  return result.rows[0] ? mapCalendarModuleState(result.rows[0]) : null;
}

export async function getCalendarModuleDisableSummary(tenantId: string): Promise<CalendarModuleDisableSummary | null> {
  await ensureSchema();
  const result = await getPool().query(
    "SELECT * FROM brokerdesk_private.get_calendar_module_disable_summary($1)",
    [tenantId.trim()],
  );
  return result.rows[0] ? mapCalendarModuleDisableSummary(result.rows[0]) : null;
}

export async function setCalendarModuleState(input: SetCalendarModuleStateInput): Promise<SetCalendarModuleStateResult | null> {
  await ensureSchema();
  if (!input.tenantId.trim() || !input.actorUserId.trim() || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1 || !["enable", "disable"].includes(input.action)) {
    throw new Error("calendar_module_invalid");
  }
  return withTransaction(async (client) => {
    const result = await client.query(
      `SELECT *
       FROM brokerdesk_private.set_calendar_module_state($1, $2, $3, $4)`,
      [input.tenantId.trim(), input.action, input.expectedVersion, input.actorUserId.trim()],
    );
    if (!result.rows[0]) return null;
    const row = result.rows[0] as Record<string, unknown>;
    const state = mapCalendarModuleState(row);
    const hasSummary = row.active_appointment_count != null
      || row.pending_result_count != null
      || row.scheduled_reminder_count != null;
    return {
      ok: true,
      state,
      ...(hasSummary ? { summary: mapCalendarModuleDisableSummary(row) } : {}),
    };
  });
}

function slugifyTenantName(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || `tenant-${Date.now().toString(36)}`;
}

function createClosedBetaTechnicalSlug(): string {
  return `closed-beta-${randomUUID()}`;
}

export async function createTenantAccount(input: {
  name: string;
  slug?: string;
  accountType: Tenant["accountType"];
  status?: TenantStatus;
  purchasedSeatCount: number;
  serviceStartAt?: string;
  serviceEndAt?: string;
  actorUserId: string;
  ownerName: string;
  ownerEmail: string;
  operations?: OperationsInput;
}): Promise<TenantAccountSummary> {
  await ensureSchema();
  const name = input.name.trim();
  const ownerEmail = input.ownerEmail.trim().toLowerCase();
  const actorUserId = input.actorUserId.trim();
  if (!name) throw new Error("tenant name is required");
  if (!ownerEmail) throw new Error("owner email is required");
  if (!actorUserId) throw new Error("tenant creation actor is required");

  const dates = validateTenantServicePeriod(input);
  return withTransaction(async (client) => {
    const result = await client.query(
      `SELECT *
       FROM brokerdesk_private.create_platform_tenant_account(
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10
       )`,
      [
        actorUserId,
        name,
        slugifyTenantName(input.slug || name),
        input.accountType,
        input.status ?? "trial",
        normalizePurchasedSeatCount(input.purchasedSeatCount),
        dates.serviceStartAt ?? null,
        dates.serviceEndAt ?? null,
        input.ownerName.trim() || ownerEmail,
        ownerEmail,
      ],
    );
    if (!result.rows[0]) throw new Error("platform tenant account creation returned no account");
    const account = mapPlatformTenantAccountFunctionRow(result.rows[0]);
    if (input.operations) await writeAccountProfile(client, account.id, input.operations, account.updatedAt.toISOString());
    return account;
  });
}

/**
 * Closed-beta provisioning delegates the transaction-local email lock and
 * global duplicate check to a restricted SECURITY DEFINER function. Direct
 * users-table reads are intentionally avoided because runtime RLS only exposes
 * the current tenant; the migration is a release dependency for this path.
 */
export async function createClosedBetaTenantAccount(input: {
  name: string;
  accountType: Tenant["accountType"];
  status?: TenantStatus;
  purchasedSeatCount: number;
  serviceStartAt?: string;
  serviceEndAt?: string;
  actorUserId: string;
  ownerName: string;
  ownerEmail: string;
}): Promise<TenantAccountSummary> {
  await ensureSchema();
  const name = input.name.trim();
  const ownerEmail = input.ownerEmail.trim().toLowerCase();
  const actorUserId = input.actorUserId.trim();
  if (!name) throw new Error("tenant name is required");
  if (!ownerEmail) throw new Error("owner email is required");
  if (!actorUserId) throw new Error("tenant creation actor is required");

  const dates = validateTenantServicePeriod(input);
  return withTransaction(async (client) => {
    const result = await client.query(
      `SELECT *
       FROM brokerdesk_private.create_closed_beta_tenant_account(
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10
       )`,
      [
        actorUserId,
        name,
        createClosedBetaTechnicalSlug(),
        input.accountType,
        input.status ?? "trial",
        normalizePurchasedSeatCount(input.purchasedSeatCount),
        dates.serviceStartAt ?? null,
        dates.serviceEndAt ?? null,
        input.ownerName.trim() || ownerEmail,
        ownerEmail,
      ],
    );
    if (!result.rows[0]) throw new Error("platform tenant account creation returned no account");
    return mapPlatformTenantAccountFunctionRow(result.rows[0]);
  });
}

type ClosedBetaDemoDbState = {
  clientIds: string[];
  propertyIds: string[];
  caseIds: string[];
  taskIds: string[];
  followUpIds: string[];
  counts: ClosedBetaDemoResult["counts"];
  allPresent: boolean;
  partial: boolean;
};

async function assertClosedBetaDemoActor(client: PoolClient, tenantId: string, userId: string): Promise<void> {
  if (!tenantId) throw new Error("closed_beta_demo_tenant_required");
  if (!userId) throw new Error("closed_beta_demo_actor_required");
  const result = await client.query(
    `SELECT tenants.*
     FROM public.tenants
     INNER JOIN public.tenant_memberships
       ON tenant_memberships.tenant_id = tenants.id
      AND tenant_memberships.user_id = $2
      AND tenant_memberships.status = 'active'
      AND tenant_memberships.role = 'tenant_owner'
      AND tenant_memberships.capability = 'company_owner'
     WHERE tenants.id = $1
       AND EXISTS (
         SELECT 1
         FROM public.audit_logs
         WHERE audit_logs.tenant_id = tenants.id
           AND audit_logs.action = 'tenant_account_created'
           AND audit_logs.context_json->>'flow' = 'closed_beta'
       )
     LIMIT 1`,
    [tenantId, userId],
  );
  if (!result.rows[0]) throw new Error("closed_beta_demo_owner_required");
  const tenant = mapTenant(result.rows[0]);
  if (!isTenantServiceOperational(deriveTenantServiceState(tenant))) {
    throw new Error("closed_beta_demo_tenant_not_operational");
  }
}

async function readClosedBetaDemoState(
  client: PoolClient,
  tenantId: string,
  fixture: ClosedBetaDemoFixture,
): Promise<ClosedBetaDemoDbState> {
  const clientIds = fixture.clients.map((item) => item.id);
  const propertyIds = fixture.properties.map((item) => item.id);
  const caseIds = fixture.cases.map((item) => item.id);
  const taskIds = fixture.tasks.map((item) => item.id);
  const followUpIds = fixture.followUps.map((item) => item.id);
  const [clients, properties, cases, tasks, followUps, markedCases] = await Promise.all([
    client.query("SELECT id FROM public.clients WHERE tenant_id = $1 AND id = ANY($2::text[])", [tenantId, clientIds]),
    client.query("SELECT id FROM public.properties WHERE tenant_id = $1 AND id = ANY($2::text[])", [tenantId, propertyIds]),
    client.query("SELECT id FROM public.brokerage_cases WHERE tenant_id = $1 AND id = ANY($2::text[])", [tenantId, caseIds]),
    client.query("SELECT id FROM public.tasks WHERE tenant_id = $1 AND id = ANY($2::text[])", [tenantId, taskIds]),
    client.query("SELECT id FROM public.follow_ups WHERE tenant_id = $1 AND id = ANY($2::text[])", [tenantId, followUpIds]),
    client.query(
      "SELECT id FROM public.brokerage_cases WHERE tenant_id = $1 AND confirmed_data_json->>'closedBetaFixtureMarker' = $2",
      [tenantId, fixture.marker],
    ),
  ]);
  const counts = {
    clients: clients.rowCount ?? clients.rows.length,
    properties: properties.rowCount ?? properties.rows.length,
    cases: cases.rowCount ?? cases.rows.length,
    tasks: tasks.rowCount ?? tasks.rows.length,
    followUps: followUps.rowCount ?? followUps.rows.length,
  };
  const actualCount = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const expectedCount = fixture.clients.length + fixture.properties.length + fixture.cases.length + fixture.tasks.length + fixture.followUps.length;
  const markedCaseIds = new Set(markedCases.rows.map((row) => String(row.id)));
  const expectedCaseIds = new Set(caseIds);
  const allPresent = actualCount === expectedCount
    && counts.clients === fixture.clients.length
    && counts.properties === fixture.properties.length
    && counts.cases === fixture.cases.length
    && counts.tasks === fixture.tasks.length
    && counts.followUps === fixture.followUps.length
    && markedCaseIds.size === fixture.cases.length
    && [...markedCaseIds].every((id) => expectedCaseIds.has(id));
  return {
    clientIds,
    propertyIds,
    caseIds,
    taskIds,
    followUpIds,
    counts,
    allPresent,
    partial: actualCount > 0 || markedCaseIds.size > 0,
  };
}

function closedBetaDemoCounts(fixture: ClosedBetaDemoFixture): ClosedBetaDemoResult["counts"] {
  return {
    clients: fixture.clients.length,
    properties: fixture.properties.length,
    cases: fixture.cases.length,
    tasks: fixture.tasks.length,
    followUps: fixture.followUps.length,
  };
}

export async function seedClosedBetaDemoData(input: {
  tenantId: string;
  userId: string;
}): Promise<ClosedBetaDemoResult> {
  await ensureSchema();
  const tenantId = input.tenantId.trim();
  const userId = input.userId.trim();
  return withTransaction(async (client) => {
    const tenantExists = await client.query("SELECT 1 FROM public.tenants WHERE id = $1 LIMIT 1", [tenantId]);
    if (!tenantExists.rows[0]) throw new Error("closed_beta_demo_tenant_required");
    const closedBetaMarker = await client.query(
      `SELECT 1 FROM public.audit_logs
       WHERE tenant_id = $1 AND action = 'tenant_account_created' AND context_json->>'flow' = 'closed_beta'
       LIMIT 1`,
      [tenantId],
    );
    if (!closedBetaMarker.rows[0]) {
      return {
        tenantId,
        marker: "",
        status: "skipped",
        counts: { clients: 0, properties: 0, cases: 0, tasks: 0, followUps: 0 },
      };
    }
    try {
      await assertClosedBetaDemoActor(client, tenantId, userId);
      // Serialize one tenant's deterministic fixture claim. The lock is
      // transaction-scoped, so a failed or unknown transaction releases it and
      // a later first-login request can retry after the database has rolled back.
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`closed_beta_demo:${CLOSED_BETA_DEMO_FIXTURE_VERSION}:${tenantId}`],
      );
      const fixture = buildClosedBetaDemoFixture(tenantId);
      const state = await readClosedBetaDemoState(client, tenantId, fixture);
      if (state.allPresent) {
        return { tenantId, marker: fixture.marker, status: "already_initialized", counts: state.counts };
      }
      if (state.partial) throw new Error("closed_beta_demo_partial_state");
      const consumedMarker = await client.query(
        `SELECT 1
           FROM public.audit_logs
          WHERE tenant_id = $1
            AND action = 'closed_beta_demo_seeded'
            AND target_type = 'tenant'
            AND target_id = $1
            AND context_json->>'version' = $2
            AND context_json->>'marker' = $3
          LIMIT 1`,
        [tenantId, CLOSED_BETA_DEMO_FIXTURE_VERSION, fixture.marker],
      );
      if (consumedMarker.rows[0]) {
        return { tenantId, marker: fixture.marker, status: "already_initialized", counts: state.counts };
      }

      for (const item of fixture.clients) {
      await client.query(
        `INSERT INTO public.clients (
          id, tenant_id, name, phone, line_id, email, budget_min, budget_max, budget_type, preferred_area,
          first_choice_area, second_choice_area, purpose, loan_pre_approval_status, desired_move_in_period,
          stage, temperature, brokerage_contract_type, brokerage_contract_signed_at, brokerage_contract_expires_at,
          important_matters_explained_at, contract_document_delivered_at, personal_info_consent_at, aml_check_status,
          next_follow_up_at, notes, owner_user_id, created_by_user_id, current_owner_user_id,
          visibility_scope, owner_resolution_status
        ) VALUES ($1,$2,$3,$4,NULL,NULL,$5,$6,$7,$8,$8,NULL,$9,$10,NULL,$11,$12,$13,NULL,NULL,NULL,NULL,NULL,$14,NULL,$15,$16,$16,$16,$17,'resolved')`,
        [
          item.id,
          tenantId,
          item.name,
          item.phone,
          item.budgetMin,
          item.budgetMax,
          item.budgetType,
          item.preferredArea,
          item.purpose,
          item.loanPreApprovalStatus,
          item.stage,
          item.temperature,
          item.brokerageContractType,
          item.amlCheckStatus,
          item.notes,
          userId,
          "private",
        ],
      );
    }
      for (const item of fixture.properties) {
      await client.query(
        `INSERT INTO public.properties (
          id, tenant_id, name, area, address, listing_price, size_sqm, management_fee, repair_fee, notes,
          created_by_user_id, current_owner_user_id, visibility_scope, owner_resolution_status
        ) VALUES ($1,$2,$3,$4,$5,$6,NULL,NULL,NULL,$7,$8,$8,$9,'resolved')`,
        [item.id, tenantId, item.name, item.area, item.address, item.listingPrice, item.notes, userId, "private"],
      );
    }
      for (const item of fixture.cases) {
      await client.query(
        `INSERT INTO public.brokerage_cases (
          id, tenant_id, user_id, case_type, case_title, primary_property_id, status,
          confirmed_data_json, source_import_job_ids, created_by_user_id, current_owner_user_id,
          visibility_scope, owner_resolution_status
        ) VALUES ($1,$2,$3,'unit_sale',$4,$5,$6,$7::jsonb,ARRAY[]::text[],$3,$3,$8,'resolved')`,
        [
          item.id,
          tenantId,
          userId,
          item.caseTitle,
          fixture.properties[item.propertyIndex].id,
          item.status,
          JSON.stringify(item.confirmedDataJson),
          "private",
        ],
      );
    }
      for (const item of fixture.tasks) {
      await client.query(
        `INSERT INTO public.tasks (id, tenant_id, client_id, title, due_at, status, created_by_id)
         VALUES ($1,$2,$3,$4,NULL,'pending',$5)`,
        [item.id, tenantId, fixture.clients[item.clientIndex].id, item.title, userId],
      );
    }
      for (const item of fixture.followUps) {
      await client.query(
        `INSERT INTO public.follow_ups (id, tenant_id, client_id, type, content, next_action, next_follow_up_at, created_by_id)
         VALUES ($1,$2,$3,'note',$4,$5,NULL,$6)`,
        [item.id, tenantId, fixture.clients[item.clientIndex].id, item.content, item.nextAction, userId],
      );
    }
      await client.query(
      `INSERT INTO public.audit_logs (id, tenant_id, user_id, actor_id, action, target_type, target_id, message, context_json)
       VALUES ($1,$2,$3,$3,'closed_beta_demo_seeded','tenant',$2,$4,$5::jsonb)`,
      [
        genId("audit"),
        tenantId,
        userId,
        `${CLOSED_BETA_DEMO_LABEL}初回合成データを初期化しました。`,
        JSON.stringify({ marker: fixture.marker, version: CLOSED_BETA_DEMO_FIXTURE_VERSION, counts: closedBetaDemoCounts(fixture) }),
      ],
    );
      return { tenantId, marker: fixture.marker, status: "seeded", counts: closedBetaDemoCounts(fixture) };
    } catch (error) {
      throw new ClosedBetaDemoSeedError(error);
    }
  });
}

export async function updateTenantAccountLifecycle(input: {
  tenantId: string;
  status?: TenantStatus;
  purchasedSeatCount?: number;
  serviceStartAt?: string;
  serviceEndAt?: string;
  actorUserId: string;
  operations?: OperationsInput;
}): Promise<TenantAccountSummary | null> {
  await ensureSchema();
  const dates = validateTenantServicePeriod(input);
  return withTransaction(async (client) => {
    if (input.operations) await writeAccountProfile(client, input.tenantId, input.operations);
    const result = await client.query(
      `SELECT *
       FROM brokerdesk_private.update_platform_tenant_account($1, $2, $3, $4, $5, $6)`,
      [
        input.actorUserId.trim(),
        input.tenantId,
        input.status ?? null,
        input.purchasedSeatCount == null ? null : normalizePurchasedSeatCount(input.purchasedSeatCount),
        dates.serviceStartAt ?? null,
        dates.serviceEndAt ?? null,
      ],
    );
    return result.rows[0] ? mapPlatformTenantAccountFunctionRow(result.rows[0]) : null;
  });
}

/** Creates a company for the already-authenticated local user. */
export async function createTenantAccountForUser(input: {
  userId: string;
  name: string;
  slug?: string;
  accountType?: Tenant["accountType"];
  idempotencyKey: string;
}): Promise<{ tenant: Tenant; membership: TenantMembership }> {
  await ensureSchema();
  const name = input.name.trim();
  if (!name) throw new Error("tenant name is required");
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey) throw new Error("tenant idempotency key is required");

  return withTransaction(async (client) => {
    await client.query(
      "SELECT set_config('app.broker_desk_deployment_env', $1, true)",
      [getTenantDeploymentEnvironment()],
    );
    const bootstrapResult = await client.query(
      `SELECT *
       FROM brokerdesk_private.create_tenant_for_current_user($1, $2, $3)`,
      [name, input.accountType ?? "company", idempotencyKey],
    );
    const bootstrap = bootstrapResult.rows[0] as Record<string, unknown> | undefined;
    if (!bootstrap) throw new Error("tenant bootstrap returned no membership");

    const tenantResult = await client.query("SELECT * FROM tenants WHERE id = $1 LIMIT 1", [bootstrap.tenant_id]);
    if (!tenantResult.rows[0]) throw new Error("tenant bootstrap could not load tenant");
    const membershipResult = await client.query(
      `SELECT * FROM tenant_memberships
       WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
      [bootstrap.membership_id, bootstrap.tenant_id],
    );
    if (!membershipResult.rows[0]) throw new Error("tenant bootstrap could not load membership");

    return {
      tenant: mapTenant(tenantResult.rows[0]),
      membership: mapTenantMembership(membershipResult.rows[0]),
    };
  });
}

export async function listTenantMemberships(userId: string): Promise<TenantMembership[]> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT membership_record AS membership
     FROM brokerdesk_private.list_tenant_session_lookups_for_current_user()
     WHERE membership_record->>'user_id' = $1
     ORDER BY (membership_record->>'created_at')::timestamptz ASC`,
    [userId],
  );
  return result.rows.map((row) => mapTenantMembership(row.membership as Record<string, unknown>));
}

export async function listPendingTenantInvitations(userId: string): Promise<TenantMemberListItem[]> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT * FROM brokerdesk_private.list_pending_tenant_invitations_for_current_user()`,
  );
  return result.rows.filter((row) => String(row.user_id) === userId).map(mapTenantMemberJoinedRow);
}

export async function acceptTenantInvitation(input: {
  userId: string;
  tenantId: string;
  membershipId: string;
  invitationToken: string;
}): Promise<TenantMemberListItem | null> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT
       accepted_memberships.*,
       invited_user.name AS user_name,
       invited_user.email AS user_email,
       invited_user.external_auth_subject AS user_external_auth_subject,
       invited_user.created_at AS user_created_at
     FROM brokerdesk_private.accept_tenant_invitation($1, $2, $3, $4) AS accepted_memberships
     INNER JOIN public.users AS invited_user ON invited_user.id = accepted_memberships.user_id`,
    [input.tenantId, input.membershipId, input.userId, input.invitationToken.trim()],
  );
  return result.rows[0] ? mapTenantMemberJoinedRow(result.rows[0]) : null;
}

export const listTenantSessionLookupsByExternalAuthSubject = cache(async function listTenantSessionLookupsByExternalAuthSubject(
  subject: string,
): Promise<TenantSessionLookup[]> {
  const normalized = subject.trim();
  if (!normalized) return [];

  // Keep the identity binding at this adapter boundary as well as in the
  // repository proxy. This prevents a cached or direct caller from relying on
  // an ambient scope that was established by a different request path.
  return withPostgresAuthContext(normalized, async () => {
    await ensureSchema();

    // The navigation shell and the route both need this triplet. The restricted
    // function also preserves suspended/removed membership states for the
    // current identity without exposing another user's tenant rows.
    const result = await getPool().query(
      `SELECT user_record AS user, membership_record AS membership, tenant_record AS tenant
       FROM brokerdesk_private.list_tenant_session_lookups_for_current_user()
       ORDER BY (membership_record->>'created_at')::timestamptz ASC`,
    );
    return result.rows.map((row) => ({
      user: mapUser(row.user as Record<string, unknown>),
      membership: mapTenantMembership(row.membership as Record<string, unknown>),
      tenant: mapTenant(row.tenant as Record<string, unknown>),
    }));
  });
});

export async function getTenantMembership(input: { userId: string; tenantId: string }): Promise<TenantMembership | null> {
  await ensureSchema();
  const result = await getPool().query(
    "SELECT * FROM tenant_memberships WHERE user_id = $1 AND tenant_id = $2 LIMIT 1",
    [input.userId, input.tenantId],
  );
  return result.rows[0] ? mapTenantMembership(result.rows[0]) : null;
}

/** Read membership on an already-held transaction client; tenant scope stays explicit in SQL. */
export async function getTenantMembershipWithClient(input: { client: PoolClient; userId: string; tenantId: string }): Promise<TenantMembership | null> {
  const result = await input.client.query(
    "SELECT * FROM tenant_memberships WHERE user_id = $1 AND tenant_id = $2 LIMIT 1",
    [input.userId, input.tenantId],
  );
  return result.rows[0] ? mapTenantMembership(result.rows[0]) : null;
}

export async function listTenantsForUser(userId: string): Promise<Tenant[]> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT tenants.*
     FROM tenants
     JOIN tenant_memberships ON tenant_memberships.tenant_id = tenants.id
     WHERE tenant_memberships.user_id = $1
       AND tenant_memberships.status = 'active'
       AND tenants.status IN ('trial', 'active')
     ORDER BY tenants.created_at ASC`,
    [userId],
  );
  return result.rows.map(mapTenant);
}

export async function listTenantMembers(tenantId: string): Promise<TenantMemberListItem[]> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const result = await getPool().query(
    `SELECT member_record AS member
     FROM brokerdesk_private.list_tenant_members_for_current_tenant($1)`,
    [scopeTenantId],
  );
  return result.rows.map((row) => mapTenantMemberJoinedRow(row.member as Record<string, unknown>));
}

export async function getTenantMemberById(input: {
  tenantId?: string;
  membershipId: string;
}): Promise<TenantMemberListItem | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `SELECT
       tenant_memberships.*,
       users.name AS user_name,
       users.email AS user_email,
       users.external_auth_subject AS user_external_auth_subject,
       users.created_at AS user_created_at
     FROM tenant_memberships
     JOIN users ON users.id = tenant_memberships.user_id
     WHERE tenant_memberships.id = $1
       AND tenant_memberships.tenant_id = $2
     LIMIT 1`,
    [input.membershipId, scopeTenantId],
  );
  return result.rows[0] ? mapTenantMemberJoinedRow(result.rows[0]) : null;
}

export async function updateTenantMemberInvitation(input: {
  tenantId?: string;
  membershipId: string;
  actorUserId?: string;
  memberContext: TenantMemberListItem;
  invitationProvider: TenantMembership["invitationProvider"];
  invitationStatus: TenantMembership["invitationStatus"];
  providerInvitationId?: string;
  invitationUrl?: string;
  invitationError?: string;
  sentAt?: Date;
  acceptedAt?: Date;
  expiresAt?: Date;
}): Promise<TenantMemberListItem | null> {
  const allowedProviders: readonly string[] = ["none", "manual", "clerk", "supabase"];
  const allowedStatuses: readonly string[] = ["pending", "failed", "not_sent", "revoked", "expired"];
  if (!allowedProviders.includes(input.invitationProvider) || !allowedStatuses.includes(input.invitationStatus)) {
    throw new Error("unsupported invitation delivery state");
  }
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const actorUserId = await getAuthenticatedInvitationActorId(input.actorUserId);
  const result = await getPool().query(
    `SELECT * FROM brokerdesk_private.record_tenant_invitation_delivery(
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
     )`,
    [
      scopeTenantId,
      input.membershipId,
      actorUserId,
      input.invitationProvider,
      input.invitationStatus,
      input.providerInvitationId ?? null,
      input.invitationUrl ?? null,
      input.invitationError ?? null,
      input.sentAt ?? null,
      input.acceptedAt ?? null,
      input.expiresAt ?? null,
    ],
  );
  if (!result.rows[0]) return null;
  const membership = mapTenantMembership(result.rows[0]);
  return { ...input.memberContext, ...membership, user: input.memberContext.user };
}

export async function refreshTenantMemberInvitation(input: {
  tenantId?: string;
  membershipId: string;
  invitedByUserId?: string;
}): Promise<TenantInvitationDeliveryContext | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const actorUserId = await getAuthenticatedInvitationActorId(input.invitedByUserId);
  const result = await getPool().query(
    `SELECT * FROM brokerdesk_private.prepare_tenant_invitation_delivery($1, $2, $3, $4)`,
    [scopeTenantId, input.membershipId, actorUserId, actorUserId],
  );
  if (!result.rows[0]) return null;
  return mapTenantInvitationDeliveryContext(result.rows[0]);
}

export async function inviteTenantMember(input: {
  tenantId?: string;
  name: string;
  email: string;
  role: TenantRole;
  status?: TenantMembershipStatus;
  capability?: TenantCapabilityPreset;
  invitedByUserId?: string;
}): Promise<TenantMemberListItem> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim() || email;
  if (!email) throw new Error("member email is required");
  if ((input.status ?? "invited") !== "invited") {
    throw new Error("PostgreSQL invitations must start in invited state");
  }
  const capability = input.capability ?? "ordinary_member";
  const canonicalPair = (input.role === "tenant_owner" && capability === "company_owner")
    || (input.role === "manager" && capability === "company_form_admin")
    || (input.role === "broker" && capability === "ordinary_member");
  if (!canonicalPair) throw new Error("company capability and legacy role do not match");
  const actorUserId = await getAuthenticatedInvitationActorId(input.invitedByUserId);

  return withTransaction(async (client) => {
    const userResult = await client.query(
      `SELECT * FROM brokerdesk_private.create_tenant_invitation($1, $2, $3, $4, $5, $6)`,
      [scopeTenantId, actorUserId, email, name, input.role, capability],
    );
    if (!userResult.rows[0]) throw new Error("invited user bootstrap returned no user");
    const row = userResult.rows[0] as Record<string, unknown>;
    const membership = mapTenantMembership({
      id: row.membership_id,
      tenant_id: row.tenant_id,
      user_id: row.user_id,
      role: row.role,
      capability: row.capability,
      status: row.status,
      invitation_provider: row.invitation_provider,
      invitation_status: row.invitation_status,
      invitation_accepted_at: row.invitation_accepted_at,
      invited_email: row.invited_email,
      invited_by_user_id: row.invited_by_user_id,
      invitation_expires_at: row.invitation_expires_at,
      invitation_token: row.invitation_token,
      created_at: row.created_at,
      updated_at: row.updated_at,
    });
    return {
      ...membership,
      user: {
        id: String(row.user_id),
        name: String(row.user_name),
        email: String(row.user_email),
        externalAuthSubject: row.user_external_auth_subject ? String(row.user_external_auth_subject) : undefined,
        createdAt: toDate(row.user_created_at) ?? new Date(),
      },
    };
  });
}

export async function updateTenantMemberRole(input: {
  tenantId?: string;
  membershipId: string;
  role: TenantRole;
  capability?: TenantCapabilityPreset;
  actorUserId?: string;
}): Promise<TenantMemberListItem | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const actorUserId = input.actorUserId?.trim();
  if (!actorUserId || !input.capability) throw new Error("member capability actor and preset are required");
  const result = await getPool().query(
    `SELECT * FROM brokerdesk_private.update_tenant_member_capability($1, $2, $3, $4, $5)`,
    [scopeTenantId, input.membershipId, actorUserId, input.role, input.capability],
  );
  const membership = result.rows[0] ? mapTenantMembership(result.rows[0]) : null;
  if (!membership) return null;
  const user = await getUserById(membership.userId);
  if (!user) return null;
  return {
    ...membership,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      externalAuthSubject: user.externalAuthSubject,
      createdAt: user.createdAt,
    },
  };
}

export async function updateTenantMemberStatus(input: {
  tenantId?: string;
  membershipId: string;
  status: TenantMembershipStatus;
  actorUserId?: string;
}): Promise<TenantMemberListItem | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const actorUserId = input.actorUserId?.trim();
  if (!actorUserId) throw new Error("member status actor is required");
  // Read the target through the restricted owner-authorized member-list
  // function before changing its status. A normal users-table read after the
  // update would be filtered by RLS for suspended/removed members and could
  // incorrectly turn a committed update into a null result.
  const existingMember = (await listTenantMembers(scopeTenantId)).find((member) => member.id === input.membershipId);
  if (!existingMember) return null;
  if (existingMember.status === "removed" && (input.status === "active" || input.status === "suspended")) {
    throw new Error("removed membership requires a new invitation");
  }
  if (existingMember.status === "invited" && (input.status === "active" || input.status === "suspended")) {
    throw new Error("invited membership requires explicit token acceptance");
  }
  if (((existingMember.status === "active" && input.status === "suspended")
      || (existingMember.status === "suspended" && input.status === "active"))
      && existingMember.invitationStatus !== "accepted") {
    throw new Error("only accepted members can be suspended or reactivated");
  }

  return withTransaction(async (client) => {
    const result = await client.query(
      `SELECT * FROM brokerdesk_private.update_tenant_member_status($1, $2, $3, $4)`,
      [scopeTenantId, input.membershipId, actorUserId, input.status],
    );
    const membership = result.rows[0] ? mapTenantMembership(result.rows[0]) : null;
    if (!membership) return null;
    return {
      ...membership,
      user: existingMember.user,
    };
  });
}

export async function listCaseWorkbenchFieldRules(userId: string, tenantId?: string): Promise<CaseWorkbenchFieldRule[]> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const result = await getPool().query(
    `SELECT *
     FROM case_workbench_field_rules
     WHERE user_id = $1 AND tenant_id = $2
     ORDER BY field_key ASC`,
    [userId, scopeTenantId],
  );
  return result.rows.map(mapCaseWorkbenchFieldRule);
}

export async function updateCaseWorkbenchFieldRules(
  userId: string,
  input: CaseWorkbenchFieldRuleInput[],
  tenantId?: string,
): Promise<CaseWorkbenchFieldRule[]> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  await withTransaction(async (client) => {
    for (const rule of input) {
      await client.query(
        `INSERT INTO case_workbench_field_rules (
          id, tenant_id, user_id, field_key, requirement, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, NOW()
        )
        ON CONFLICT (tenant_id, user_id, field_key)
        DO UPDATE SET requirement = EXCLUDED.requirement, updated_at = NOW()`,
        [genId("casefieldrule"), scopeTenantId, userId, rule.fieldKey, rule.requirement],
      );
    }
  });
  return listCaseWorkbenchFieldRules(userId, scopeTenantId);
}

export async function getOutputTemplateSettings(userId: string, tenantId?: string): Promise<OutputTemplateSettings> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const db = getPool();
  const existingRes = await db.query(
    "SELECT * FROM output_template_settings WHERE user_id = $1 AND tenant_id = $2 LIMIT 1",
    [userId, scopeTenantId]
  );
  if (existingRes.rows[0]) {
    return mapOutputTemplateSettings(existingRes.rows[0]);
  }

  const defaults = getDefaultOutputTemplateSettings(userId, scopeTenantId);
  const insertedRes = await db.query(
    `INSERT INTO output_template_settings (
      id, tenant_id, user_id, company_name, department, representative, license_number, postal_address, phone, email,
      proposal_title, estimate_sheet_title, funding_plan_title, assumption_memo_title,
      document_classification, disclaimer_line1, disclaimer_line2, disclaimer_line3,
      show_approval_section, show_legal_status_digest, show_outstanding_balance_table, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
      $11,$12,$13,$14,
      $15,$16,$17,$18,
      $19,$20,$21,$22
    )
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET updated_at = output_template_settings.updated_at
    RETURNING *`,
    [
      defaults.id,
      scopeTenantId,
      defaults.userId,
      defaults.companyName,
      defaults.department,
      defaults.representative,
      defaults.licenseNumber,
      defaults.postalAddress,
      defaults.phone,
      defaults.email,
      defaults.proposalTitle,
      defaults.estimateSheetTitle,
      defaults.fundingPlanTitle,
      defaults.assumptionMemoTitle,
      defaults.documentClassification,
      defaults.disclaimerLine1,
      defaults.disclaimerLine2,
      defaults.disclaimerLine3,
      defaults.showApprovalSection,
      defaults.showLegalStatusDigest,
      defaults.showOutstandingBalanceTable,
      defaults.updatedAt,
    ]
  );
  return mapOutputTemplateSettings(insertedRes.rows[0]);
}

export async function updateOutputTemplateSettings(
  userId: string,
  input: OutputTemplateSettingsInput,
  tenantId?: string,
): Promise<OutputTemplateSettings> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const current = await getOutputTemplateSettings(userId, scopeTenantId);
  const result = await getPool().query(
    `UPDATE output_template_settings
     SET
      company_name = $2,
      department = $3,
      representative = $4,
      license_number = $5,
      postal_address = $6,
      phone = $7,
      email = $8,
      proposal_title = $9,
      estimate_sheet_title = $10,
      funding_plan_title = $11,
      assumption_memo_title = $12,
      document_classification = $13,
      disclaimer_line1 = $14,
      disclaimer_line2 = $15,
      disclaimer_line3 = $16,
      show_approval_section = $17,
      show_legal_status_digest = $18,
      show_outstanding_balance_table = $19,
      updated_at = NOW()
     WHERE user_id = $1 AND tenant_id = $20
     RETURNING *`,
    [
      userId,
      input.companyName,
      input.department,
      input.representative,
      input.licenseNumber,
      input.postalAddress,
      input.phone,
      input.email,
      input.proposalTitle,
      input.estimateSheetTitle,
      input.fundingPlanTitle,
      input.assumptionMemoTitle,
      input.documentClassification,
      input.disclaimerLine1,
      input.disclaimerLine2,
      input.disclaimerLine3,
      input.showApprovalSection,
      input.showLegalStatusDigest,
      input.showOutstandingBalanceTable,
      scopeTenantId,
    ]
  );

  if (result.rows[0]) {
    return mapOutputTemplateSettings(result.rows[0]);
  }

  return {
    ...current,
    ...input,
    updatedAt: new Date(),
  };
}

export async function listOutputTemplateVersions(userId: string, limit = 20, tenantId?: string): Promise<OutputTemplateVersion[]> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const result = await getPool().query(
    `SELECT * FROM output_template_versions
     WHERE user_id = $1 AND tenant_id = $2
     ORDER BY version_number DESC
     LIMIT $3`,
    [userId, scopeTenantId, limit]
  );
  return result.rows.map(mapOutputTemplateVersion);
}

export async function createOutputTemplateVersion(input: {
  tenantId?: string;
  userId: string;
  versionLabel?: string;
  changeNote?: string;
  settingsSnapshot?: OutputTemplateSettingsInput;
  activate?: boolean;
}): Promise<OutputTemplateVersion> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const settings = input.settingsSnapshot ?? toTemplateSettingsInput(await getOutputTemplateSettings(input.userId, scopeTenantId));
  const activate = input.activate ?? true;

  return withTransaction(async (client) => {
    const nextRes = await client.query(
      "SELECT COALESCE(MAX(version_number), 0)::int + 1 AS next FROM output_template_versions WHERE user_id = $1 AND tenant_id = $2",
      [input.userId, scopeTenantId]
    );
    const versionNumber = Number(nextRes.rows[0]?.next ?? 1);

    if (activate) {
      await client.query("UPDATE output_template_versions SET is_active = FALSE WHERE user_id = $1 AND tenant_id = $2", [
        input.userId,
        scopeTenantId,
      ]);
    }

    const inserted = await client.query(
      `INSERT INTO output_template_versions (
        id, tenant_id, user_id, version_number, version_label, change_note, settings_snapshot, is_active, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,NOW())
      RETURNING *`,
      [
        genId("tplver"),
        scopeTenantId,
        input.userId,
        versionNumber,
        input.versionLabel?.trim() || `テンプレート v${versionNumber}`,
        input.changeNote?.trim() || null,
        JSON.stringify(settings),
        activate,
      ]
    );
    return mapOutputTemplateVersion(inserted.rows[0]);
  });
}

export async function getActiveGuaranteeTemplateLayoutVersion(
  templateId: string,
): Promise<GuaranteeTemplateLayoutVersion | null> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT * FROM guarantee_template_layout_versions
     WHERE template_id = $1 AND is_active = TRUE
     LIMIT 1`,
    [templateId],
  );
  return result.rows[0] ? mapGuaranteeTemplateLayoutVersion(result.rows[0]) : null;
}

export async function listGuaranteeTemplateLayoutVersions(
  templateId: string,
  limit = 20,
): Promise<GuaranteeTemplateLayoutVersion[]> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT * FROM guarantee_template_layout_versions
     WHERE template_id = $1
     ORDER BY version_number DESC
     LIMIT $2`,
    [templateId, limit],
  );
  return result.rows.map(mapGuaranteeTemplateLayoutVersion);
}

export async function publishGuaranteeTemplateLayoutVersion(input: {
  tenantId: string;
  templateId: string;
  baselineVersion: string;
  assetFingerprint: string;
  layoutSnapshot: Record<string, unknown>;
  publishedByUserId: string;
  changeNote?: string;
}): Promise<GuaranteeTemplateLayoutVersion> {
  await ensureSchema();
  // Preserve transaction-local request scope in development and production.
  return withTransaction(async (client) => {
    const result = await client.query(
      "SELECT * FROM brokerdesk_private.publish_official_template_layout($1,$2,$3,$4,$5::jsonb,$6)",
      [input.tenantId, input.templateId, input.baselineVersion, input.assetFingerprint,
        JSON.stringify(input.layoutSnapshot), input.changeNote?.trim() || null],
    );
    return mapGuaranteeTemplateLayoutVersion(result.rows[0]);
  });
}

export async function listTenantGuaranteeTemplateInstalls(input: {
  tenantId?: string;
  templateId?: string;
  includeArchived?: boolean;
}): Promise<TenantGuaranteeTemplateInstall[]> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `SELECT * FROM tenant_guarantee_template_installs
     WHERE tenant_id = $1
       AND ($2::text IS NULL OR template_id = $2)
       AND ($3::boolean = TRUE OR status = 'active')
     ORDER BY updated_at DESC`,
    [tenantId, input.templateId?.trim() || null, Boolean(input.includeArchived)],
  );
  return result.rows.map(mapTenantGuaranteeTemplateInstall);
}

export async function getActiveTenantGuaranteeTemplateInstall(input: {
  tenantId?: string;
  templateId: string;
}): Promise<TenantGuaranteeTemplateInstall | null> {
  const installs = await listTenantGuaranteeTemplateInstalls({
    tenantId: input.tenantId,
    templateId: input.templateId,
  });
  return installs[0] ?? null;
}

export async function installGuaranteeTemplateForTenant(input: {
  tenantId?: string;
  templateId: string;
  sourceLayoutVersionId: string;
  sourceVersionNumber: number;
  sourceAssetFingerprint: string;
  displayName: string;
  layoutSnapshot: Record<string, unknown>;
  installedByUserId?: string;
}): Promise<TenantGuaranteeTemplateInstall> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  return withTransaction(async (client) => {
    const existing = await client.query(
      `SELECT * FROM tenant_guarantee_template_installs
       WHERE tenant_id = $1 AND template_id = $2 AND status = 'active'
       LIMIT 1 FOR UPDATE`,
      [tenantId, input.templateId],
    );
    const previous = existing.rows[0] ? mapTenantGuaranteeTemplateInstall(existing.rows[0]) : null;
    // Repeating an installation must never become an implicit tenant upgrade.
    // Upgrade will be a separate, explicitly confirmed operation.
    if (previous) return previous;
    const revisionNumber = 1;
    const installId = genId("tenant_guarantee_template");
    const result = await client.query(
      `INSERT INTO tenant_guarantee_template_installs (
        id, tenant_id, template_id, source_layout_version_id, source_version_number,
        source_asset_fingerprint, display_name, layout_snapshot, revision_number,
        status, installed_by_user_id, installed_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,'active',$10,NOW(),NOW())
      RETURNING *`,
      [
        installId,
        tenantId,
        input.templateId,
        input.sourceLayoutVersionId,
        input.sourceVersionNumber,
        input.sourceAssetFingerprint,
        input.displayName.trim(),
        JSON.stringify(input.layoutSnapshot),
        revisionNumber,
        input.installedByUserId ?? null,
      ],
    );
    return mapTenantGuaranteeTemplateInstall(result.rows[0]);
  });
}

export async function archiveTenantGuaranteeTemplateInstall(input: {
  tenantId?: string;
  installId: string;
}): Promise<TenantGuaranteeTemplateInstall | null> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `UPDATE tenant_guarantee_template_installs
     SET status = 'archived', updated_at = NOW()
     WHERE id = $1 AND tenant_id = $2
     RETURNING *`,
    [input.installId, tenantId],
  );
  return result.rows[0] ? mapTenantGuaranteeTemplateInstall(result.rows[0]) : null;
}

export async function applyOutputTemplateVersion(input: {
  tenantId?: string;
  userId: string;
  versionId: string;
}): Promise<OutputTemplateSettings | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);

  return withTransaction(async (client) => {
    const versionRes = await client.query(
      "SELECT * FROM output_template_versions WHERE id = $1 AND user_id = $2 AND tenant_id = $3 LIMIT 1 FOR UPDATE",
      [input.versionId, input.userId, scopeTenantId]
    );
    if (!versionRes.rows[0]) return null;

    const version = mapOutputTemplateVersion(versionRes.rows[0]);
    const result = await client.query(
      `UPDATE output_template_settings
       SET
        company_name = $2,
        department = $3,
        representative = $4,
        license_number = $5,
        postal_address = $6,
        phone = $7,
        email = $8,
        proposal_title = $9,
        estimate_sheet_title = $10,
        funding_plan_title = $11,
        assumption_memo_title = $12,
        document_classification = $13,
        disclaimer_line1 = $14,
        disclaimer_line2 = $15,
        disclaimer_line3 = $16,
        show_approval_section = $17,
        show_legal_status_digest = $18,
        show_outstanding_balance_table = $19,
        updated_at = NOW()
       WHERE user_id = $1 AND tenant_id = $20
       RETURNING *`,
      [
        input.userId,
        version.settingsSnapshot.companyName,
        version.settingsSnapshot.department,
        version.settingsSnapshot.representative,
        version.settingsSnapshot.licenseNumber,
        version.settingsSnapshot.postalAddress,
        version.settingsSnapshot.phone,
        version.settingsSnapshot.email,
        version.settingsSnapshot.proposalTitle,
        version.settingsSnapshot.estimateSheetTitle,
        version.settingsSnapshot.fundingPlanTitle,
        version.settingsSnapshot.assumptionMemoTitle,
        version.settingsSnapshot.documentClassification,
        version.settingsSnapshot.disclaimerLine1,
        version.settingsSnapshot.disclaimerLine2,
        version.settingsSnapshot.disclaimerLine3,
        version.settingsSnapshot.showApprovalSection,
        version.settingsSnapshot.showLegalStatusDigest,
        version.settingsSnapshot.showOutstandingBalanceTable,
        scopeTenantId,
      ]
    );

    await client.query("UPDATE output_template_versions SET is_active = FALSE WHERE user_id = $1 AND tenant_id = $2", [
      input.userId,
      scopeTenantId,
    ]);
    await client.query("UPDATE output_template_versions SET is_active = TRUE WHERE id = $1 AND user_id = $2 AND tenant_id = $3", [
      input.versionId,
      input.userId,
      scopeTenantId,
    ]);

    return result.rows[0] ? mapOutputTemplateSettings(result.rows[0]) : null;
  });
}

export async function getOutputTemplateVersionById(input: {
  tenantId?: string;
  userId: string;
  versionId: string;
}): Promise<OutputTemplateVersion | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    "SELECT * FROM output_template_versions WHERE id = $1 AND user_id = $2 AND tenant_id = $3 LIMIT 1",
    [input.versionId, input.userId, scopeTenantId]
  );
  return result.rows[0] ? mapOutputTemplateVersion(result.rows[0]) : null;
}

export async function listImportJobs(
  userId: string,
  limit: number | null = 50,
  tenantId?: string,
  updatedSince?: Date,
): Promise<ImportJob[]> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const values: Array<string | number> = [userId, scopeTenantId];
  let parameterIndex = 3;
  const updatedSinceClause = updatedSince ? `\n     AND updated_at >= $${parameterIndex++}` : "";
  if (updatedSince) values.push(updatedSince.toISOString());
  const limitClause = limit === null ? "" : `\n     LIMIT $${parameterIndex++}`;
  if (limit !== null) values.push(Math.max(0, limit));
  const result = await getPool().query(
    `SELECT * FROM import_jobs
     WHERE user_id = $1 AND tenant_id = $2
     ${updatedSinceClause}
     ORDER BY created_at DESC
     ${limitClause}`,
    values,
  );
  return result.rows.map(mapImportJob);
}

export async function getImportJobByIdempotencyKey(input: {
  tenantId?: string;
  userId: string;
  idempotencyKey: string;
}): Promise<ImportJob | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const normalizedKey = input.idempotencyKey.trim();
  if (!normalizedKey) return null;
  const result = await getPool().query(
    `SELECT * FROM import_jobs
     WHERE tenant_id = $1 AND user_id = $2 AND idempotency_key = $3
     LIMIT 1`,
    [scopeTenantId, input.userId, normalizedKey],
  );
  return result.rows[0] ? mapImportJob(result.rows[0]) : null;
}

export async function addImportJob(input: {
  tenantId?: string;
  userId: string;
  sourceType: ImportSourceType;
  title: string;
  targetEntity: ImportTargetEntity;
  status?: ImportJobStatus;
  notes?: string;
  idempotencyKey?: string;
  uploadLifecycleVersion?: 1;
}): Promise<ImportJob> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const sourceLabel: Record<ImportSourceType, string> = {
    excel: "Excel",
    pdf: "PDF",
    scan: "スキャン",
    manual: "手入力",
  };
  const targetLabel: Record<ImportTargetEntity, string> = {
    properties: "物件",
    parties: "関係者",
    contracts: "契約",
    service_requests: "対応履歴",
  };
  const result = await getPool().query(
    `INSERT INTO import_jobs (
      id, tenant_id, user_id, source_type, title, target_entity, status, notes, mapping_json, validation_message, idempotency_key, upload_lifecycle_version, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL,NULL,$9,$10,NOW(),NOW())
    RETURNING *`,
    [
      genId("import"),
      scopeTenantId,
      input.userId,
      input.sourceType,
      input.title.trim() || `${sourceLabel[input.sourceType]}資料 - ${targetLabel[input.targetEntity]}`,
      input.targetEntity,
      input.status ?? "queued",
      input.notes?.trim() || null,
      input.idempotencyKey?.trim() || null,
      input.uploadLifecycleVersion ?? 0,
    ]
  );
  return mapImportJob(result.rows[0]);
}

/**
 * Create or replay the direct-entry review graph in one transaction. The
 * idempotency conflict result carries an explicit inserted marker so callers
 * never mistake a concurrent owner's target for a row created by this call.
 */
export async function createEntryPreviewReviewGraph(input: EntryPreviewReviewGraphInput): Promise<EntryPreviewReviewGraphResult> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey) throw new Error("entry_preview_review_idempotency_key_required");
  return withTransaction(async (client) => {
    const jobResult = await client.query(
      `INSERT INTO import_jobs (
        id, tenant_id, user_id, source_type, title, target_entity, status, notes, mapping_json, validation_message, idempotency_key, upload_lifecycle_version, created_at, updated_at
      ) VALUES ($1,$2,$3,'scan',$4,'parties','completed',$5::jsonb,NULL,NULL,$6,1,NOW(),NOW())
      ON CONFLICT (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL
      DO UPDATE SET updated_at = import_jobs.updated_at
      RETURNING *, (xmax = 0) AS inserted_by_call,
        (CASE WHEN pg_input_is_valid(notes, 'jsonb') THEN notes::jsonb ELSE NULL::jsonb END = $5::jsonb) AS marker_matches`,
      [genId("import"), scopeTenantId, input.userId, input.title.trim() || "本人確認資料候補", input.marker.trim(), idempotencyKey],
    );
    const job = mapImportJob(jobResult.rows[0]);
    const jobInserted = jobResult.rows[0].inserted_by_call === true;
    if (job.tenantId !== scopeTenantId || job.userId !== input.userId || job.status !== "completed" || job.uploadLifecycleVersion !== 1 || jobResult.rows[0].marker_matches !== true) {
      throw new Error("entry_preview_review_job_scope_mismatch");
    }

    const targetResult = await client.query(
      `INSERT INTO object_import_targets (
        id, tenant_id, user_id, case_id, import_job_id, target_type, target_id, target_version, document_type, processing_metadata, source_attachment_id, status, idempotency_key, attempt_count, error_code, error_summary, created_at, updated_at
      ) VALUES ($1,$2,$3,NULL,$4,'party',$5,$6,NULL,NULL,$7,'needs_review',$8,1,NULL,NULL,NOW(),NOW())
      ON CONFLICT (tenant_id, idempotency_key)
      DO UPDATE SET updated_at = object_import_targets.updated_at
      WHERE object_import_targets.user_id = EXCLUDED.user_id
      RETURNING *, (xmax = 0) AS inserted_by_call`,
      [`object_${job.id}`, scopeTenantId, input.userId, job.id, input.targetId, input.targetVersion, input.attachmentId, idempotencyKey],
    );
    if (!targetResult.rows[0]) throw new Error("entry_preview_review_target_scope_mismatch");
    const target = mapObjectImportTarget(targetResult.rows[0]);
    const targetInserted = targetResult.rows[0].inserted_by_call === true;
    if (target.tenantId !== scopeTenantId || target.userId !== input.userId || target.importJobId !== job.id || target.targetType !== "party" || target.targetId !== input.targetId || target.sourceAttachmentId !== input.attachmentId || target.caseId != null) {
      throw new Error("entry_preview_review_target_scope_mismatch");
    }
    // A legacy orphan job is not a valid replay graph. Fail closed rather than
    // attaching a new target to it; the whole transaction rolls back a newly
    // inserted job as well.
    if (!targetInserted && jobInserted) throw new Error("entry_preview_review_target_scope_mismatch");
    return { job, target, createdJob: jobInserted, createdTarget: targetInserted };
  });
}

export async function claimPropertyRowImport(input: { tenantId: string; userId: string; jobId: string }): Promise<boolean> {
  await ensureSchema();
  const result = await getPool().query(
    "SELECT brokerdesk_private.claim_property_row_import($1, $2) AS claimed",
    [input.tenantId, input.jobId],
  );
  return result.rows[0]?.claimed === true;
}

export async function preparePropertyRowImport(input: {
  tenantId: string;
  userId: string;
  jobId: string;
  mappingJson: Record<string, string>;
  validationMessage?: string;
}): Promise<PreparePropertyRowImportResult> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);

  return withTransaction(async (client) => {
    // The row lock covers both the stale mapping check and the existing
    // SECURITY DEFINER claim. A request that arrived with an old queued view
    // therefore waits, then observes processing/completed and cannot rewrite
    // the mapping or validation message.
    const currentRes = await client.query(
      "SELECT * FROM import_jobs WHERE id = $1 AND user_id = $2 AND tenant_id = $3 FOR UPDATE",
      [input.jobId, input.userId, scopeTenantId],
    );
    if (!currentRes.rows[0]) return { job: null, claimed: false };
    const currentJob = mapImportJob(currentRes.rows[0]);
    if (currentJob.status === "completed" || currentJob.status === "processing" || currentJob.finalImportStartedAt) {
      return { job: currentJob, claimed: false };
    }
    if (currentJob.status !== "queued" && currentJob.status !== "mapped") {
      return { job: currentJob, claimed: false };
    }

    const mappedRes = await client.query(
      `UPDATE import_jobs
       SET mapping_json = $4::jsonb,
           validation_message = $5,
           status = 'mapped',
           updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND tenant_id = $3
         AND status IN ('queued', 'mapped')
         AND final_import_started_at IS NULL
       RETURNING *`,
      [input.jobId, input.userId, scopeTenantId, JSON.stringify(input.mappingJson), input.validationMessage?.trim() || null],
    );
    if (!mappedRes.rows[0]) return { job: currentJob, claimed: false };

    const claimRes = await client.query(
      "SELECT brokerdesk_private.claim_property_row_import($1, $2) AS claimed",
      [scopeTenantId, input.jobId],
    );
    if (claimRes.rows[0]?.claimed !== true) {
      // Do not commit the mapping if the authenticated database subject could
      // not claim the same tenant/user-bound job. Throwing rolls back the
      // transaction instead of leaving a queued-looking audit trail with no
      // durable final-import marker.
      throw new Error("import_execution_claim_failed");
    }
    const finalRes = await client.query(
      "SELECT * FROM import_jobs WHERE id = $1 AND user_id = $2 AND tenant_id = $3 LIMIT 1",
      [input.jobId, input.userId, scopeTenantId],
    );
    return {
      job: finalRes.rows[0] ? mapImportJob(finalRes.rows[0]) : mapImportJob(mappedRes.rows[0]),
      claimed: claimRes.rows[0]?.claimed === true,
    };
  });
}

export async function deletePreimportPropertyUpload(input: { tenantId: string; userId: string; jobId: string }): Promise<boolean> {
  await ensureSchema();
  // The function derives actor identity from the authenticated database scope, never from form input.
  const result = await getPool().query(
    "SELECT brokerdesk_private.delete_preimport_property_upload($1, $2) AS deleted",
    [input.tenantId, input.jobId],
  );
  return result.rows[0]?.deleted === true;
}

export async function updateImportJobMapping(input: {
  tenantId?: string;
  userId: string;
  jobId: string;
  mappingJson: Record<string, string>;
  validationMessage?: string;
  notes?: string;
  status?: ImportJobStatus;
  allowRetry?: boolean;
  beforeFinalImport?: boolean;
  /** Only the final execution write may update a claimed job's result. */
  allowFinalImportCompletion?: boolean;
}): Promise<ImportJob | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);

  const currentRes = await getPool().query(
    "SELECT status, final_import_started_at FROM import_jobs WHERE id = $1 AND user_id = $2 AND tenant_id = $3 LIMIT 1",
    [input.jobId, input.userId, scopeTenantId]
  );
  if (!currentRes.rows[0]) return null;
  const allowFinalImportCompletion = Boolean(input.allowFinalImportCompletion);
  if (currentRes.rows[0].final_import_started_at && !allowFinalImportCompletion) return null;
  if (allowFinalImportCompletion && !currentRes.rows[0].final_import_started_at) return null;
  if (allowFinalImportCompletion && input.status !== "completed" && input.status !== "failed") return null;
  const currentStatus = String(currentRes.rows[0].status) as ImportJobStatus;
  if (input.status && !isValidImportStatusTransition(currentStatus, input.status, Boolean(input.allowRetry))) {
    throw new Error(`資料読取記録の状態変更が不正です: ${currentStatus} -> ${input.status}`);
  }

  const result = await getPool().query(
    `UPDATE import_jobs
     SET
      mapping_json = CASE WHEN final_import_started_at IS NULL THEN $3::jsonb ELSE mapping_json END,
      validation_message = $4,
      notes = CASE WHEN final_import_started_at IS NULL THEN COALESCE($5, notes) ELSE notes END,
      status = COALESCE($6, status),
      updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND tenant_id = $7
       AND (final_import_started_at IS NULL OR $8::boolean)
     RETURNING *`,
    [
      input.jobId,
      input.userId,
      JSON.stringify(input.mappingJson),
      input.validationMessage?.trim() || null,
      input.notes?.trim() || null,
      input.status ?? null,
      scopeTenantId,
      allowFinalImportCompletion,
    ]
  );
  return result.rows[0] ? mapImportJob(result.rows[0]) : null;
}

export async function updateImportJobExecution(input: {
  tenantId?: string;
  userId: string;
  jobId: string;
  status: "processing" | "failed" | "completed";
  errorCode?: string;
  errorSummary?: string;
  allowRetry?: boolean;
  beforeFinalImport?: boolean;
}): Promise<ImportJob | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const currentRes = await getPool().query(
    "SELECT status, final_import_started_at FROM import_jobs WHERE id = $1 AND user_id = $2 AND tenant_id = $3 LIMIT 1",
    [input.jobId, input.userId, scopeTenantId],
  );
  if (!currentRes.rows[0]) return null;
  if (input.beforeFinalImport && currentRes.rows[0].final_import_started_at) return null;
  const currentStatus = String(currentRes.rows[0].status) as ImportJobStatus;
  if (!isValidImportStatusTransition(currentStatus, input.status, Boolean(input.allowRetry))) {
    throw new Error(`資料読取記録の状態変更が不正です: ${currentStatus} -> ${input.status}`);
  }

  const result = await getPool().query(
    `UPDATE import_jobs
     SET status = $4,
         processing_started_at = CASE WHEN $4 = 'processing' THEN NOW() ELSE processing_started_at END,
         completed_at = CASE WHEN $4 = 'completed' THEN NOW() ELSE completed_at END,
         failed_at = CASE WHEN $4 = 'failed' THEN NOW() ELSE failed_at END,
         attempt_count = CASE WHEN $4 = 'processing' THEN attempt_count + 1 ELSE attempt_count END,
         error_code = CASE WHEN $4 = 'failed' THEN $5 ELSE NULL END,
         error_summary = CASE WHEN $4 = 'failed' THEN $6 ELSE NULL END,
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND tenant_id = $3
       AND (NOT $7::boolean OR final_import_started_at IS NULL)
     RETURNING *`,
    [input.jobId, input.userId, scopeTenantId, input.status, input.errorCode?.trim() || "import_failed", input.errorSummary?.trim() || "資料を読み取れませんでした。", Boolean(input.beforeFinalImport)],
  );
  return result.rows[0] ? mapImportJob(result.rows[0]) : null;
}

/**
 * Claim one extraction attempt with a database compare-and-set. Concurrent
 * browser POSTs observe the existing processing lease and return it without
 * calling the document reader twice. A missing or five-minute-old lease is
 * recoverable after a process crash.
 */
export async function claimImportJobProcessing(input: {
  tenantId?: string;
  userId: string;
  jobId: string;
}): Promise<{ job: ImportJob | null; claimed: boolean }> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `UPDATE import_jobs
     SET status = 'processing',
         processing_started_at = NOW(),
         attempt_count = attempt_count + 1,
         error_code = NULL,
         error_summary = NULL,
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND tenant_id = $3
       AND (
         status = 'queued'
         OR (status = 'processing' AND (processing_started_at IS NULL OR processing_started_at < NOW() - INTERVAL '5 minutes'))
       )
     RETURNING *`,
    [input.jobId, input.userId, scopeTenantId],
  );
  if (result.rows[0]) return { job: mapImportJob(result.rows[0]), claimed: true };
  const current = await getPool().query(
    "SELECT * FROM import_jobs WHERE id = $1 AND user_id = $2 AND tenant_id = $3 LIMIT 1",
    [input.jobId, input.userId, scopeTenantId],
  );
  return { job: current.rows[0] ? mapImportJob(current.rows[0]) : null, claimed: false };
}

export async function retryImportJobExecution(input: {
  tenantId?: string;
  userId: string;
  jobId: string;
}): Promise<ImportJob | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `UPDATE import_jobs
     SET status = 'queued',
         processing_started_at = NULL,
         error_code = NULL,
         error_summary = NULL,
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND tenant_id = $3 AND status = 'failed' AND final_import_started_at IS NULL
     RETURNING *`,
    [input.jobId, input.userId, scopeTenantId],
  );
  if (result.rows[0]) return mapImportJob(result.rows[0]);

  const existing = await getPool().query(
    "SELECT * FROM import_jobs WHERE id = $1 AND user_id = $2 AND tenant_id = $3 LIMIT 1",
    [input.jobId, input.userId, scopeTenantId],
  );
  return existing.rows[0] ? mapImportJob(existing.rows[0]) : null;
}

export async function listBrokerageCases(
  userId: string,
  limit = 50,
  tenantId?: string,
  lifecycleStatus: LifecycleFilter = "active",
): Promise<BrokerageCase[]> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const result = await getPool().query(
    `SELECT * FROM brokerage_cases
     WHERE user_id = $1 AND tenant_id = $2
       AND owner_resolution_status = 'resolved'
       AND current_owner_user_id IS NOT NULL
       AND ($3 = 'all' OR lifecycle_status = $3)
     ORDER BY updated_at DESC
     LIMIT $4`,
    [userId, scopeTenantId, lifecycleStatus, limit]
  );
  return result.rows.map(mapBrokerageCase);
}

export async function getBrokerageCaseById(input: {
  tenantId?: string;
  userId: string;
  caseId: string;
}): Promise<BrokerageCase | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    "SELECT * FROM brokerage_cases WHERE id = $1 AND user_id = $2 AND tenant_id = $3 AND owner_resolution_status = 'resolved' AND current_owner_user_id IS NOT NULL LIMIT 1",
    [input.caseId, input.userId, scopeTenantId]
  );
  return result.rows[0] ? mapBrokerageCase(result.rows[0]) : null;
}

/** Case-page read path guarded by the authenticated RequestContext resolver. */
export async function listBrokerageCasesForContext(input: {
  context: RequestContext;
  limit?: number;
  lifecycleStatus?: LifecycleFilter;
  updatedSince?: Date;
}): Promise<VisibleBrokerageCase[]> {
  return withPostgresAuthContext(input.context.externalAuthSubject, async () => {
    await ensureSchema();
    const lifecycleStatus = input.lifecycleStatus ?? "active";
    const values: Array<string | number> = [input.context.tenantId, lifecycleStatus];
    let parameterIndex = 3;
    const updatedSinceClause = input.updatedSince ? `\n         AND updated_at >= $${parameterIndex++}` : "";
    if (input.updatedSince) values.push(input.updatedSince.toISOString());
    const limitClause = input.limit === undefined ? "" : ` LIMIT $${parameterIndex++}`;
    if (input.limit !== undefined) values.push(Math.max(1, input.limit));
    const result = await getPool().query(
      `SELECT * FROM brokerage_cases
       WHERE tenant_id = $1
         AND owner_resolution_status = 'resolved'
         AND current_owner_user_id IS NOT NULL
         AND ($2 = 'all' OR lifecycle_status = $2)
         ${updatedSinceClause}
       ORDER BY updated_at DESC
       ${limitClause}`,
      values,
    );
    return result.rows.flatMap((row) => {
      const brokerageCase = mapBrokerageCase(row);
      const resolution = resolveRecordVisibility(input.context, {
        ...brokerageCase,
        tenantId: row.tenant_id == null ? null : String(row.tenant_id),
        currentOwnerUserId: row.current_owner_user_id == null ? null : String(row.current_owner_user_id),
        visibilityScope: row.visibility_scope,
        ownerResolutionStatus: row.owner_resolution_status,
      });
      return resolution.canRead ? [{ brokerageCase: resolution.canWrite ? brokerageCase : sharedCaseSummary(brokerageCase), resolution }] : [];
    });
  });
}

function escapeSearchPattern(value: string): string {
  return value.replace(/[!%_]/g, (character) => `!${character}`);
}

/** One projected row replaces three complete-list reads on the organize selector. */
export async function countVisibleRecordsForContext(input: {
  context: RequestContext;
  lifecycleStatus?: LifecycleFilter;
}): Promise<VisibleRecordCounts> {
  const lifecycleStatus = input.lifecycleStatus ?? "active";
  return withPostgresAuthContext(input.context.externalAuthSubject, async () => {
    await ensureSchema();
    const result = await getPool().query(
      `SELECT
         (SELECT COUNT(*)::int FROM brokerage_cases
          WHERE tenant_id = $1
            AND owner_resolution_status = 'resolved'
            AND current_owner_user_id IS NOT NULL
            AND (current_owner_user_id = $2 OR visibility_scope = 'company_read')
            AND ($3 = 'all' OR lifecycle_status = $3)) AS case_count,
         (SELECT COUNT(*)::int FROM properties
          WHERE tenant_id = $1
            AND owner_resolution_status = 'resolved'
            AND current_owner_user_id IS NOT NULL
            AND (current_owner_user_id = $2 OR visibility_scope = 'company_read')
            AND ($3 = 'all' OR lifecycle_status = $3)) AS property_count,
         (SELECT COUNT(*)::int FROM clients
          WHERE tenant_id = $1
            AND owner_resolution_status = 'resolved'
            AND current_owner_user_id IS NOT NULL
            AND (current_owner_user_id = $2 OR visibility_scope = 'company_read')
            AND ($3 = 'all' OR lifecycle_status = $3)) AS party_count`,
      [input.context.tenantId, input.context.userId, lifecycleStatus],
    );
    const row = result.rows[0] ?? {};
    return {
      case: Number(row.case_count ?? 0),
      property: Number(row.property_count ?? 0),
      party: Number(row.party_count ?? 0),
    };
  });
}

/**
 * Bounded search projection for the three globally searchable record types.
 * RLS remains the primary visibility filter; the projected owner fields are
 * resolved again before returning a hit so memory and Postgres fail closed in
 * the same way. One auth transaction replaces three complete-list reads.
 */
export async function searchVisibleRecordsForContext(input: {
  context: RequestContext;
  query: string;
  redactedCaseLabel: string;
  limitPerEntity?: number;
  lifecycleStatus?: LifecycleFilter;
}): Promise<VisibleRecordSearchHit[]> {
  const normalized = input.query.trim();
  if (!normalized) return [];
  const lifecycleStatus = input.lifecycleStatus ?? "active";
  const limit = Math.min(Math.max(Math.trunc(input.limitPerEntity ?? 5), 1), 25);
  const pattern = `%${escapeSearchPattern(normalized)}%`;

  return withPostgresAuthContext(input.context.externalAuthSubject, async () => {
    await ensureSchema();
    const result = await getPool().query(
      `WITH case_hits AS (
         SELECT 1 AS entity_order, 'case'::text AS entity, id,
                CASE WHEN current_owner_user_id = $2 THEN case_title ELSE $6 END AS title,
                status::text AS subtitle, tenant_id, current_owner_user_id,
                visibility_scope, owner_resolution_status, updated_at AS sort_at
         FROM brokerage_cases
         WHERE tenant_id = $1
           AND owner_resolution_status = 'resolved'
           AND current_owner_user_id IS NOT NULL
           AND (current_owner_user_id = $2 OR visibility_scope = 'company_read')
           AND ($3 = 'all' OR lifecycle_status = $3)
           AND (
             id ILIKE $5 ESCAPE '!'
             OR (current_owner_user_id = $2 AND case_title ILIKE $5 ESCAPE '!')
             OR (current_owner_user_id <> $2 AND visibility_scope = 'company_read' AND $6 ILIKE $5 ESCAPE '!')
           )
         ORDER BY updated_at DESC
         LIMIT $4
       ), property_hits AS (
         SELECT 2 AS entity_order, 'property'::text AS entity, id,
                name AS title, COALESCE(area, '') AS subtitle, tenant_id,
                current_owner_user_id, visibility_scope, owner_resolution_status,
                created_at AS sort_at
         FROM properties
         WHERE tenant_id = $1
           AND owner_resolution_status = 'resolved'
           AND current_owner_user_id IS NOT NULL
           AND (current_owner_user_id = $2 OR visibility_scope = 'company_read')
           AND ($3 = 'all' OR lifecycle_status = $3)
           AND (name ILIKE $5 ESCAPE '!' OR COALESCE(area, '') ILIKE $5 ESCAPE '!')
         ORDER BY created_at DESC
         LIMIT $4
       ), party_hits AS (
         SELECT 3 AS entity_order, 'party'::text AS entity, id,
                name AS title, CASE WHEN current_owner_user_id = $2 THEN phone ELSE '' END AS subtitle, tenant_id,
                current_owner_user_id, visibility_scope, owner_resolution_status,
                COALESCE(last_contacted_at, created_at) AS sort_at
         FROM clients
         WHERE tenant_id = $1
           AND owner_resolution_status = 'resolved'
           AND current_owner_user_id IS NOT NULL
           AND (current_owner_user_id = $2 OR visibility_scope = 'company_read')
           AND ($3 = 'all' OR lifecycle_status = $3)
           AND (
             name ILIKE $5 ESCAPE '!'
             OR COALESCE(name_latin, '') ILIKE $5 ESCAPE '!'
             OR COALESCE(name_kanji, '') ILIKE $5 ESCAPE '!'
             OR COALESCE(name_katakana, '') ILIKE $5 ESCAPE '!'
             OR (current_owner_user_id = $2 AND (phone ILIKE $5 ESCAPE '!' OR COALESCE(email, '') ILIKE $5 ESCAPE '!'))
             OR COALESCE(preferred_area, '') ILIKE $5 ESCAPE '!'
           )
         ORDER BY COALESCE(last_contacted_at, created_at) DESC
         LIMIT $4
       )
       SELECT entity_order, entity, id, title, subtitle, tenant_id,
              current_owner_user_id, visibility_scope, owner_resolution_status, sort_at
       FROM case_hits
       UNION ALL
       SELECT entity_order, entity, id, title, subtitle, tenant_id,
              current_owner_user_id, visibility_scope, owner_resolution_status, sort_at
       FROM property_hits
       UNION ALL
       SELECT entity_order, entity, id, title, subtitle, tenant_id,
              current_owner_user_id, visibility_scope, owner_resolution_status, sort_at
       FROM party_hits
       ORDER BY entity_order, sort_at DESC`,
      [input.context.tenantId, input.context.userId, lifecycleStatus, limit, pattern, input.redactedCaseLabel],
    );

    return result.rows.flatMap((row) => {
      const resolution = resolveRecordVisibility(input.context, {
        tenantId: row.tenant_id == null ? null : String(row.tenant_id),
        currentOwnerUserId: row.current_owner_user_id == null ? null : String(row.current_owner_user_id),
        visibilityScope: row.visibility_scope,
        ownerResolutionStatus: row.owner_resolution_status,
      });
      if (!resolution.canRead) return [];
      const entity = String(row.entity);
      if (entity !== "case" && entity !== "property" && entity !== "party") return [];
      return [{
        entity,
        id: String(row.id),
        title: String(row.title ?? ""),
        subtitle: String(row.subtitle ?? ""),
        resolution,
      }];
    });
  });
}

export async function getBrokerageCaseByIdForContext(input: {
  context: RequestContext;
  caseId: string;
}): Promise<VisibleBrokerageCase> {
  return withPostgresAuthContext(input.context.externalAuthSubject, async () => {
    await ensureSchema();
    const result = await getPool().query(
      `SELECT * FROM brokerage_cases
       WHERE id = $1 AND tenant_id = $2
         AND owner_resolution_status = 'resolved'
         AND current_owner_user_id IS NOT NULL
       LIMIT 1`,
      [input.caseId, input.context.tenantId],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    const brokerageCase = row ? mapBrokerageCase(row) : null;
    const resolution = resolveRecordVisibility(input.context, row ? {
      ...brokerageCase,
      tenantId: row.tenant_id == null ? null : String(row.tenant_id),
      currentOwnerUserId: row.current_owner_user_id == null ? null : String(row.current_owner_user_id),
      visibilityScope: row.visibility_scope,
      ownerResolutionStatus: row.owner_resolution_status,
    } : null);
    return {
      resolution,
      brokerageCase: resolution.canRead && brokerageCase ? (resolution.canWrite ? brokerageCase : sharedCaseSummary(brokerageCase)) : null,
    };
  });
}

export async function getBrokerageCaseByImportJobId(input: {
  tenantId?: string;
  userId: string;
  importJobId: string;
}): Promise<BrokerageCase | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `SELECT * FROM brokerage_cases
     WHERE user_id = $1 AND $2 = ANY(source_import_job_ids)
       AND tenant_id = $3
       AND owner_resolution_status = 'resolved'
       AND current_owner_user_id IS NOT NULL
     ORDER BY updated_at DESC
     LIMIT 1`,
    [input.userId, input.importJobId, scopeTenantId]
  );
  return result.rows[0] ? mapBrokerageCase(result.rows[0]) : null;
}

export async function updateBrokerageCaseConfirmedData(input: {
  tenantId?: string;
  userId: string;
  caseId: string;
  confirmedDataJson: Record<string, unknown>;
  primaryPropertyId?: string | null;
}): Promise<BrokerageCase | null> {
  assertNoForbiddenRecordInput(input, { allowTenantId: true });
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `UPDATE brokerage_cases
     SET confirmed_data_json = $3,
         primary_property_id = CASE WHEN $5 THEN $6 ELSE primary_property_id END,
         updated_at = NOW()
     WHERE id = $1 AND current_owner_user_id = $2 AND tenant_id = $4
       AND owner_resolution_status = 'resolved'
     RETURNING *`,
    [input.caseId, input.userId, JSON.stringify(input.confirmedDataJson), scopeTenantId, input.primaryPropertyId !== undefined, input.primaryPropertyId ?? null],
  );
  return result.rows[0] ? mapBrokerageCase(result.rows[0]) : null;
}

export async function refreshObjectImportReview(input: RefreshObjectImportReviewInput): Promise<RefreshObjectImportReviewResult> {
  await ensureSchema();
  const { context } = input;
  return withTransaction(async (client) => {
    if (!(await databaseActorMatches(client, context.userId)) || !await lockCaseReviewMembership(client, context)) return { ok: false, reason: "not_writable" };
    const targetHint = await client.query("SELECT case_id FROM object_import_targets WHERE id=$1 AND tenant_id=$2 AND user_id=$3", [input.targetId, context.tenantId, context.userId]);
    if (!targetHint.rows[0]) return { ok: false, reason: "not_writable" };
    const hintedCaseId = targetHint.rows[0].case_id == null ? undefined : String(targetHint.rows[0].case_id);
    const caseRows = hintedCaseId
      ? await client.query("SELECT * FROM brokerage_cases WHERE id=$1 AND tenant_id=$2 AND current_owner_user_id=$3 AND owner_resolution_status='resolved' FOR UPDATE", [hintedCaseId, context.tenantId, context.userId])
      : { rows: [] as Record<string, unknown>[] };
    const targetRows = await client.query("SELECT * FROM object_import_targets WHERE id=$1 AND tenant_id=$2 AND user_id=$3 FOR UPDATE", [input.targetId, context.tenantId, context.userId]);
    if ((hintedCaseId && !caseRows.rows[0]) || !targetRows.rows[0]) return { ok: false, reason: "not_writable" };
    const caseItem = caseRows.rows[0] ? mapBrokerageCase(caseRows.rows[0]) : undefined;
    const target = mapObjectImportTarget(targetRows.rows[0]);
    if (target.caseId !== hintedCaseId) return { ok: false, reason: "not_writable" };
    if (target.targetType !== "party" && target.targetType !== "property") return { ok: false, reason: "unsupported_target" };
    if (target.caseId && (!caseItem || caseItem.lifecycleStatus === "archived" || !resolveRecordVisibility(context, caseItem).canWrite)) return { ok: false, reason: "not_writable" };
    if (!target.caseId && target.targetType !== "property" && target.targetType !== "party") return { ok: false, reason: "not_writable" };
    const table = target.targetType === "party" ? "clients" : "properties";
    const objectRows = await client.query(`SELECT * FROM ${table} WHERE id=$1 AND tenant_id=$2 FOR UPDATE`, [target.targetId, context.tenantId]);
    const fieldRows = await client.query("SELECT * FROM object_import_fields WHERE id=$1 AND object_import_target_id=$2 AND tenant_id=$3 FOR UPDATE", [input.fieldId, target.id, context.tenantId]);
    if (!objectRows.rows[0] || !fieldRows.rows[0]) return { ok: false, reason: "not_writable" };
    const person = target.targetType === "party" ? mapClient(objectRows.rows[0]) : mapProperty(objectRows.rows[0]);
    const field = mapObjectImportCandidate(fieldRows.rows[0]);
    if (target.targetType === "party" && isCorporateCustomerRecord(person)) return { ok: false, reason: "not_writable" };
    if (person.lifecycleStatus === "archived" || !resolveRecordVisibility(context, person).canWrite) return { ok: false, reason: "not_writable" };
    if (target.caseId) {
      const associated = target.targetType === "party"
        ? readCaseAssociationDraft(caseItem!.confirmedDataJson).parties.some((item) => item.partyId === person.id)
        : readCaseAssociationDraft(caseItem!.confirmedDataJson).primaryPropertyId === person.id;
      if (!associated) return { ok: false, reason: "not_writable" };
    }
    if (!await hasObjectImportSource(client, target, field)) return { ok: false, reason: "not_writable" };
    if (target.targetVersion !== input.expectedVersion || target.status !== "needs_review" || (field.candidateValue ?? "") !== input.expectedCandidateValue || field.finalSource === "human" || ["confirmed", "rejected", "not_found"].includes(field.status)) {
      return { ok: false, reason: field.finalSource === "human" || ["confirmed", "rejected", "not_found"].includes(field.status) ? "already_reviewed" : "conflict" };
    }
    const currentVersion = buildObjectVersionFingerprint(person as unknown as Record<string, unknown>);
    if (!input.observedVersion.trim() || currentVersion !== input.observedVersion || currentVersion === target.targetVersion) return { ok: false, reason: "conflict" };
    const updated = await client.query("UPDATE object_import_targets SET target_version=$1,updated_at=NOW() WHERE id=$2 AND tenant_id=$3 AND user_id=$4 AND status='needs_review' AND target_version=$5 RETURNING *", [currentVersion, target.id, context.tenantId, context.userId, input.expectedVersion]);
    if (!updated.rows[0]) return { ok: false, reason: "conflict" };
    await client.query("INSERT INTO audit_logs (id,tenant_id,user_id,actor_id,action,target_type,target_id,message,context_json,created_at) VALUES ($1,$2,$3,$3,'object_import_review_rebased',$4,$5,$6,$7::jsonb,NOW())", [genId("audit"), context.tenantId, context.userId, target.targetType === "party" ? "client" : "property", person.id, "Object import review baseline refreshed", JSON.stringify({ importTargetId: target.id, fieldId: field.id, previousVersion: input.expectedVersion, targetVersion: currentVersion })]);
    return { ok: true, ...(target.caseId ? { caseId: target.caseId } : {}), targetVersion: currentVersion };
  });
}

export async function saveCaseWorkbenchWithObjectReview(
  input: SaveCaseWorkbenchWithObjectReviewInput,
): Promise<SaveCaseWorkbenchWithObjectReviewResult> {
  await ensureSchema();
  const { context } = input;
  return withTransaction(async (client) => {
    if (!(await databaseActorMatches(client, context.userId))) return { ok: false, reason: "case_not_writable" };
    if (input.objectReview) {
      if (!await lockCaseReviewMembership(client, context)) return { ok: false, reason: "case_not_writable" };
    } else {
      // Ordinary field saves remain compatible with the baseline SELECT-only
      // membership ACL; review locks are isolated behind the helper migration.
      const membership = await client.query(
        "SELECT 1 FROM tenant_memberships WHERE id=$1 AND tenant_id=$2 AND user_id=$3 AND status='active'",
        [context.membershipId, context.tenantId, context.userId],
      );
      if (!membership.rows.length) return { ok: false, reason: "case_not_writable" };
    }
    const caseRows = await client.query(
      "SELECT * FROM brokerage_cases WHERE id=$1 AND tenant_id=$2 AND current_owner_user_id=$3 AND owner_resolution_status='resolved' FOR UPDATE",
      [input.caseId, context.tenantId, context.userId],
    );
    if (!caseRows.rows[0]) return { ok: false, reason: "case_not_writable" };
    const caseItem = mapBrokerageCase(caseRows.rows[0]);
    if (caseItem.lifecycleStatus === "archived" || !resolveRecordVisibility(context, caseItem).canWrite) return { ok: false, reason: "case_not_writable" };

    let objectReview: Extract<ObjectImportReviewResult, { ok: true }> | undefined;
    if (input.objectReview) {
      const review = input.objectReview;
      const targetRows = await client.query(
        "SELECT * FROM object_import_targets WHERE id=$1 AND tenant_id=$2 AND user_id=$3 FOR UPDATE",
        [review.targetId, context.tenantId, context.userId],
      );
      if (!targetRows.rows[0]) return { ok: false, reason: "not_writable" };
      const target = mapObjectImportTarget(targetRows.rows[0]);
      if (target.caseId !== input.caseId || (target.targetType !== "party" && target.targetType !== "property")) return { ok: false, reason: "not_writable" };
      const table = target.targetType === "party" ? "clients" : "properties";
      const personRows = await client.query(`SELECT * FROM ${table} WHERE id=$1 AND tenant_id=$2 FOR UPDATE`, [target.targetId, context.tenantId]);
      const fieldRows = await client.query(
        "SELECT * FROM object_import_fields WHERE id=$1 AND object_import_target_id=$2 AND tenant_id=$3 FOR UPDATE",
        [review.fieldId, target.id, context.tenantId],
      );
      if (!personRows.rows[0] || !fieldRows.rows[0]) return { ok: false, reason: "not_writable" };
      const person = target.targetType === "party" ? mapClient(personRows.rows[0]) : mapProperty(personRows.rows[0]);
      const field = mapObjectImportCandidate(fieldRows.rows[0]);
      if (
        person.lifecycleStatus === "archived" ||
        !resolveRecordVisibility(context, person).canWrite ||
        !(target.targetType === "party"
          ? readCaseAssociationDraft(caseItem.confirmedDataJson).parties.some((item) => item.partyId === person.id)
          : readCaseAssociationDraft(caseItem.confirmedDataJson).primaryPropertyId === person.id)
      ) return { ok: false, reason: "not_writable" };
      if (!await hasObjectImportSource(client, target, field)) return { ok: false, reason: "not_writable" };
      const validated = validateObjectImportReview(review, target, field, person as unknown as Record<string, unknown>);
      if (!validated.ok) return validated;
      if (review.caseFieldValue !== undefined && review.caseFieldValue.trim() !== validated.value) return { ok: false, reason: "invalid_value" };
      if (validated.scope === "case") {
        const existingCaseValue = typeof caseItem.confirmedDataJson[validated.key] === "string" ? String(caseItem.confirmedDataJson[validated.key]).trim() : "";
        if (review.decision === "confirm" && existingCaseValue && existingCaseValue !== validated.value) return { ok: false, reason: "conflict" };
      }
      const mutableRecord = person as unknown as Record<string, unknown>;
      const businessUpdate = validated.scope === "object" && target.targetType === "property"
        ? prepareObjectImportPropertyBusinessUpdate(mutableRecord, validated.key, validated.recordValue)
        : undefined;
      const column = validated.scope === "object" ? objectImportColumn(target.targetType, validated.key) : undefined;
      if (validated.scope === "object" && !businessUpdate && !column) return { ok: false, reason: "invalid_value" };
      const before = validated.scope === "case"
        ? caseItem.confirmedDataJson[validated.key]
        : target.targetType === "property"
          ? getObjectImportPropertyRecordValue(mutableRecord, validated.key)
          : mutableRecord[validated.key];
      if (review.decision === "confirm" && validated.scope === "object") {
        const updatedPerson = businessUpdate
          ? businessUpdate.legacyColumn
            ? await client.query(
              `UPDATE ${table} SET ${businessUpdate.legacyColumn}=$1,business_fields=$2::jsonb WHERE id=$3 AND tenant_id=$4 RETURNING *`,
              [validated.recordValue, JSON.stringify(businessUpdate.businessFields), person.id, context.tenantId],
            )
            : await client.query(
              `UPDATE ${table} SET business_fields=$1::jsonb WHERE id=$2 AND tenant_id=$3 RETURNING *`,
              [JSON.stringify(businessUpdate.businessFields), person.id, context.tenantId],
            )
          : await client.query(`UPDATE ${table} SET ${column}=$1${target.targetType === "party" ? ",updated_at=NOW()" : ""} WHERE id=$2 AND tenant_id=$3 RETURNING *`, [validated.recordValue, person.id, context.tenantId]);
        if (!updatedPerson.rows[0]) throw new Error("object_import_record_not_updated");
        // Fingerprint the same mapped row that the next request will read.
        // This is essential for SQL DATE values: constructing a UTC Date here
        // would differ from mapClient's local calendar-date representation.
        Object.assign(mutableRecord, target.targetType === "party" ? mapClient(updatedPerson.rows[0]) : mapProperty(updatedPerson.rows[0]));
      }
      await client.query(
        "UPDATE object_import_fields SET final_value=$1,final_source='human',status=$2,confirmed_by_user_id=$3,confirmed_at=NOW() WHERE id=$4 AND tenant_id=$5",
        [review.decision === "confirm" ? validated.value : null, review.decision === "confirm" ? "confirmed" : "rejected", context.userId, field.id, context.tenantId],
      );
      const targetVersion = validated.scope === "object" ? buildObjectVersionFingerprint(mutableRecord) : target.targetVersion;
      await client.query(
        `UPDATE object_import_targets SET target_version=$1,status=${objectImportTargetStatusSql()},updated_at=NOW() WHERE id=$2 AND tenant_id=$3`,
        [targetVersion, target.id, context.tenantId],
      );
      await client.query(
        "INSERT INTO audit_logs (id,tenant_id,user_id,actor_id,action,target_type,target_id,message,context_json,created_at) VALUES ($1,$2,$3,$3,$4,$8,$5,$6,$7::jsonb,NOW())",
        [genId("audit"), context.tenantId, context.userId, `object_import_${review.decision}`, validated.scope === "case" ? target.caseId : person.id, "Object import field reviewed", JSON.stringify({ importTargetId: target.id, fieldKey: validated.key, before: before ?? null, after: review.decision === "confirm" ? validated.recordValue : before ?? null }), validated.scope === "case" ? "case" : target.targetType === "party" ? "client" : "property"],
      );
      objectReview = { ok: true, caseId: target.caseId, targetId: target.targetId, targetVersion };
    }

    const confirmedDataJson = recordObjectImportManualCaseClears(caseItem.confirmedDataJson, input.confirmedDataJson);
    const result = await client.query(
      `UPDATE brokerage_cases SET confirmed_data_json=$3, updated_at=NOW()
       WHERE id=$1 AND tenant_id=$2 AND current_owner_user_id=$4 AND owner_resolution_status='resolved'
       RETURNING *`,
      [input.caseId, context.tenantId, JSON.stringify(confirmedDataJson), context.userId],
    );
    // A rejected final write must roll back earlier object/candidate/audit writes.
    if (!result.rows[0]) throw new Error("case_workbench_write_not_applied");
    return { ok: true, brokerageCase: mapBrokerageCase(result.rows[0]), objectReview };
  });
}

export async function saveBrokerageCaseExtractionReview(input: {
  tenantId?: string;
  userId: string;
  caseId?: string;
  preventDuplicateTitle?: boolean;
  caseType: BrokerageCaseType;
  caseTitle: string;
  primaryPropertyId?: string;
  status?: BrokerageCaseStatus;
  confirmedDataJson: Record<string, unknown>;
  sourceImportJobIds: string[];
  reviewItems: Array<Omit<ExtractionReviewItem, "id" | "tenantId" | "userId" | "caseId" | "createdAt">>;
  entryRequest?: { requestKey: string; claimToken: string };
}): Promise<BrokerageCase> {
  await ensureSchema();
  const nowIso = new Date().toISOString();
  const caseId = input.caseId ?? genId("case");
  const tenantId = resolveTenantId(input.tenantId);
  const sourceImportJobIds = [...new Set(input.sourceImportJobIds)];
  const caseResult = await withTransaction(async (client) => {
    if (input.entryRequest) {
      const fence = await client.query(
        `SELECT 1
           FROM entry_request_claims
          WHERE tenant_id=$1 AND user_id=$2 AND request_key=$3 AND target_type='case'
            AND state='claimed' AND claim_token=$4
          FOR UPDATE`,
        [tenantId, input.userId, input.entryRequest.requestKey.trim(), input.entryRequest.claimToken.trim()],
      );
      if (!fence.rows[0]) throw new Error("entry_request_claim_fenced");
    }
    const visibilityScope = await resolveMemberVisibilityScope(tenantId, input.userId, "case", client);
    const existing = input.caseId
      ? await client.query("SELECT id FROM brokerage_cases WHERE id = $1 AND current_owner_user_id = $2 AND tenant_id = $3 AND owner_resolution_status = 'resolved' LIMIT 1", [
          input.caseId,
          input.userId,
          tenantId,
        ])
      : { rows: [] };
    if (!existing.rows.length && input.preventDuplicateTitle && input.caseTitle.trim()) {
      const normalizedTitle = input.caseTitle.trim().toLocaleLowerCase();
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`${tenantId}|${normalizedTitle}`]);
      const duplicate = await client.query(
        "SELECT id FROM brokerage_cases WHERE tenant_id=$1 AND lower(trim(case_title))=lower(trim($2)) AND lifecycle_status='active' LIMIT 1",
        [tenantId, input.caseTitle.trim()],
      );
      if (duplicate.rows[0]) throw new Error("case_title_duplicate");
    }
    const result =
      existing.rows.length > 0
        ? await client.query(
            `UPDATE brokerage_cases
             SET case_type = $4, case_title = $5, primary_property_id = $6, status = $7,
                 confirmed_data_json = $8, source_import_job_ids = $9, updated_at = NOW()
             WHERE id = $1 AND current_owner_user_id = $2 AND tenant_id = $3
               AND owner_resolution_status = 'resolved'
             RETURNING *`,
            [
              caseId,
              input.userId,
              tenantId,
              input.caseType,
              input.caseTitle.trim() || "抽出確認案件",
              input.primaryPropertyId ?? null,
              input.status ?? "reviewed",
              JSON.stringify(input.confirmedDataJson),
              sourceImportJobIds,
            ]
          )
        : await client.query(
            `INSERT INTO brokerage_cases (
              id, tenant_id, user_id, case_type, case_title, primary_property_id, status,
              confirmed_data_json, source_import_job_ids, created_by_user_id, current_owner_user_id,
              visibility_scope, owner_resolution_status, created_at, updated_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW(),NOW())
             RETURNING *`,
            [
              caseId,
              tenantId,
              input.userId,
              input.caseType,
              input.caseTitle.trim() || "抽出確認案件",
              input.primaryPropertyId ?? null,
              input.status ?? "reviewed",
              JSON.stringify(input.confirmedDataJson),
              sourceImportJobIds,
              input.userId,
              input.userId,
              visibilityScope,
              "resolved",
            ]
          );

    await client.query("DELETE FROM extraction_review_items WHERE case_id = $1 AND tenant_id = $2", [caseId, tenantId]);
    for (const item of input.reviewItems) {
      await client.query(
        `INSERT INTO extraction_review_items (
          id, tenant_id, user_id, case_id, import_job_id, field_key, label,
          extracted_value, normalized_value, edited_value, final_value,
          source_sheet, source_cell, source_range, method, confidence, review_status,
          source_file_hash, template_version, reviewed_by_id, reviewed_at, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
        [
          genId("review"),
          tenantId,
          input.userId,
          caseId,
          item.importJobId,
          item.fieldKey,
          item.label,
          item.extractedValue,
          item.normalizedValue,
          item.editedValue ?? null,
          item.finalValue ?? null,
          item.sourceSheet,
          item.sourceCell ?? null,
          item.sourceRange ?? null,
          item.method,
          item.confidence,
          item.reviewStatus,
          item.sourceFileHash,
          item.templateVersion,
          item.reviewedById ?? null,
          item.reviewedAt,
          nowIso,
        ]
      );
    }

    return result.rows[0];
  });
  return mapBrokerageCase(caseResult);
}

export async function mergeBrokerageCaseExtractionReview(input: {
  tenantId?: string;
  userId: string;
  caseId: string;
  confirmedDataJson: Record<string, unknown>;
  sourceImportJobIds: string[];
  replaceImportJobIds: string[];
  reviewItems: Array<Omit<ExtractionReviewItem, "id" | "tenantId" | "userId" | "caseId" | "createdAt">>;
}): Promise<BrokerageCase | null> {
  await ensureSchema();
  const nowIso = new Date().toISOString();
  const tenantId = resolveTenantId(input.tenantId);
  const sourceImportJobIds = [...new Set(input.sourceImportJobIds)];
  const replaceImportJobIds = [...new Set(input.replaceImportJobIds)];
  const caseResult = await withTransaction(async (client) => {
    const result = await client.query(
      `UPDATE brokerage_cases
       SET confirmed_data_json = $3, source_import_job_ids = $4, updated_at = NOW()
       WHERE id = $1 AND current_owner_user_id = $2 AND tenant_id = $5
         AND owner_resolution_status = 'resolved'
       RETURNING *`,
      [input.caseId, input.userId, JSON.stringify(input.confirmedDataJson), sourceImportJobIds, tenantId],
    );
    if (!result.rows[0]) return null;

    if (replaceImportJobIds.length > 0) {
      await client.query(
        `DELETE FROM extraction_review_items
         WHERE case_id = $1 AND user_id = $2 AND tenant_id = $3 AND import_job_id = ANY($4)`,
        [input.caseId, input.userId, tenantId, replaceImportJobIds],
      );
    }

    for (const item of input.reviewItems) {
      await client.query(
        `INSERT INTO extraction_review_items (
          id, tenant_id, user_id, case_id, import_job_id, field_key, label,
          extracted_value, normalized_value, edited_value, final_value,
          source_sheet, source_cell, source_range, method, confidence, review_status,
          source_file_hash, template_version, reviewed_by_id, reviewed_at, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
        [
          genId("review"),
          tenantId,
          input.userId,
          input.caseId,
          item.importJobId,
          item.fieldKey,
          item.label,
          item.extractedValue,
          item.normalizedValue,
          item.editedValue ?? null,
          item.finalValue ?? null,
          item.sourceSheet,
          item.sourceCell ?? null,
          item.sourceRange ?? null,
          item.method,
          item.confidence,
          item.reviewStatus,
          item.sourceFileHash,
          item.templateVersion,
          item.reviewedById ?? null,
          item.reviewedAt,
          nowIso,
        ],
      );
    }

    return result.rows[0];
  });
  return caseResult ? mapBrokerageCase(caseResult) : null;
}

export async function rollbackBrokerageCaseMerge(input: {
  tenantId?: string;
  userId: string;
  caseId: string;
  restoredConfirmedDataJson: Record<string, unknown>;
  restoredSourceImportJobIds: string[];
  splitCaseTitle: string;
  splitCaseId?: string;
  splitConfirmedDataJson: Record<string, unknown>;
  splitSourceImportJobIds: string[];
  splitReviewItems: Array<Omit<ExtractionReviewItem, "id" | "tenantId" | "userId" | "caseId" | "createdAt">>;
  removeImportJobIds: string[];
}): Promise<{ restoredCase: BrokerageCase; splitCase: BrokerageCase } | null> {
  await ensureSchema();
  const nowIso = new Date().toISOString();
  const tenantId = resolveTenantId(input.tenantId);
  const splitCaseId = input.splitCaseId ?? genId("case");
  const removeImportJobIds = [...new Set(input.removeImportJobIds)];
  const result = await withTransaction(async (client) => {
    const restoredResult = await client.query(
      `UPDATE brokerage_cases
       SET confirmed_data_json = $3, source_import_job_ids = $4, updated_at = NOW()
       WHERE id = $1 AND current_owner_user_id = $2 AND tenant_id = $5
         AND owner_resolution_status = 'resolved'
       RETURNING *`,
      [
        input.caseId,
        input.userId,
        JSON.stringify(input.restoredConfirmedDataJson),
        [...new Set(input.restoredSourceImportJobIds)],
        tenantId,
      ],
    );
    if (!restoredResult.rows[0]) return null;

    if (removeImportJobIds.length > 0) {
      await client.query(
        `DELETE FROM extraction_review_items
         WHERE case_id = $1 AND user_id = $2 AND tenant_id = $3 AND import_job_id = ANY($4)`,
        [input.caseId, input.userId, tenantId, removeImportJobIds],
      );
    }

    const splitResult = await client.query(
      `INSERT INTO brokerage_cases (
        id, tenant_id, user_id, case_type, case_title, primary_property_id, status,
        confirmed_data_json, source_import_job_ids,
        created_by_user_id, current_owner_user_id, visibility_scope, owner_resolution_status,
        created_at, updated_at
       )
       SELECT $1, tenant_id, user_id, case_type, $5, primary_property_id, 'reviewed',
              $6, $7, created_by_user_id, current_owner_user_id, visibility_scope, owner_resolution_status,
              NOW(), NOW()
       FROM brokerage_cases
       WHERE id = $2 AND current_owner_user_id = $3 AND tenant_id = $4
         AND owner_resolution_status = 'resolved'
       RETURNING *`,
      [
        splitCaseId,
        input.caseId,
        input.userId,
        tenantId,
        input.splitCaseTitle.trim() || "分離した抽出確認案件",
        JSON.stringify(input.splitConfirmedDataJson),
        [...new Set(input.splitSourceImportJobIds)],
      ],
    );

    for (const item of input.splitReviewItems) {
      await client.query(
        `INSERT INTO extraction_review_items (
          id, tenant_id, user_id, case_id, import_job_id, field_key, label,
          extracted_value, normalized_value, edited_value, final_value,
          source_sheet, source_cell, source_range, method, confidence, review_status,
          source_file_hash, template_version, reviewed_by_id, reviewed_at, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
        [
          genId("review"),
          tenantId,
          input.userId,
          splitCaseId,
          item.importJobId,
          item.fieldKey,
          item.label,
          item.extractedValue,
          item.normalizedValue,
          item.editedValue ?? null,
          item.finalValue ?? null,
          item.sourceSheet,
          item.sourceCell ?? null,
          item.sourceRange ?? null,
          item.method,
          item.confidence,
          item.reviewStatus,
          item.sourceFileHash,
          item.templateVersion,
          item.reviewedById ?? null,
          item.reviewedAt,
          nowIso,
        ],
      );
    }

    return {
      restoredCase: restoredResult.rows[0],
      splitCase: splitResult.rows[0],
    };
  });
  return result
    ? {
        restoredCase: mapBrokerageCase(result.restoredCase),
        splitCase: mapBrokerageCase(result.splitCase),
      }
    : null;
}

export async function listExtractionReviewItems(input: {
  tenantId?: string;
  userId: string;
  caseId: string;
}): Promise<ExtractionReviewItem[]> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `SELECT * FROM extraction_review_items
     WHERE user_id = $1 AND case_id = $2 AND tenant_id = $3
     ORDER BY created_at ASC`,
    [input.userId, input.caseId, scopeTenantId]
  );
  return result.rows.map(mapExtractionReviewItem);
}

export async function addCorrectionEvents(input: {
  tenantId?: string;
  userId: string;
  events: Array<Omit<CorrectionEvent, "id" | "tenantId" | "userId" | "createdAt">>;
}): Promise<CorrectionEvent[]> {
  await ensureSchema();
  if (input.events.length === 0) return [];
  const tenantId = resolveTenantId(input.tenantId);

  const result = await withTransaction(async (client) => {
    const rows: Record<string, unknown>[] = [];
    for (const event of input.events) {
      const insertResult = await client.query(
        `INSERT INTO correction_events (
          id, tenant_id, user_id, case_id, trigger, field_key, field_label,
          ai_value, confirmed_value, change_type, source_import_job_id, source_location,
          extraction_method, confidence_before, template_id, scope_candidate, source_evidence_json
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb)
        RETURNING *`,
        [
          genId("correction"),
          tenantId,
          input.userId,
          event.caseId,
          event.trigger,
          event.fieldKey,
          event.fieldLabel,
          event.aiValue ?? null,
          event.confirmedValue ?? null,
          event.changeType,
          event.sourceImportJobId ?? null,
          event.sourceLocation ?? null,
          event.extractionMethod ?? null,
          event.confidenceBefore ?? null,
          event.templateId ?? null,
          event.scopeCandidate,
          event.sourceEvidenceJson ? JSON.stringify(event.sourceEvidenceJson) : null,
        ],
      );
      rows.push(insertResult.rows[0]);
    }
    return rows;
  });

  return result.map(mapCorrectionEvent);
}

export async function listCorrectionEvents(input: {
  tenantId?: string;
  userId: string;
  caseId?: string;
  limit?: number;
}): Promise<CorrectionEvent[]> {
  await ensureSchema();
  const limit = Math.max(1, Math.min(input.limit ?? 50, 200));
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = input.caseId
    ? await getPool().query(
        `SELECT * FROM correction_events
         WHERE user_id = $1 AND case_id = $2 AND tenant_id = $3
         ORDER BY created_at DESC
         LIMIT $4`,
        [input.userId, input.caseId, scopeTenantId, limit],
      )
    : await getPool().query(
        `SELECT * FROM correction_events
         WHERE user_id = $1 AND tenant_id = $2
         ORDER BY created_at DESC
         LIMIT $3`,
        [input.userId, scopeTenantId, limit],
      );
  return result.rows.map(mapCorrectionEvent);
}

export async function addAiExperienceDrafts(input: {
  tenantId?: string;
  userId: string;
  drafts: Array<
    Omit<AiExperienceDraft, "id" | "tenantId" | "userId" | "status" | "createdAt" | "updatedAt"> & {
      status?: AiExperienceDraftStatus;
    }
  >;
}): Promise<AiExperienceDraft[]> {
  await ensureSchema();
  if (input.drafts.length === 0) return [];
  const tenantId = resolveTenantId(input.tenantId);

  const result = await withTransaction(async (client) => {
    const rows: Record<string, unknown>[] = [];
    for (const draft of input.drafts) {
      const insertResult = await client.query(
        `INSERT INTO ai_experience_drafts (
          id, tenant_id, user_id, status, title, body_markdown, event_ids,
          field_key, template_id, change_type, scope_candidate, evidence_summary_json
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
        RETURNING *`,
        [
          genId("experience"),
          tenantId,
          input.userId,
          draft.status ?? "draft",
          draft.title,
          draft.bodyMarkdown,
          draft.eventIds,
          draft.fieldKey ?? null,
          draft.templateId ?? null,
          draft.changeType,
          draft.scopeCandidate,
          draft.evidenceSummaryJson ? JSON.stringify(draft.evidenceSummaryJson) : null,
        ],
      );
      rows.push(insertResult.rows[0]);
    }
    return rows;
  });

  return result.map(mapAiExperienceDraft);
}

export async function listAiExperienceDrafts(input: {
  tenantId?: string;
  userId: string;
  status?: AiExperienceDraftStatus;
  limit?: number;
}): Promise<AiExperienceDraft[]> {
  await ensureSchema();
  const limit = Math.max(1, Math.min(input.limit ?? 50, 200));
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = input.status
    ? await getPool().query(
        `SELECT * FROM ai_experience_drafts
         WHERE user_id = $1 AND status = $2 AND tenant_id = $3
         ORDER BY created_at DESC
         LIMIT $4`,
        [input.userId, input.status, scopeTenantId, limit],
      )
    : await getPool().query(
        `SELECT * FROM ai_experience_drafts
         WHERE user_id = $1 AND tenant_id = $2
         ORDER BY created_at DESC
         LIMIT $3`,
        [input.userId, scopeTenantId, limit],
      );
  return result.rows.map(mapAiExperienceDraft);
}

export async function updateAiExperienceDraftStatus(input: {
  tenantId?: string;
  userId: string;
  draftId: string;
  status: AiExperienceDraftStatus;
}): Promise<AiExperienceDraft | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `UPDATE ai_experience_drafts
     SET status = $3, updated_at = NOW()
     WHERE user_id = $1 AND id = $2 AND tenant_id = $4
     RETURNING *`,
    [input.userId, input.draftId, input.status, scopeTenantId],
  );
  return result.rows[0] ? mapAiExperienceDraft(result.rows[0]) : null;
}

export async function getGuaranteeApplicationDraft(input: {
  tenantId?: string;
  userId: string;
  caseId: string;
  templateId: string;
}): Promise<GuaranteeApplicationDraft | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `SELECT * FROM guarantee_application_drafts
     WHERE case_id = $1 AND template_id = $2
       AND tenant_id = $3
     ORDER BY updated_at DESC
     LIMIT 1`,
    [input.caseId, input.templateId, scopeTenantId],
  );
  return result.rows[0] ? mapGuaranteeApplicationDraft(result.rows[0]) : null;
}

export async function listGuaranteeApplicationDrafts(input: {
  tenantId?: string;
  userId: string;
  caseIds: string[];
  templateIds: string[];
}): Promise<GuaranteeApplicationDraft[]> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const caseIds = [...new Set(input.caseIds.map((value) => value.trim()).filter(Boolean))];
  const templateIds = [...new Set(input.templateIds.map((value) => value.trim()).filter(Boolean))];
  if (caseIds.length === 0 || templateIds.length === 0) return [];

  const result = await getPool().query(
    `SELECT * FROM guarantee_application_drafts
     WHERE tenant_id = $1
       AND case_id = ANY($2::text[])
       AND template_id = ANY($3::text[])
     ORDER BY updated_at DESC`,
    [scopeTenantId, caseIds, templateIds],
  );
  return result.rows.map(mapGuaranteeApplicationDraft);
}

export async function saveGuaranteeApplicationDraft(input: {
  tenantId?: string;
  userId: string;
  caseId: string;
  templateId: string;
  companyCode: GuaranteeApplicationDraft["companyCode"];
  status: GuaranteeApplicationDraftStatus;
  fieldValuesJson: Record<string, unknown>;
  fieldStatusesJson?: Record<string, string>;
  lastReviewedAt?: Date;
}): Promise<GuaranteeApplicationDraft> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  return withTransaction(async (client) => {
    // Serialize first-save races on the product ownership key. The record is
    // tenant + case + logical form; the latest user id is provenance only.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`guarantee-application:${scopeTenantId}:${input.caseId}:${input.templateId}`]);
    const existing = await client.query(
      `SELECT id FROM guarantee_application_drafts
       WHERE tenant_id = $1 AND case_id = $2 AND template_id = $3
       ORDER BY updated_at DESC LIMIT 1`,
      [scopeTenantId, input.caseId, input.templateId],
    );
    const id = `draft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const result = existing.rows[0]
      ? await client.query(
        `UPDATE guarantee_application_drafts
         SET user_id = $2, company_code = $3, status = $4,
             field_values_json = $5, field_statuses_json = $6,
             last_reviewed_at = $7, updated_at = NOW()
         WHERE id = $1 AND tenant_id = $8
         RETURNING *`,
        [existing.rows[0].id, input.userId, input.companyCode, input.status, JSON.stringify(input.fieldValuesJson), JSON.stringify(input.fieldStatusesJson ?? {}), input.lastReviewedAt ?? null, scopeTenantId],
      )
      : await client.query(
      `INSERT INTO guarantee_application_drafts (
         id, tenant_id, user_id, case_id, template_id, company_code, status,
         field_values_json, field_statuses_json, last_reviewed_at, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
       RETURNING *`,
      [
        id,
        scopeTenantId,
        input.userId,
        input.caseId,
        input.templateId,
        input.companyCode,
        input.status,
        JSON.stringify(input.fieldValuesJson),
        JSON.stringify(input.fieldStatusesJson ?? {}),
        input.lastReviewedAt ?? null,
      ],
      );
    return mapGuaranteeApplicationDraft(result.rows[0]);
  });
}

export async function listAttachments(input: {
  tenantId?: string;
  userId: string;
  targetType?: AttachmentTargetType;
  targetId?: string;
  limit?: number;
}): Promise<Attachment[]> {
  await ensureSchema();
  const limit = input.limit ?? 100;
  const scopeTenantId = resolveTenantId(input.tenantId);
  const values: Array<string | number> = [input.userId, scopeTenantId];
  const filters: string[] = ["user_id = $1", "tenant_id = $2"];
  let idx = 3;
  if (input.targetType) {
    filters.push(`target_type = $${idx}`);
    values.push(input.targetType);
    idx += 1;
  }
  if (input.targetId) {
    filters.push(`target_id = $${idx}`);
    values.push(input.targetId);
    idx += 1;
  }
  values.push(limit);
  const result = await getPool().query(
    `SELECT * FROM attachments
     WHERE ${filters.join(" AND ")}
     ORDER BY uploaded_at DESC
     LIMIT $${idx}`,
    values
  );
  return result.rows.map(mapAttachment);
}

export async function getAttachmentById(input: {
  tenantId?: string;
  userId: string;
  id: string;
}): Promise<Attachment | undefined> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `SELECT * FROM attachments WHERE id = $1 AND user_id = $2 AND tenant_id = $3 LIMIT 1`,
    [input.id, input.userId, scopeTenantId],
  );
  return result.rows[0] ? mapAttachment(result.rows[0]) : undefined;
}

/** W9.3 parent-bound attachment lookup; parent visibility is checked by the caller. */
export async function getAttachmentByIdForTenant(input: { tenantId?: string; id: string }): Promise<Attachment | undefined> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(`SELECT * FROM attachments WHERE id = $1 AND tenant_id = $2 LIMIT 1`, [input.id, scopeTenantId]);
  return result.rows[0] ? mapAttachment(result.rows[0]) : undefined;
}

export async function listAttachmentLinks(input: {
  tenantId?: string;
  attachmentId?: string;
  targetType?: ObjectAttachmentTargetType;
  targetId?: string;
  limit?: number;
}): Promise<AttachmentLink[]> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const filters = ["tenant_id = $1"];
  const values: Array<string | number> = [scopeTenantId];
  if (input.attachmentId) { values.push(input.attachmentId); filters.push(`attachment_id = $${values.length}`); }
  if (input.targetType) { values.push(input.targetType); filters.push(`target_type = $${values.length}`); }
  if (input.targetId) { values.push(input.targetId); filters.push(`target_id = $${values.length}`); }
  values.push(input.limit ?? 100);
  const result = await getPool().query(
    `SELECT * FROM attachment_links WHERE ${filters.join(" AND ")} ORDER BY created_at DESC LIMIT $${values.length}`,
    values,
  );
  return result.rows.map(mapAttachmentLink);
}

export async function linkAttachmentToObject(input: {
  tenantId?: string;
  attachmentId: string;
  targetType: ObjectAttachmentTargetType;
  targetId: string;
  category: ObjectAttachmentCategory;
  sourceImportJobId?: string;
  createdByUserId: string;
}): Promise<AttachmentLink> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `INSERT INTO attachment_links (
       id, tenant_id, attachment_id, target_type, target_id, category,
       source_import_job_id, created_by_user_id, created_at
     )
     SELECT $1,$2,attachment.id,$3,$4,$5,$6,$7,NOW()
       FROM attachments AS attachment
      WHERE attachment.id=$8 AND attachment.tenant_id=$2
     ON CONFLICT (tenant_id, attachment_id, target_type, target_id)
     DO UPDATE SET category=EXCLUDED.category,
       source_import_job_id=COALESCE(EXCLUDED.source_import_job_id, attachment_links.source_import_job_id)
     RETURNING *`,
    [genId("attlink"), scopeTenantId, input.targetType, input.targetId.trim(), input.category,
      input.sourceImportJobId?.trim() || null, input.createdByUserId, input.attachmentId],
  );
  if (!result.rows[0]) throw new Error("attachment_not_found");
  return mapAttachmentLink(result.rows[0]);
}

export async function addAttachment(input: {
  tenantId?: string;
  userId: string;
  targetType: AttachmentTargetType;
  targetId: string;
  fileName: string;
  fileType?: string;
  fileSizeBytes?: number;
  storagePath?: string;
  dedupeKey?: string;
}): Promise<Attachment> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const dedupeKey = input.dedupeKey?.trim();
  const dedupeMarker = dedupeKey ? `?entryRequest=${encodeURIComponent(dedupeKey)}` : "";
  const write = async (client: Pick<PoolClient, "query">) => {
    if (dedupeMarker) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`${scopeTenantId}|${input.targetType}|${input.targetId}|${dedupeMarker}`]);
      const existing = await client.query(
        `SELECT * FROM attachments
          WHERE tenant_id=$1 AND user_id=$2 AND target_type=$3 AND target_id=$4
            AND RIGHT(storage_path, LENGTH($5))=$5
          LIMIT 1`,
        [scopeTenantId, input.userId, input.targetType, input.targetId, dedupeMarker],
      );
      if (existing.rows[0]) return mapAttachment(existing.rows[0]);
    }
    const result = await client.query(
      `INSERT INTO attachments (
        id, tenant_id, user_id, target_type, target_id, file_name, file_type, file_size_bytes, storage_path, uploaded_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
      RETURNING *`,
      [
        genId("att"),
        scopeTenantId,
        input.userId,
        input.targetType,
        input.targetId,
        input.fileName.trim(),
        input.fileType?.trim() || null,
        input.fileSizeBytes ?? null,
        input.storagePath?.trim() ? `${input.storagePath.trim()}${dedupeMarker}` : dedupeMarker || null,
      ]
    );
    return mapAttachment(result.rows[0]);
  };
  return dedupeMarker ? withTransaction(write) : write(getPool());
}

export async function addPrivateAttachment(input: {
  tenantId?: string;
  userId: string;
  targetType: AttachmentTargetType;
  targetId: string;
  fileName: string;
  fileType?: string;
  content: Buffer;
  /** Stable only for one entry intent/file slot; a new user upload gets a new key. */
  dedupeKey?: string;
}): Promise<Attachment> {
  await ensureSchema();
  if (input.content.length > 10 * 1024 * 1024) {
    throw new Error("private attachment exceeds the 10 MB public-beta limit");
  }
  const scopeTenantId = resolveTenantId(input.tenantId);
  const attachmentId = genId("att");
  const contentDigest = createHash("sha256").update(input.content).digest("hex");
  const dedupeKey = input.dedupeKey?.trim();
  const dedupeMarker = dedupeKey ? `?entryRequest=${encodeURIComponent(dedupeKey)}&digest=${contentDigest}` : "";
  return withTransaction(async (client) => {
    // A stale worker can wake after the claim fence moved. Serialize by
    // target+digest before creating the blob so a retry can only link the one
    // durable original, even when both workers race before either links it.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`${scopeTenantId}|${input.targetType}|${input.targetId}|${dedupeMarker || attachmentId}`]);
    if (dedupeMarker) {
      const existing = await client.query(
        `SELECT a.*
           FROM attachments a
          WHERE a.tenant_id=$1 AND a.user_id=$2 AND a.target_type=$3 AND a.target_id=$4
            AND RIGHT(a.storage_path, LENGTH($5))=$5
          LIMIT 1`,
        [scopeTenantId, input.userId, input.targetType, input.targetId, dedupeMarker],
      );
      if (existing.rows[0]) return mapAttachment(existing.rows[0]);
    }
    const attachmentResult = await client.query(
      `INSERT INTO attachments (
        id, tenant_id, user_id, target_type, target_id, file_name, file_type, file_size_bytes, storage_path, uploaded_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
      RETURNING *`,
      [
        attachmentId,
        scopeTenantId,
        input.userId,
        input.targetType,
        input.targetId,
        input.fileName.trim(),
        input.fileType?.trim() || null,
        input.content.length,
        `postgres-private://${scopeTenantId}/${attachmentId}${dedupeMarker}`,
      ],
    );
    await client.query(
      `INSERT INTO private_attachment_blobs (attachment_id, tenant_id, content, sha256)
       VALUES ($1,$2,$3,$4)`,
      [attachmentId, scopeTenantId, input.content, contentDigest],
    );
    return mapAttachment(attachmentResult.rows[0]);
  });
}

function mapEntryUploadStaging(row: Record<string, unknown>): EntryUploadStagingRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    userId: String(row.user_id),
    fileName: String(row.file_name),
    ...(row.file_type ? { fileType: String(row.file_type) } : {}),
    fileSizeBytes: Number(row.file_size_bytes),
    sha256: String(row.sha256),
    chunkSizeBytes: Number(row.chunk_size_bytes),
    chunkCount: Number(row.chunk_count),
    status: row.status as EntryUploadStagingRecord["status"],
    ...(row.consumed_request_key ? { consumedRequestKey: String(row.consumed_request_key) } : {}),
    expiresAt: new Date(String(row.expires_at)),
    createdAt: new Date(String(row.created_at)),
    updatedAt: new Date(String(row.updated_at)),
  };
}

function validateEntryUploadStagingMetadata(input: CreateEntryUploadStagingInput) {
  const fileName = input.fileName.normalize("NFC").trim();
  const fileSizeBytes = Number(input.fileSizeBytes);
  const chunkCount = Number(input.chunkCount);
  const sha256 = input.sha256.trim().toLowerCase();
  if (!input.userId.trim() || !fileName || fileName === "." || fileName === ".." || fileName.length > 255 || /[\\/\u0000-\u001f\u007f]/u.test(fileName)
    || !Number.isSafeInteger(fileSizeBytes) || fileSizeBytes <= 0 || fileSizeBytes > ENTRY_UPLOAD_STAGING_MAX_FILE_BYTES
    || !Number.isSafeInteger(chunkCount) || chunkCount < 1
    || chunkCount !== Math.ceil(fileSizeBytes / ENTRY_UPLOAD_CHUNK_SIZE_BYTES)
    || !/^[a-f0-9]{64}$/.test(sha256)) throw new Error("entry_upload_staging_invalid_metadata");
  return { fileName, fileSizeBytes, chunkCount, sha256 };
}

export async function createEntryUploadStaging(input: CreateEntryUploadStagingInput): Promise<EntryUploadStagingRecord> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  const metadata = validateEntryUploadStagingMetadata(input);
  const userId = input.userId.trim();
  return withTransaction(async (client) => {
    // Serialize quota checks per tenant/user. Without this lock two concurrent
    // init requests could each observe spare quota and exceed the cap.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`entry-upload-staging:${tenantId}:${userId}`]);
    const active = await client.query<{ active_files: string; active_bytes: string }>(
      `SELECT COUNT(*)::text AS active_files, COALESCE(SUM(file_size_bytes), 0)::text AS active_bytes
         FROM entry_upload_staging
        WHERE tenant_id=$1 AND user_id=$2 AND status <> 'consumed' AND expires_at > NOW()`,
      [tenantId, userId],
    );
    const activeFiles = Number(active.rows[0]?.active_files ?? 0);
    const activeBytes = Number(active.rows[0]?.active_bytes ?? 0);
    if (activeFiles >= ENTRY_UPLOAD_STAGING_MAX_ACTIVE_FILES || activeBytes + metadata.fileSizeBytes > ENTRY_UPLOAD_STAGING_MAX_ACTIVE_BYTES) {
      throw new Error("entry_upload_staging_quota_exceeded");
    }
    const result = await client.query(
      `INSERT INTO entry_upload_staging
        (id, tenant_id, user_id, file_name, file_type, file_size_bytes, sha256,
         chunk_size_bytes, chunk_count, status, expires_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'open',NOW() + ($10 * INTERVAL '1 millisecond'),NOW(),NOW())
       RETURNING *`,
      [genId("entry_stage"), tenantId, userId, metadata.fileName, input.fileType?.trim() || null,
        metadata.fileSizeBytes, metadata.sha256, ENTRY_UPLOAD_CHUNK_SIZE_BYTES, metadata.chunkCount, ENTRY_UPLOAD_STAGING_TTL_MS],
    );
    return mapEntryUploadStaging(result.rows[0]);
  });
}

async function getEntryUploadStagingForScope(input: EntryUploadStagingScope): Promise<EntryUploadStagingRecord | null> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `SELECT * FROM entry_upload_staging
      WHERE id=$1 AND tenant_id=$2 AND user_id=$3 AND expires_at > NOW()
      LIMIT 1`,
    [input.id.trim(), tenantId, input.userId.trim()],
  );
  return result.rows[0] ? mapEntryUploadStaging(result.rows[0]) : null;
}

export async function putEntryUploadStagingChunk(input: PutEntryUploadStagingChunkInput): Promise<boolean> {
  const record = await getEntryUploadStagingForScope(input);
  if (!record) throw new Error("entry_upload_staging_not_found");
  if (record.status !== "open") throw new Error("entry_upload_staging_not_open");
  const content = Buffer.from(input.content);
  const chunkIndex = Number(input.chunkIndex);
  const digest = input.sha256.trim().toLowerCase();
  const expectedSize = chunkIndex === record.chunkCount - 1
    ? record.fileSizeBytes - (record.chunkCount - 1) * record.chunkSizeBytes
    : record.chunkSizeBytes;
  if (!Number.isSafeInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= record.chunkCount
    || content.length !== expectedSize || content.length > record.chunkSizeBytes
    || createHash("sha256").update(content).digest("hex") !== digest) throw new Error("entry_upload_staging_chunk_invalid");
  const result = await getPool().query(
    `INSERT INTO entry_upload_staging_chunks
      (staging_id, tenant_id, chunk_index, content, sha256, byte_size)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (staging_id, chunk_index) DO NOTHING`,
    [record.id, record.tenantId, chunkIndex, content, digest, content.length],
  );
  if (result.rowCount) return true;
  const existing = await getPool().query(
    `SELECT sha256, byte_size, content FROM entry_upload_staging_chunks
      WHERE staging_id=$1 AND tenant_id=$2 AND chunk_index=$3`,
    [record.id, record.tenantId, chunkIndex],
  );
  const row = existing.rows[0];
  if (!row || String(row.sha256) !== digest || Number(row.byte_size) !== content.length || !Buffer.from(row.content).equals(content)) throw new Error("entry_upload_staging_chunk_conflict");
  return false;
}

export async function completeEntryUploadStaging(input: EntryUploadStagingScope): Promise<EntryUploadStagingRecord> {
  const existing = await getEntryUploadStagingForScope(input);
  if (!existing) throw new Error("entry_upload_staging_not_found");
  if (existing.status === "consumed" || existing.status === "ready") return existing;
  return withTransaction(async (client) => {
    const locked = await client.query(`SELECT * FROM entry_upload_staging WHERE id=$1 AND tenant_id=$2 AND user_id=$3 AND expires_at > NOW() FOR UPDATE`, [existing.id, existing.tenantId, existing.userId]);
    const record = locked.rows[0] ? mapEntryUploadStaging(locked.rows[0]) : null;
    if (!record) throw new Error("entry_upload_staging_not_found");
    if (record.status !== "open") return record;
    const chunks = await client.query(`SELECT chunk_index, content FROM entry_upload_staging_chunks WHERE staging_id=$1 AND tenant_id=$2 ORDER BY chunk_index`, [record.id, record.tenantId]);
    if (chunks.rows.length !== record.chunkCount || chunks.rows.some((row, index) => Number(row.chunk_index) !== index)) throw new Error("entry_upload_staging_missing_chunk");
    const content = Buffer.concat(chunks.rows.map((row) => Buffer.from(row.content)));
    if (content.length !== record.fileSizeBytes || createHash("sha256").update(content).digest("hex") !== record.sha256) throw new Error("entry_upload_staging_hash_mismatch");
    const updated = await client.query(`UPDATE entry_upload_staging SET status='ready', updated_at=NOW() WHERE id=$1 AND tenant_id=$2 RETURNING *`, [record.id, record.tenantId]);
    return mapEntryUploadStaging(updated.rows[0]);
  });
}

export async function readEntryUploadStaging(input: EntryUploadStagingReadInput): Promise<{ record: EntryUploadStagingRecord; content: Buffer } | null> {
  const record = await getEntryUploadStagingForScope(input);
  if (!record || (record.status !== "ready" && !(record.status === "consumed" && input.requestKey && record.consumedRequestKey === input.requestKey.trim()))) return null;
  const result = await getPool().query(`SELECT content FROM entry_upload_staging_chunks WHERE staging_id=$1 AND tenant_id=$2 ORDER BY chunk_index`, [record.id, record.tenantId]);
  return { record, content: Buffer.concat(result.rows.map((row) => Buffer.from(row.content))) };
}

export async function consumeEntryUploadStaging(input: EntryUploadStagingScope & { requestKey: string }): Promise<boolean> {
  const requestKey = input.requestKey.trim();
  if (!requestKey) throw new Error("entry_upload_staging_request_key_required");
  const tenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `UPDATE entry_upload_staging
        SET status='consumed', consumed_request_key=$4, updated_at=NOW()
      WHERE id=$1 AND tenant_id=$2 AND user_id=$3 AND expires_at > NOW() AND status='ready'
      RETURNING id`,
    [input.id.trim(), tenantId, input.userId.trim(), requestKey],
  );
  if (result.rowCount) return true;
  const existing = await getPool().query(`SELECT status, consumed_request_key, expires_at FROM entry_upload_staging WHERE id=$1 AND tenant_id=$2 AND user_id=$3`, [input.id.trim(), tenantId, input.userId.trim()]);
  if (existing.rows[0]?.expires_at && new Date(String(existing.rows[0].expires_at)).getTime() <= Date.now()) throw new Error("entry_upload_staging_expired");
  if (existing.rows[0]?.status === "consumed") return String(existing.rows[0].consumed_request_key ?? "") === requestKey;
  throw new Error("entry_upload_staging_not_ready");
}

export async function discardEntryUploadStaging(input: EntryUploadStagingScope): Promise<boolean> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(`DELETE FROM entry_upload_staging WHERE id=$1 AND tenant_id=$2 AND user_id=$3 RETURNING id`, [input.id.trim(), tenantId, input.userId.trim()]);
  return Boolean(result.rowCount);
}

export async function cleanupExpiredEntryUploadStaging(input: { tenantId?: string; userId?: string; now?: Date }): Promise<number> {
  await ensureSchema();
  const tenantId = resolveTenantId(input.tenantId);
  const values: Array<string | Date | null> = [tenantId];
  const filters = ["tenant_id=$1", "expires_at <= COALESCE($2::timestamptz, NOW())"];
  values.push(input.now ?? null);
  if (input.userId?.trim()) { values.push(input.userId.trim()); filters.push(`user_id=$${values.length}`); }
  const result = await getPool().query(`DELETE FROM entry_upload_staging WHERE ${filters.join(" AND ")} RETURNING id`, values);
  return result.rowCount ?? 0;
}

export async function readPrivateAttachmentContent(input: {
  tenantId?: string;
  userId: string;
  id: string;
}): Promise<Buffer | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `SELECT blob.content
       FROM private_attachment_blobs blob
       JOIN attachments attachment ON attachment.id = blob.attachment_id
      WHERE attachment.id = $1
        AND attachment.user_id = $2
        AND attachment.tenant_id = $3
        AND blob.tenant_id = $3
      LIMIT 1`,
    [input.id, input.userId, scopeTenantId],
  );
  const content = result.rows[0]?.content;
  return Buffer.isBuffer(content) ? content : content ? Buffer.from(content) : null;
}

export async function readPrivateAttachmentContentForTenant(input: { tenantId?: string; id: string }): Promise<Buffer | null> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(`SELECT blob.content FROM private_attachment_blobs blob JOIN attachments attachment ON attachment.id=blob.attachment_id WHERE attachment.id=$1 AND attachment.tenant_id=$2 AND blob.tenant_id=$2 LIMIT 1`, [input.id, scopeTenantId]);
  const content = result.rows[0]?.content;
  return Buffer.isBuffer(content) ? content : content ? Buffer.from(content) : null;
}

export async function deletePrivateAttachmentForTenant(input: { tenantId?: string; id: string }): Promise<boolean> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(`DELETE FROM attachments WHERE id=$1 AND tenant_id=$2 RETURNING id`, [input.id, scopeTenantId]);
  return result.rowCount === 1;
}

export async function listGeneratedOutputs(input: {
  tenantId?: string;
  userId: string;
  quoteId?: string;
  limit?: number;
}): Promise<GeneratedOutput[]> {
  await ensureSchema();
  const limit = input.limit ?? 100;
  const scopeTenantId = resolveTenantId(input.tenantId);
  const values: Array<string | number> = [input.userId, scopeTenantId];
  const filters: string[] = ["user_id = $1", "tenant_id = $2"];
  let idx = 3;
  if (input.quoteId) {
    filters.push(`quote_id = $${idx}`);
    values.push(input.quoteId);
    idx += 1;
  }
  values.push(limit);
  const result = await getPool().query(
    `SELECT * FROM generated_outputs
     WHERE ${filters.join(" AND ")}
     ORDER BY generated_at DESC
     LIMIT $${idx}`,
    values
  );
  return result.rows.map(mapGeneratedOutput);
}

export async function getGeneratedOutputById(input: {
  tenantId?: string;
  userId: string;
  id: string;
}): Promise<GeneratedOutput | undefined> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `SELECT * FROM generated_outputs
     WHERE user_id = $1 AND id = $2 AND tenant_id = $3
     LIMIT 1`,
    [input.userId, input.id, scopeTenantId]
  );
  if (result.rows.length === 0) return undefined;
  return mapGeneratedOutput(result.rows[0]);
}

export async function listGeneratedOutputsForTenant(input: { tenantId?: string; limit?: number }): Promise<GeneratedOutput[]> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `SELECT * FROM generated_outputs WHERE tenant_id = $1 ORDER BY generated_at DESC LIMIT $2`,
    [scopeTenantId, input.limit ?? 200],
  );
  return result.rows.map(mapGeneratedOutput);
}

export async function getGeneratedOutputByIdForTenant(input: { tenantId?: string; id: string }): Promise<GeneratedOutput | undefined> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(`SELECT * FROM generated_outputs WHERE id = $1 AND tenant_id = $2 LIMIT 1`, [input.id, scopeTenantId]);
  return result.rows[0] ? mapGeneratedOutput(result.rows[0]) : undefined;
}

export async function listGuaranteeOutputsByCase(input: { tenantId: string; caseId: string; limit?: number }): Promise<GeneratedOutput[]> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT generated_outputs.*,
            CASE
              WHEN generated_outputs.file_status = 'ready'
               AND generated_outputs.file_attachment_id IS NOT NULL
               AND private_attachment_blobs.attachment_id IS NULL
              THEN 'unavailable'
              ELSE generated_outputs.file_status
            END AS file_status
       FROM generated_outputs
       LEFT JOIN private_attachment_blobs
         ON private_attachment_blobs.attachment_id = generated_outputs.file_attachment_id
        AND private_attachment_blobs.tenant_id = generated_outputs.tenant_id
      WHERE generated_outputs.tenant_id = $1
        AND generated_outputs.case_id = $2
        AND generated_outputs.output_type = 'guarantee_application'
      ORDER BY generated_outputs.generated_at DESC LIMIT $3`,
    [resolveTenantId(input.tenantId), input.caseId, input.limit ?? 50],
  );
  return result.rows.map(mapGeneratedOutput);
}

export async function addGeneratedOutput(input: {
  tenantId?: string;
  userId: string;
  actorId?: string;
  sourceQuoteId?: string;
  quoteId?: string;
  propertyId?: string;
  partyId?: string;
  outputType: GeneratedOutput["outputType"];
  outputFormat: GeneratedOutput["outputFormat"];
  language: Locale;
  title: string;
  documentNumber: string;
  templateVersionId?: string;
  caseId?: string;
  templateId?: string;
  inputDataSnapshot?: Record<string, unknown>;
  draftValueSnapshot?: Record<string, unknown>;
  fieldMappingSnapshot?: Record<string, unknown>;
  layoutSnapshot?: Record<string, unknown>;
  fileAttachmentId?: string;
  fileSha256?: string;
  fileSizeBytes?: number;
  fileMimeType?: string;
  blankFormVersionId?: string;
  blankFormSha256?: string;
  companyMaskVersionId?: string;
  fieldCatalogVersion?: string;
  previewConfirmationId?: string;
  caseInputSnapshotHash?: string;
  sourceProvenanceVersion?: string;
}): Promise<GeneratedOutput> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const actorId = input.actorId ?? input.userId;
  const sourceQuoteId = input.sourceQuoteId ?? input.quoteId;
  const result = await getPool().query(
    `INSERT INTO generated_outputs (
      id, tenant_id, user_id, actor_id, quote_id, source_quote_id, property_id, party_id, output_type, output_format, language, title, document_number, template_version_id, case_id, template_id, input_data_snapshot, draft_value_snapshot, field_mapping_snapshot, layout_snapshot,
      file_attachment_id, file_sha256, file_size_bytes, file_mime_type, file_status, blank_form_version_id, blank_form_sha256, company_mask_version_id, field_catalog_version, preview_confirmation_id, case_input_snapshot_hash, source_provenance_version, generated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,NOW())
    RETURNING *`,
    [
      genId("out"),
      scopeTenantId,
      input.userId,
      actorId,
      input.quoteId,
      sourceQuoteId,
      input.propertyId ?? null,
      input.partyId ?? null,
      input.outputType,
      input.outputFormat,
      input.language,
      input.title.trim(),
      input.documentNumber.trim(),
      input.templateVersionId ?? null,
      input.caseId ?? null,
      input.templateId ?? null,
      input.inputDataSnapshot ? JSON.stringify(input.inputDataSnapshot) : null,
      input.draftValueSnapshot ? JSON.stringify(input.draftValueSnapshot) : null,
      input.fieldMappingSnapshot ? JSON.stringify(input.fieldMappingSnapshot) : null,
      input.layoutSnapshot ? JSON.stringify(input.layoutSnapshot) : null,
      input.fileAttachmentId ?? null,
      input.fileSha256 ?? null,
      input.fileSizeBytes ?? null,
      input.fileMimeType ?? null,
      input.fileAttachmentId ? "ready" : null,
      input.blankFormVersionId ?? null,
      input.blankFormSha256 ?? null,
      input.companyMaskVersionId ?? null,
      input.fieldCatalogVersion ?? null,
      input.previewConfirmationId ?? null,
      input.caseInputSnapshotHash ?? null,
      input.sourceProvenanceVersion ?? (input.outputType === "guarantee_application" && input.inputDataSnapshot?.__w93SourceIds ? "w93-v1" : null),
    ]
  );
  return mapGeneratedOutput(result.rows[0]);
}

export async function finalizeGuaranteePreviewOutput(input: {
  confirmationId: string; processingToken: string; output: GuaranteePreviewOutputInput;
}): Promise<{ output: GeneratedOutput; confirmation: GuaranteePreviewConfirmation }> {
  await ensureSchema();
  const outputInput = input.output;
  const tenantId = resolveTenantId(outputInput.tenantId);
  return withTransaction(async (client) => {
    const confirmation = await client.query(
      `SELECT * FROM guarantee_preview_confirmations
       WHERE id=$1 AND tenant_id=$2 AND status='processing' AND processing_token=$3
       FOR UPDATE`,
      [input.confirmationId, tenantId, input.processingToken],
    );
    if (!confirmation.rows[0] || confirmation.rows[0].generated_output_id) throw new Error("generation_confirmation_commit_failed");
    const actorId = outputInput.actorId ?? outputInput.userId;
    const sourceQuoteId = outputInput.sourceQuoteId ?? outputInput.quoteId;
    const outputId = genId("out");
    const result = await client.query(
      `INSERT INTO generated_outputs (
        id, tenant_id, user_id, actor_id, quote_id, source_quote_id, property_id, party_id, output_type, output_format, language, title, document_number, template_version_id, case_id, template_id, input_data_snapshot, draft_value_snapshot, field_mapping_snapshot, layout_snapshot,
        file_attachment_id, file_sha256, file_size_bytes, file_mime_type, file_status, blank_form_version_id, blank_form_sha256, company_mask_version_id, field_catalog_version, preview_confirmation_id, case_input_snapshot_hash, source_provenance_version, generated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,NOW()) RETURNING *`,
      [
        outputId, tenantId, outputInput.userId, actorId, outputInput.quoteId ?? null, sourceQuoteId,
        outputInput.propertyId ?? null, outputInput.partyId ?? null, outputInput.outputType, outputInput.outputFormat,
        outputInput.language, outputInput.title.trim(), outputInput.documentNumber.trim(), outputInput.templateVersionId ?? null,
        outputInput.caseId ?? null, outputInput.templateId ?? null,
        outputInput.inputDataSnapshot ? JSON.stringify(outputInput.inputDataSnapshot) : null,
        outputInput.draftValueSnapshot ? JSON.stringify(outputInput.draftValueSnapshot) : null,
        outputInput.fieldMappingSnapshot ? JSON.stringify(outputInput.fieldMappingSnapshot) : null,
        outputInput.layoutSnapshot ? JSON.stringify(outputInput.layoutSnapshot) : null,
        outputInput.fileAttachmentId ?? null, outputInput.fileSha256 ?? null, outputInput.fileSizeBytes ?? null,
        outputInput.fileMimeType ?? null, outputInput.fileAttachmentId ? "ready" : null,
        outputInput.blankFormVersionId ?? null, outputInput.blankFormSha256 ?? null, outputInput.companyMaskVersionId ?? null,
        outputInput.fieldCatalogVersion ?? null, input.confirmationId, outputInput.caseInputSnapshotHash ?? null,
        outputInput.outputType === "guarantee_application" ? "w93-v1" : outputInput.sourceProvenanceVersion ?? null,
      ],
    );
    const consumed = await client.query(
      `UPDATE guarantee_preview_confirmations
       SET status='consumed',generated_output_id=$4,consumed_at=NOW(),processing_expires_at=NULL,processing_token=NULL
       WHERE id=$1 AND tenant_id=$2 AND status='processing' AND processing_token=$3
       RETURNING *`,
      [input.confirmationId, tenantId, input.processingToken, outputId],
    );
    if (!consumed.rows[0]) throw new Error("generation_confirmation_commit_failed");
    return { output: mapGeneratedOutput(result.rows[0]), confirmation: mapGuaranteePreviewConfirmation(consumed.rows[0]) };
  });
}

export async function createGuaranteeBlankForm(input: { tenantId: string; userId: string; name: string; recipientOrPurpose?: string }): Promise<GuaranteeBlankForm> {
  await ensureSchema(); const tenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(`INSERT INTO guarantee_blank_forms (id,tenant_id,name,recipient_or_purpose,created_by_user_id) VALUES ($1,$2,$3,$4,$5) RETURNING *`, [genId("gblank"), tenantId, input.name.trim(), input.recipientOrPurpose?.trim() || null, input.userId]);
  return mapGuaranteeBlankForm(result.rows[0]);
}
export async function addGuaranteeBlankFormVersion(input: { tenantId: string; blankFormId: string; attachmentId: string; uploadedByUserId: string; sha256: string; fileSizeBytes: number; pageCount: number; pageWidth: number; pageHeight: number; status?: GuaranteeBlankFormVersion["status"] }): Promise<GuaranteeBlankFormVersion> {
  await ensureSchema(); const tenantId = resolveTenantId(input.tenantId);
  const next = await getPool().query(`SELECT COALESCE(MAX(version_number),0)+1 AS version FROM guarantee_blank_form_versions WHERE blank_form_id=$1 AND tenant_id=$2`, [input.blankFormId, tenantId]);
  const id = genId("gblankver");
  const result = await getPool().query(`INSERT INTO guarantee_blank_form_versions (id,blank_form_id,tenant_id,attachment_id,uploaded_by_user_id,version_number,sha256,file_size_bytes,mime_type,page_count,page_width,page_height,status,status_changed_by_user_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'application/pdf',$9,$10,$11,$12,$5) RETURNING *`, [id,input.blankFormId,tenantId,input.attachmentId,input.uploadedByUserId,Number(next.rows[0].version),input.sha256,input.fileSizeBytes,input.pageCount,input.pageWidth,input.pageHeight,input.status ?? "ready"]);
  await getPool().query(`UPDATE guarantee_blank_forms SET active_version_id=$1 WHERE id=$2 AND tenant_id=$3`, [id,input.blankFormId,tenantId]);
  return mapGuaranteeBlankFormVersion(result.rows[0]);
}
export async function getGuaranteeBlankForm(input: { tenantId: string; id: string }): Promise<GuaranteeBlankForm | undefined> { await ensureSchema(); const result=await getPool().query(`SELECT * FROM guarantee_blank_forms WHERE id=$1 AND tenant_id=$2`,[input.id,resolveTenantId(input.tenantId)]); return result.rows[0] ? mapGuaranteeBlankForm(result.rows[0]) : undefined; }
export async function listGuaranteeBlankForms(input: { tenantId: string }): Promise<GuaranteeBlankForm[]> { await ensureSchema(); const result=await getPool().query(`SELECT * FROM guarantee_blank_forms WHERE tenant_id=$1 AND archived_at IS NULL ORDER BY created_at DESC`,[resolveTenantId(input.tenantId)]); return result.rows.map(mapGuaranteeBlankForm); }
export async function deleteGuaranteeBlankFormForTenant(input: { tenantId: string; id: string }): Promise<boolean> { await ensureSchema(); const tenantId=resolveTenantId(input.tenantId); const result=await getPool().query(`DELETE FROM guarantee_blank_forms b WHERE b.id=$1 AND b.tenant_id=$2 AND NOT EXISTS (SELECT 1 FROM guarantee_blank_form_versions v WHERE v.blank_form_id=b.id) AND NOT EXISTS (SELECT 1 FROM guarantee_company_masks m WHERE m.blank_form_id=b.id) RETURNING b.id`,[input.id,tenantId]); return result.rowCount === 1; }
export async function getGuaranteeBlankFormVersion(input: { tenantId: string; id: string }): Promise<GuaranteeBlankFormVersion | undefined> { await ensureSchema(); const result = await getPool().query(`SELECT * FROM guarantee_blank_form_versions WHERE id=$1 AND tenant_id=$2`, [input.id,resolveTenantId(input.tenantId)]); return result.rows[0] ? mapGuaranteeBlankFormVersion(result.rows[0]) : undefined; }
export async function deleteGuaranteeBlankFormVersionForTenant(input: { tenantId: string; id: string }): Promise<boolean> { await ensureSchema(); const tenantId = resolveTenantId(input.tenantId); const result = await getPool().query(`WITH cleared AS (UPDATE guarantee_blank_forms SET active_version_id=NULL WHERE active_version_id=$1 AND tenant_id=$2) DELETE FROM guarantee_blank_form_versions WHERE id=$1 AND tenant_id=$2 RETURNING id`, [input.id, tenantId]); return result.rowCount === 1; }
export async function createGuaranteeCompanyMask(input: { tenantId: string; blankFormId: string; userId: string }): Promise<GuaranteeCompanyMask> { await ensureSchema(); const tenantId=resolveTenantId(input.tenantId); const result=await getPool().query(`INSERT INTO guarantee_company_masks (id,tenant_id,blank_form_id,created_by_user_id) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id,blank_form_id) DO UPDATE SET blank_form_id=EXCLUDED.blank_form_id RETURNING *`,[genId("gmask"),tenantId,input.blankFormId,input.userId]); return mapGuaranteeCompanyMask(result.rows[0]); }
export async function getGuaranteeCompanyMask(input: { tenantId: string; id: string }): Promise<GuaranteeCompanyMask | undefined> { await ensureSchema(); const result=await getPool().query(`SELECT * FROM guarantee_company_masks WHERE id=$1 AND tenant_id=$2`,[input.id,resolveTenantId(input.tenantId)]); return result.rows[0] ? mapGuaranteeCompanyMask(result.rows[0]) : undefined; }
export async function getGuaranteeCompanyMaskForBlankForm(input: { tenantId: string; blankFormId: string }): Promise<GuaranteeCompanyMask | undefined> { await ensureSchema(); const result=await getPool().query(`SELECT * FROM guarantee_company_masks WHERE blank_form_id=$1 AND tenant_id=$2`,[input.blankFormId,resolveTenantId(input.tenantId)]); return result.rows[0] ? mapGuaranteeCompanyMask(result.rows[0]) : undefined; }
export async function getGuaranteeCompanyMaskVersion(input: { tenantId: string; id: string }): Promise<GuaranteeCompanyMaskVersion | undefined> { await ensureSchema(); const result=await getPool().query(`SELECT * FROM guarantee_company_mask_versions WHERE id=$1 AND tenant_id=$2`,[input.id,resolveTenantId(input.tenantId)]); return result.rows[0] ? mapGuaranteeCompanyMaskVersion(result.rows[0]) : undefined; }
export async function listPublishedGuaranteeCompanyMaskVersions(input: { tenantId: string }): Promise<GuaranteeCompanyMaskVersion[]> { await ensureSchema(); const result=await getPool().query(`SELECT * FROM guarantee_company_mask_versions WHERE tenant_id=$1 AND status='published' ORDER BY created_at DESC`,[resolveTenantId(input.tenantId)]); return result.rows.map(mapGuaranteeCompanyMaskVersion); }
export async function listGuaranteeCompanyMaskVersions(input: { tenantId: string }): Promise<GuaranteeCompanyMaskVersion[]> { await ensureSchema(); const result=await getPool().query(`SELECT * FROM guarantee_company_mask_versions WHERE tenant_id=$1 AND status IN ('draft','published') ORDER BY created_at DESC`,[resolveTenantId(input.tenantId)]); return result.rows.map(mapGuaranteeCompanyMaskVersion); }
export async function getGuaranteeOutputByCase(input: { tenantId: string; caseId: string; id: string }): Promise<GeneratedOutput | undefined> {
  await ensureSchema();
  const result = await getPool().query(
    `SELECT generated_outputs.*,
            CASE
              WHEN generated_outputs.file_status = 'ready'
               AND generated_outputs.file_attachment_id IS NOT NULL
               AND private_attachment_blobs.attachment_id IS NULL
              THEN 'unavailable'
              ELSE generated_outputs.file_status
            END AS file_status
       FROM generated_outputs
       LEFT JOIN private_attachment_blobs
         ON private_attachment_blobs.attachment_id = generated_outputs.file_attachment_id
        AND private_attachment_blobs.tenant_id = generated_outputs.tenant_id
      WHERE generated_outputs.id=$1 AND generated_outputs.case_id=$2 AND generated_outputs.tenant_id=$3`,
    [input.id, input.caseId, resolveTenantId(input.tenantId)],
  );
  return result.rows[0] ? mapGeneratedOutput(result.rows[0]) : undefined;
}
export async function markGeneratedOutputFileUnavailable(input: { tenantId: string; caseId: string; id: string }): Promise<boolean> {
  await ensureSchema();
  const result = await getPool().query(
    `UPDATE generated_outputs
        SET file_status='unavailable'
      WHERE id=$1 AND case_id=$2 AND tenant_id=$3 AND file_status='ready'
      RETURNING id`,
    [input.id, input.caseId, resolveTenantId(input.tenantId)],
  );
  return result.rowCount === 1;
}
export async function deleteGeneratedOutputForTenant(input: { tenantId: string; id: string }): Promise<boolean> { await ensureSchema(); const result=await getPool().query(`DELETE FROM generated_outputs WHERE id=$1 AND tenant_id=$2 RETURNING id`,[input.id,resolveTenantId(input.tenantId)]); return result.rowCount === 1; }
export async function addGuaranteeCompanyMaskVersion(input: { tenantId: string; maskId: string; blankFormVersionId: string; userId: string; fieldCatalogVersion: string; layoutSnapshot: Record<string, unknown>; status?: GuaranteeCompanyMaskVersion["status"]; sourcePlatformMaskId?: string }): Promise<GuaranteeCompanyMaskVersion> { await ensureSchema(); const tenantId=resolveTenantId(input.tenantId); if (input.status === "draft") { const existing = await getPool().query(`SELECT * FROM guarantee_company_mask_versions WHERE mask_id=$1 AND tenant_id=$2 AND status='draft' LIMIT 1`, [input.maskId, tenantId]); if (existing.rows[0]) { const updated = await getPool().query(`UPDATE guarantee_company_mask_versions SET blank_form_version_id=$1,field_catalog_version=$2,layout_snapshot=$3,tested_by_user_id=NULL,tested_at=NULL,tested_pdf_sha256=NULL,tested_layout_digest=NULL,test_confirmed_by_user_id=NULL,test_confirmed_at=NULL WHERE id=$4 AND tenant_id=$5 RETURNING *`, [input.blankFormVersionId, input.fieldCatalogVersion, JSON.stringify(input.layoutSnapshot), existing.rows[0].id, tenantId]); return mapGuaranteeCompanyMaskVersion(updated.rows[0]); } } const next=await getPool().query(`SELECT COALESCE(MAX(version_number),0)+1 AS version FROM guarantee_company_mask_versions WHERE mask_id=$1 AND tenant_id=$2`,[input.maskId,tenantId]); const result=await getPool().query(`INSERT INTO guarantee_company_mask_versions (id,mask_id,tenant_id,blank_form_id,blank_form_version_id,source_platform_mask_id,version_number,status,field_catalog_version,layout_snapshot,created_by_user_id) SELECT $1,m.id,m.tenant_id,m.blank_form_id,$3,$4,$5,$6,$7,$8,$9 FROM guarantee_company_masks m WHERE m.id=$2 AND m.tenant_id=$10 RETURNING *`,[genId("gmaskver"),input.maskId,input.blankFormVersionId,input.sourcePlatformMaskId ?? null,Number(next.rows[0].version),input.status ?? "draft",input.fieldCatalogVersion,JSON.stringify(input.layoutSnapshot),input.userId,tenantId]); return mapGuaranteeCompanyMaskVersion(result.rows[0]); }
export async function markGuaranteeCompanyMaskVersionTested(input: { tenantId: string; maskVersionId: string; userId: string; testPdfSha256: string; testedLayoutDigest: string }): Promise<GuaranteeCompanyMaskVersion | undefined> { await ensureSchema(); const result=await getPool().query(`UPDATE guarantee_company_mask_versions SET tested_by_user_id=$1,tested_at=NOW(),tested_pdf_sha256=$4,tested_layout_digest=$5,test_confirmed_by_user_id=NULL,test_confirmed_at=NULL WHERE id=$2 AND tenant_id=$3 AND status='draft' RETURNING *`,[input.userId,input.maskVersionId,resolveTenantId(input.tenantId),input.testPdfSha256,input.testedLayoutDigest]); return result.rows[0] ? mapGuaranteeCompanyMaskVersion(result.rows[0]) : undefined; }
export async function confirmGuaranteeCompanyMaskVersionTest(input: { tenantId: string; maskVersionId: string; userId: string; testPdfSha256: string }): Promise<GuaranteeCompanyMaskVersion | undefined> { await ensureSchema(); const result=await getPool().query(`UPDATE guarantee_company_mask_versions SET test_confirmed_by_user_id=$1,test_confirmed_at=NOW() WHERE id=$2 AND tenant_id=$3 AND status='draft' AND tested_at IS NOT NULL AND tested_pdf_sha256=$4 RETURNING *`,[input.userId,input.maskVersionId,resolveTenantId(input.tenantId),input.testPdfSha256]); return result.rows[0] ? mapGuaranteeCompanyMaskVersion(result.rows[0]) : undefined; }
export async function publishGuaranteeCompanyMaskVersion(input: { tenantId: string; maskVersionId: string; userId: string }): Promise<GuaranteeCompanyMaskVersion | undefined> { await ensureSchema(); const tenantId=resolveTenantId(input.tenantId); return withTransaction(async (client)=>{ const result=await client.query(`UPDATE guarantee_company_mask_versions SET status='published',published_by_user_id=$1,published_at=NOW() WHERE id=$2 AND tenant_id=$3 AND status='draft' AND tested_at IS NOT NULL AND test_confirmed_at IS NOT NULL AND EXISTS (SELECT 1 FROM guarantee_blank_forms b WHERE b.id=guarantee_company_mask_versions.blank_form_id AND b.tenant_id=$3 AND b.active_version_id=guarantee_company_mask_versions.blank_form_version_id) RETURNING *`,[input.userId,input.maskVersionId,tenantId]); if(!result.rows[0]) return undefined; await client.query(`UPDATE guarantee_company_masks SET active_version_id=$1 WHERE id=$2 AND tenant_id=$3`,[input.maskVersionId,result.rows[0].mask_id,tenantId]); return mapGuaranteeCompanyMaskVersion(result.rows[0]); }); }
export async function publishGuaranteeCompanyMaskVersionWithExactMatch(input: { tenantId: string; maskVersionId: string; userId: string; layoutDigest: string }): Promise<{ version: GuaranteeCompanyMaskVersion; match: GuaranteeMaskMatch } | undefined> { await ensureSchema(); const tenantId=resolveTenantId(input.tenantId); return withTransaction(async (client)=>{ const result=await client.query(`UPDATE guarantee_company_mask_versions SET status='published',published_by_user_id=$1,published_at=NOW() WHERE id=$2 AND tenant_id=$3 AND status='draft' AND tested_at IS NOT NULL AND test_confirmed_at IS NOT NULL AND tested_layout_digest=$4 AND EXISTS (SELECT 1 FROM guarantee_blank_forms b WHERE b.id=guarantee_company_mask_versions.blank_form_id AND b.tenant_id=$3 AND b.active_version_id=guarantee_company_mask_versions.blank_form_version_id) RETURNING *`,[input.userId,input.maskVersionId,tenantId,input.layoutDigest]); if(!result.rows[0]) return undefined; await client.query(`UPDATE guarantee_company_masks SET active_version_id=$1 WHERE id=$2 AND tenant_id=$3`,[input.maskVersionId,result.rows[0].mask_id,tenantId]); const matchResult=await client.query(`INSERT INTO guarantee_mask_matches (id,tenant_id,blank_form_version_id,mask_version_id,status,evaluated_at,evaluated_by_user_id,reason) VALUES ($1,$2,$3,$4,'exact',NOW(),$5,'admin-confirmed-test') ON CONFLICT (tenant_id,blank_form_version_id,mask_version_id) DO UPDATE SET status='exact',evaluated_at=NOW(),evaluated_by_user_id=EXCLUDED.evaluated_by_user_id,reason='admin-confirmed-test' RETURNING *`,[genId("gmatch"),tenantId,result.rows[0].blank_form_version_id,input.maskVersionId,input.userId]); return { version: mapGuaranteeCompanyMaskVersion(result.rows[0]), match: mapGuaranteeMaskMatch(matchResult.rows[0]) }; }); }
export async function rollbackGuaranteeCompanyMaskVersion(input: { tenantId: string; maskId: string; maskVersionId: string; userId: string }): Promise<GuaranteeCompanyMaskVersion | undefined> { await ensureSchema(); const tenantId=resolveTenantId(input.tenantId); return withTransaction(async (client)=>{ const result=await client.query(`SELECT * FROM guarantee_company_mask_versions WHERE id=$1 AND mask_id=$2 AND tenant_id=$3 AND status='published'`,[input.maskVersionId,input.maskId,tenantId]); if(!result.rows[0]) return undefined; await client.query(`UPDATE guarantee_company_masks SET active_version_id=$1 WHERE id=$2 AND tenant_id=$3`,[input.maskVersionId,input.maskId,tenantId]); return mapGuaranteeCompanyMaskVersion(result.rows[0]); }); }
export async function createGuaranteeMaskMatch(input: { tenantId: string; blankFormVersionId: string; maskVersionId: string; status: GuaranteeMaskMatch["status"]; userId: string; reason?: string }): Promise<GuaranteeMaskMatch> { await ensureSchema(); const result=await getPool().query(`INSERT INTO guarantee_mask_matches (id,tenant_id,blank_form_version_id,mask_version_id,status,evaluated_at,evaluated_by_user_id,reason) VALUES ($1,$2,$3,$4,$5,NOW(),$6,$7) ON CONFLICT (tenant_id,blank_form_version_id,mask_version_id) DO UPDATE SET status=EXCLUDED.status,evaluated_at=NOW(),evaluated_by_user_id=EXCLUDED.evaluated_by_user_id,reason=EXCLUDED.reason RETURNING *`,[genId("gmatch"),resolveTenantId(input.tenantId),input.blankFormVersionId,input.maskVersionId,input.status,input.userId,input.reason ?? null]); return mapGuaranteeMaskMatch(result.rows[0]); }
export async function getGuaranteeMaskMatch(input: { tenantId: string; blankFormVersionId: string; maskVersionId: string }): Promise<GuaranteeMaskMatch | undefined> { await ensureSchema(); const result=await getPool().query(`SELECT * FROM guarantee_mask_matches WHERE tenant_id=$1 AND blank_form_version_id=$2 AND mask_version_id=$3`,[resolveTenantId(input.tenantId),input.blankFormVersionId,input.maskVersionId]); return result.rows[0] ? mapGuaranteeMaskMatch(result.rows[0]) : undefined; }
export async function createGuaranteePreviewConfirmation(input: Omit<GuaranteePreviewConfirmation, "id" | "status" | "createdAt">): Promise<GuaranteePreviewConfirmation> { await ensureSchema(); const result=await getPool().query(`INSERT INTO guarantee_preview_confirmations (id,tenant_id,actor_user_id,case_id,case_input_snapshot_hash,blank_form_version_id,blank_form_sha256,company_mask_version_id,field_catalog_version,supplement_snapshot,supplement_hash,expires_at,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'issued') RETURNING *`,[genId("gconfirm"),input.tenantId,input.actorUserId,input.caseId,input.caseInputSnapshotHash,input.blankFormVersionId,input.blankFormSha256,input.companyMaskVersionId,input.fieldCatalogVersion,JSON.stringify(input.supplementSnapshot),input.supplementHash,input.expiresAt]); return mapGuaranteePreviewConfirmation(result.rows[0]); }
export async function getGuaranteePreviewConfirmation(input: { tenantId: string; id: string; actorUserId: string }): Promise<GuaranteePreviewConfirmation | undefined> { await ensureSchema(); const result=await getPool().query(`SELECT * FROM guarantee_preview_confirmations WHERE id=$1 AND tenant_id=$2 AND actor_user_id=$3`,[input.id,resolveTenantId(input.tenantId),input.actorUserId]); return result.rows[0] ? mapGuaranteePreviewConfirmation(result.rows[0]) : undefined; }
export async function claimGuaranteePreviewConfirmation(input: { tenantId: string; id: string; actorUserId: string; leaseMs?: number }): Promise<GuaranteePreviewConfirmationClaim> { await ensureSchema(); const tenantId=resolveTenantId(input.tenantId); const processingToken=genId("gclaim"); const result=await getPool().query(`UPDATE guarantee_preview_confirmations SET status='processing',processing_expires_at=NOW()+($4::text || ' milliseconds')::interval,processing_token=$5 WHERE id=$1 AND tenant_id=$2 AND actor_user_id=$3 AND expires_at>NOW() AND ((status='issued') OR (status='processing' AND processing_expires_at<NOW())) RETURNING *`,[input.id,tenantId,input.actorUserId,String(input.leaseMs ?? 60000),processingToken]); if(result.rows[0]) return { kind: "claimed", confirmation: mapGuaranteePreviewConfirmation(result.rows[0]) }; const existing=await getPool().query(`SELECT * FROM guarantee_preview_confirmations WHERE id=$1 AND tenant_id=$2 AND actor_user_id=$3`,[input.id,tenantId,input.actorUserId]); if(!existing.rows[0]) return { kind: "not_found" }; const confirmation=mapGuaranteePreviewConfirmation(existing.rows[0]); if(confirmation.status === "consumed") return { kind: "consumed", confirmation }; if(confirmation.expiresAt <= new Date() || confirmation.status === "expired") return { kind: "expired", confirmation: { ...confirmation, status: "expired" } }; return { kind: "processing", confirmation: { ...confirmation, processingToken: undefined } }; }
export async function consumeGuaranteePreviewConfirmation(input: { tenantId: string; id: string; actorUserId: string; generatedOutputId: string; processingToken: string }): Promise<GuaranteePreviewConfirmation | undefined> { await ensureSchema(); const result=await getPool().query(`UPDATE guarantee_preview_confirmations SET status='consumed',generated_output_id=$5,consumed_at=NOW(),processing_expires_at=NULL,processing_token=NULL WHERE id=$1 AND tenant_id=$2 AND actor_user_id=$3 AND status='processing' AND processing_token=$4 RETURNING *`,[input.id,resolveTenantId(input.tenantId),input.actorUserId,input.processingToken,input.generatedOutputId]); return result.rows[0] ? mapGuaranteePreviewConfirmation(result.rows[0]) : undefined; }
export async function releaseGuaranteePreviewConfirmation(input: { tenantId: string; id: string; actorUserId: string; processingToken: string }): Promise<GuaranteePreviewConfirmation | undefined> { await ensureSchema(); const result=await getPool().query(`UPDATE guarantee_preview_confirmations SET status='issued',processing_expires_at=NULL,processing_token=NULL WHERE id=$1 AND tenant_id=$2 AND actor_user_id=$3 AND status='processing' AND processing_token=$4 AND generated_output_id IS NULL RETURNING *`,[input.id,resolveTenantId(input.tenantId),input.actorUserId,input.processingToken]); return result.rows[0] ? mapGuaranteePreviewConfirmation(result.rows[0]) : undefined; }

export async function getDashboardData(userId: string) {
  await ensureSchema();
  const result = await getPool().query("SELECT * FROM clients WHERE owner_user_id = $1", [userId]);
  const clients = result.rows.map(mapClient);

  const today = new Date();
  const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const endOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const sevenDaysAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
  const threeDaysAgo = new Date(today.getTime() - 3 * 24 * 60 * 60 * 1000);

  const todayFollowUps = clients.filter(
    (item) =>
      item.nextFollowUpAt &&
      item.nextFollowUpAt >= startOfDay &&
      item.nextFollowUpAt < endOfDay &&
      OPEN_STAGES.includes(item.stage)
  ).length;

  const newClientsThisWeek = clients.filter((item) => item.createdAt >= sevenDaysAgo).length;
  const quotedCount = clients.filter((item) => item.stage === "quoted").length;
  const negotiatingCount = clients.filter((item) => item.stage === "negotiating").length;

  const followUpList = clients
    .filter((item) => item.nextFollowUpAt && item.nextFollowUpAt <= endOfDay && OPEN_STAGES.includes(item.stage))
    .sort((a, b) => {
      const aTime = a.nextFollowUpAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
      const bTime = b.nextFollowUpAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
      return aTime - bTime;
    })
    .slice(0, 8);
  const priorityList = buildFollowUpPriorityList(clients);
  const clientIds = clients.map((item) => item.id);
  const pendingTaskKeys = new Set<string>();
  if (clientIds.length > 0) {
    const taskRes = await getPool().query(
      `SELECT client_id, title
       FROM tasks
       WHERE status = 'pending' AND client_id = ANY($1)`,
      [clientIds]
    );
    taskRes.rows.forEach((row) => {
      pendingTaskKeys.add(`${String(row.client_id)}::${String(row.title)}`);
    });
  }

  const complianceAlerts = buildComplianceAlertList(clients).map((item) => ({
    ...item,
    isTaskCreated: pendingTaskKeys.has(`${item.clientId}::${item.title}`),
  }));
  const pendingTaskRes = clientIds.length > 0
    ? await getPool().query(
      `SELECT * FROM tasks
       WHERE status = 'pending' AND client_id = ANY($1)
       ORDER BY due_at ASC NULLS LAST
       LIMIT 20`,
      [clientIds]
    )
    : { rows: [] as Array<Record<string, unknown>> };
  const pendingTasks = pendingTaskRes.rows.map(mapTask);
  const notifications = [
    ...pendingTasks
      .filter((task) => task.dueAt && task.dueAt < startOfDay)
      .map((task) => ({
        id: `task-overdue-${task.id}`,
        level: "urgent" as const,
        title: "期限超過タスク",
        message: `${task.title}（期限 ${task.dueAt?.toLocaleDateString("ja-JP")}）`,
        clientId: task.clientId,
      })),
    ...pendingTasks
      .filter((task) => task.dueAt && task.dueAt >= startOfDay && task.dueAt < endOfDay)
      .map((task) => ({
        id: `task-today-${task.id}`,
        level: "info" as const,
        title: "本日期限タスク",
        message: task.title,
        clientId: task.clientId,
      })),
    ...complianceAlerts
      .filter((alert) => alert.level === "urgent")
      .map((alert) => ({
        id: `compliance-${alert.type}-${alert.clientId}`,
        level: "urgent" as const,
        title: "法定対応アラート",
        message: `${alert.clientName}: ${alert.title}`,
        clientId: alert.clientId,
      })),
  ]
    .sort((a, b) => {
      if (a.level !== b.level) return a.level === "urgent" ? -1 : 1;
      return a.title.localeCompare(b.title, "ja");
    })
    .slice(0, 8);

  const recentQuotes = await listQuotations(6);

  const staleClients = clients
    .filter(
      (item) => OPEN_STAGES.includes(item.stage) && (!item.lastContactedAt || item.lastContactedAt < sevenDaysAgo)
    )
    .sort((a, b) => (a.lastContactedAt?.getTime() ?? 0) - (b.lastContactedAt?.getTime() ?? 0))
    .slice(0, 6);

  const newUnquoted = clients
    .filter(
      (item) =>
        ["lead", "contacted"].includes(item.stage) &&
        item.createdAt >= threeDaysAgo &&
        !recentQuotes.some((q) => q.clientId === item.id)
    )
    .slice(0, 6);
  const auditRes = await getPool().query(
    "SELECT * FROM audit_logs WHERE actor_id = $1 OR user_id = $1 ORDER BY created_at DESC LIMIT 8",
    [userId]
  );
  const recentAuditLogs = auditRes.rows.map(mapAuditLog);

  return {
    kpis: {
      todayFollowUps,
      newClientsThisWeek,
      quotedCount,
      negotiatingCount,
    },
    followUpList,
    priorityList,
    notifications,
    complianceAlerts,
    recentAuditLogs,
    recentQuotes,
    staleClients,
    newUnquoted,
  };
}

export async function listAuditLogs(userId: string, filter: AuditLogFilter = {}): Promise<AuditLog[]> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(filter.tenantId);
  const values: Array<string | number> = [userId, scopeTenantId];
  const where: string[] = ["(actor_id = $1 OR user_id = $1)", "tenant_id = $2"];
  let index = 3;

  if (filter.actorId) {
    where.push(`actor_id = $${index}`);
    values.push(filter.actorId);
    index += 1;
  }
  if (filter.action) {
    where.push(`action = $${index}`);
    values.push(filter.action);
    index += 1;
  }
  if (filter.targetType && filter.targetType !== "all") {
    where.push(`target_type = $${index}`);
    values.push(filter.targetType);
    index += 1;
  }
  if (filter.from) {
    where.push(`created_at >= $${index}`);
    values.push(filter.from.toISOString());
    index += 1;
  }
  if (filter.to) {
    where.push(`created_at <= $${index}`);
    values.push(filter.to.toISOString());
    index += 1;
  }
  if (filter.query?.trim()) {
    where.push(`(message ILIKE $${index} OR action ILIKE $${index} OR target_type ILIKE $${index} OR COALESCE(target_id, '') ILIKE $${index})`);
    values.push(`%${filter.query.trim()}%`);
    index += 1;
  }

  const limit = filter.limit ?? 200;
  values.push(limit);
  const limitIndex = index;

  const result = await getPool().query(
    `SELECT * FROM audit_logs
     WHERE ${where.join(" AND ")}
     ORDER BY created_at DESC
     LIMIT $${limitIndex}`,
    values
  );
  return result.rows.map(mapAuditLog);
}

export async function listClients(userId: string, filter: ClientListFilter = {}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(filter.tenantId);
  const result = await getPool().query("SELECT * FROM clients WHERE owner_user_id = $1 AND tenant_id = $2 AND owner_resolution_status = 'resolved' AND current_owner_user_id IS NOT NULL", [
    userId,
    scopeTenantId,
  ]);
  let clients = result.rows.map(mapClient);

  if (filter.stage && filter.stage !== "all") {
    clients = clients.filter((item) => item.stage === filter.stage);
  }
  if (filter.purpose && filter.purpose !== "all") {
    clients = clients.filter((item) => item.purpose === filter.purpose);
  }
  if (filter.temperature && filter.temperature !== "all") {
    clients = clients.filter((item) => item.temperature === filter.temperature);
  }
  if (filter.lifecycleStatus && filter.lifecycleStatus !== "all") {
    clients = clients.filter((item) => (item.lifecycleStatus ?? "active") === filter.lifecycleStatus);
  }
  if (filter.query) {
    clients = clients.filter(
      (item) =>
        matchesClientNameSearch(item, filter.query!) ||
        item.phone.includes(filter.query!) ||
        (item.preferredArea?.includes(filter.query!) ?? false) ||
        (item.firstChoiceArea?.includes(filter.query!) ?? false) ||
        (item.secondChoiceArea?.includes(filter.query!) ?? false) ||
        (item.notes?.includes(filter.query!) ?? false)
    );
  }

  const sort: ClientListSort = filter.sort ?? "follow_up";
  clients.sort((a, b) => {
    if (sort === "recent_created") return b.createdAt.getTime() - a.createdAt.getTime();
    if (sort === "recent_contact") return (b.lastContactedAt?.getTime() ?? 0) - (a.lastContactedAt?.getTime() ?? 0);
    const aTime = a.nextFollowUpAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const bTime = b.nextFollowUpAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
    return aTime - bTime;
  });

  const ids = clients.map((item) => item.id);
  const quoteCountMap = new Map<string, number>();
  const followCountMap = new Map<string, number>();

  if (ids.length > 0) {
    const [quoteRes, followRes] = await Promise.all([
      getPool().query(
        "SELECT client_id, COUNT(*)::int AS count FROM quotations WHERE client_id = ANY($1) AND tenant_id = $2 GROUP BY client_id",
        [ids, scopeTenantId]
      ),
      getPool().query(
        "SELECT client_id, COUNT(*)::int AS count FROM follow_ups WHERE client_id = ANY($1) AND tenant_id = $2 GROUP BY client_id",
        [ids, scopeTenantId]
      ),
    ]);
    quoteRes.rows.forEach((row) => quoteCountMap.set(String(row.client_id), Number(row.count)));
    followRes.rows.forEach((row) => followCountMap.set(String(row.client_id), Number(row.count)));
  }

  return clients.map((item) => ({
    ...item,
    _count: {
      quotations: quoteCountMap.get(item.id) ?? 0,
      followUps: followCountMap.get(item.id) ?? 0,
    },
  }));
}

/** Person list path guarded by the authenticated RequestContext resolver. */
export async function listClientsForContext(input: {
  context: RequestContext;
  filter?: ClientListFilter;
}): Promise<import("@/lib/data.memory").VisibleClient[]> {
  return withPostgresAuthContext(input.context.externalAuthSubject, async () => {
    await ensureSchema();
    const filter = input.filter ?? {};
    const clientValues: string[] = [input.context.tenantId];
    const updatedSinceClause = filter.updatedSince ? " AND updated_at >= $2" : "";
    if (filter.updatedSince) clientValues.push(filter.updatedSince.toISOString());
    const result = await getPool().query(
      `SELECT * FROM clients
       WHERE tenant_id = $1
         AND owner_resolution_status = 'resolved'
         AND current_owner_user_id IS NOT NULL${updatedSinceClause}`,
      clientValues,
    );
    let clients = result.rows.flatMap((row) => {
      const item = mapClient(row);
      const resolution = resolveRecordVisibility(input.context, {
        ...item,
        tenantId: row.tenant_id == null ? null : String(row.tenant_id),
        currentOwnerUserId: row.current_owner_user_id == null ? null : String(row.current_owner_user_id),
        visibilityScope: row.visibility_scope,
        ownerResolutionStatus: row.owner_resolution_status,
      });
      return resolution.canRead ? [resolution.canWrite ? item : clientSummary(item)] : [];
    });
    if (filter.stage && filter.stage !== "all") clients = clients.filter((item) => item.stage === filter.stage);
    if (filter.purpose && filter.purpose !== "all") clients = clients.filter((item) => item.purpose === filter.purpose);
    if (filter.temperature && filter.temperature !== "all") clients = clients.filter((item) => item.temperature === filter.temperature);
    if (filter.lifecycleStatus && filter.lifecycleStatus !== "all") clients = clients.filter((item) => (item.lifecycleStatus ?? "active") === filter.lifecycleStatus);
    if (filter.query) {
      clients = clients.filter((item) => matchesClientNameSearch(item, filter.query!) || item.phone.includes(filter.query!) || (item.preferredArea?.includes(filter.query!) ?? false) || (item.firstChoiceArea?.includes(filter.query!) ?? false) || (item.secondChoiceArea?.includes(filter.query!) ?? false) || (item.notes?.includes(filter.query!) ?? false));
    }
    const sort: ClientListSort = filter.sort ?? "follow_up";
    clients.sort((a, b) => {
      if (sort === "recent_created") return b.createdAt.getTime() - a.createdAt.getTime();
      if (sort === "recent_contact") return (b.lastContactedAt?.getTime() ?? 0) - (a.lastContactedAt?.getTime() ?? 0);
      return (a.nextFollowUpAt?.getTime() ?? Number.MAX_SAFE_INTEGER) - (b.nextFollowUpAt?.getTime() ?? Number.MAX_SAFE_INTEGER);
    });
    const ids = clients.map((item) => item.id);
    const quoteCountMap = new Map<string, number>();
    const followCountMap = new Map<string, number>();
    if (ids.length > 0) {
      const [quoteRes, followRes] = await Promise.all([
        getPool().query("SELECT client_id, property_id FROM quotations WHERE client_id = ANY($1) AND tenant_id = $2", [ids, input.context.tenantId]),
        getPool().query("SELECT client_id, COUNT(*)::int AS count FROM follow_ups WHERE client_id = ANY($1) AND tenant_id = $2 GROUP BY client_id", [ids, input.context.tenantId]),
      ]);
      const propertyIds = [...new Set(quoteRes.rows.map((row) => row.property_id).filter(Boolean).map(String))];
      const propertyRes = propertyIds.length > 0
        ? await getPool().query("SELECT * FROM properties WHERE id = ANY($1) AND tenant_id = $2", [propertyIds, input.context.tenantId])
        : { rows: [] as Array<Record<string, unknown>> };
      const propertyById = new Map(propertyRes.rows.map((row) => [String(row.id), row] as const));
      quoteRes.rows.forEach((row) => {
        const propertyId = row.property_id ? String(row.property_id) : "";
        const propertyRow = propertyId ? propertyById.get(propertyId) : undefined;
        const propertyReadable = !propertyId || Boolean(propertyRow && resolveRecordVisibility(input.context, {
          tenantId: propertyRow.tenant_id == null ? null : String(propertyRow.tenant_id),
          currentOwnerUserId: propertyRow.current_owner_user_id == null ? null : String(propertyRow.current_owner_user_id),
          visibilityScope: propertyRow.visibility_scope,
          ownerResolutionStatus: propertyRow.owner_resolution_status,
        }).canRead);
        if (propertyReadable) quoteCountMap.set(String(row.client_id), (quoteCountMap.get(String(row.client_id)) ?? 0) + 1);
      });
      followRes.rows.forEach((row) => followCountMap.set(String(row.client_id), Number(row.count)));
    }
    return clients.map((client) => ({
      client,
      resolution: resolveRecordVisibility(input.context, client),
      _count: { quotations: quoteCountMap.get(client.id) ?? 0, followUps: followCountMap.get(client.id) ?? 0 },
    }));
  });
}

/** Bounded, tenant-scoped work-center read model assembled in three queries. */
export async function getWorkCenterSnapshotForContext(input: {
  context: RequestContext;
}): Promise<WorkCenterSnapshot> {
  return withPostgresAuthContext(input.context.externalAuthSubject, async () => {
    await ensureSchema();
    const taskLimit = 100;
    const followUpLimit = 60;
    const clientLimit = 120;
    const visibilitySql = "c.owner_resolution_status = 'resolved' AND c.current_owner_user_id IS NOT NULL AND (c.current_owner_user_id = $2 OR c.visibility_scope = 'company_read')";
    const clientColumns = `
      c.id AS wc_client_id,
      c.name AS wc_client_name,
      c.stage AS wc_client_stage,
      c.next_follow_up_at AS wc_client_next_follow_up_at,
      c.last_contacted_at AS wc_client_last_contacted_at,
      c.updated_at AS wc_client_updated_at,
      c.tenant_id AS wc_client_tenant_id,
      c.current_owner_user_id AS wc_client_owner_id,
      c.visibility_scope AS wc_client_visibility_scope,
      c.owner_resolution_status AS wc_client_owner_resolution_status`;
    const [taskRes, followUpRes, clientRes] = await Promise.all([
      getPool().query(
        `SELECT t.*, ${clientColumns}
           FROM tasks t
           JOIN clients c ON c.id = t.client_id AND c.tenant_id = t.tenant_id
          WHERE t.tenant_id = $1 AND t.status = 'pending'
            AND COALESCE(c.lifecycle_status, 'active') = 'active'
            AND ${visibilitySql}
          ORDER BY t.due_at ASC NULLS LAST, t.created_at DESC
          LIMIT $3`,
        [input.context.tenantId, input.context.userId, taskLimit + 1],
      ),
      getPool().query(
        `SELECT f.*, ${clientColumns}
           FROM follow_ups f
           JOIN clients c ON c.id = f.client_id AND c.tenant_id = f.tenant_id
          WHERE f.tenant_id = $1
            AND (f.type = 'email' OR f.next_follow_up_at IS NOT NULL)
            AND COALESCE(c.lifecycle_status, 'active') = 'active'
            AND ${visibilitySql}
          ORDER BY f.created_at DESC
          LIMIT $3`,
        [input.context.tenantId, input.context.userId, followUpLimit + 1],
      ),
      getPool().query(
        `SELECT c.*, ${clientColumns}
           FROM clients c
          WHERE c.tenant_id = $1
            AND c.stage = ANY($4::text[])
            AND COALESCE(c.lifecycle_status, 'active') = 'active'
            AND ${visibilitySql}
          ORDER BY c.next_follow_up_at ASC NULLS LAST, c.updated_at DESC
          LIMIT $3`,
        [input.context.tenantId, input.context.userId, clientLimit + 1, OPEN_STAGES],
      ),
    ]);
    const summarize = (row: Record<string, unknown>): WorkCenterClientSummary => ({
      id: String(row.wc_client_id),
      name: String(row.wc_client_name),
      stage: String(row.wc_client_stage) as ClientStage,
      nextFollowUpAt: toDate(row.wc_client_next_follow_up_at),
      lastContactedAt: toDate(row.wc_client_last_contacted_at),
      updatedAt: toDate(row.wc_client_updated_at) ?? new Date(),
    });
    const canWrite = (row: Record<string, unknown>) => resolveRecordVisibility(input.context, {
      tenantId: String(row.wc_client_tenant_id),
      currentOwnerUserId: String(row.wc_client_owner_id),
      visibilityScope: row.wc_client_visibility_scope,
      ownerResolutionStatus: row.wc_client_owner_resolution_status,
    }).canWrite;

    return {
      tasks: taskRes.rows.slice(0, taskLimit).map((row) => ({ task: mapTask(row), client: summarize(row), canWrite: canWrite(row) })),
      followUps: followUpRes.rows.slice(0, followUpLimit).map((row) => ({ followUp: mapFollowUp(row), client: summarize(row), canWrite: canWrite(row) })),
      clients: clientRes.rows.slice(0, clientLimit).map((row) => ({ client: summarize(row), canWrite: canWrite(row) })),
      hasMoreTasks: taskRes.rows.length > taskLimit,
      hasMoreFollowUps: followUpRes.rows.length > followUpLimit,
      hasMoreClients: clientRes.rows.length > clientLimit,
    };
  });
}

/** Property list path guarded by the authenticated RequestContext resolver. */
export async function listPropertiesForContext(input: {
  context: RequestContext;
  lifecycleStatus?: LifecycleFilter;
  createdSince?: Date;
}): Promise<VisibleProperty[]> {
  return withPostgresAuthContext(input.context.externalAuthSubject, async () => {
    await ensureSchema();
    const lifecycleStatus = input.lifecycleStatus ?? "active";
    const propertyValues: Array<string> = [input.context.tenantId, lifecycleStatus];
    const createdSinceClause = input.createdSince ? " AND created_at >= $3" : "";
    if (input.createdSince) propertyValues.push(input.createdSince.toISOString());
    const result = await getPool().query(
      `SELECT * FROM properties
       WHERE tenant_id = $1
         AND ($2 = 'all' OR lifecycle_status = $2)${createdSinceClause}
       ORDER BY created_at DESC`,
      propertyValues,
    );
    return result.rows.flatMap((row) => {
      const property = mapProperty(row);
      const resolution = resolveRecordVisibility(input.context, {
        ...property,
        tenantId: row.tenant_id == null ? null : String(row.tenant_id),
        currentOwnerUserId: row.current_owner_user_id == null ? null : String(row.current_owner_user_id),
        visibilityScope: row.visibility_scope,
        ownerResolutionStatus: row.owner_resolution_status,
      });
      return resolution.canRead ? [{ property, resolution }] : [];
    });
  });
}

/**
 * Property rows do not have updated_at. Use the tenant audit trail for
 * supported property-changing actions, then apply the same record visibility
 * resolver before returning anything to the page.
 */
export async function listRecentPropertyActivitiesForContext(input: {
  context: RequestContext;
  since: Date;
  limit?: number;
}): Promise<RecentPropertyActivity[]> {
  return withPostgresAuthContext(input.context.externalAuthSubject, async () => {
    await ensureSchema();
    const limit = input.limit === undefined ? undefined : Math.max(1, Math.trunc(input.limit));
    const result = await getPool().query(
      `WITH latest_property_activity AS (
         SELECT DISTINCT ON (a.target_id)
             p.*,
             a.created_at AS property_activity_at,
             a.action AS property_activity_action
          FROM audit_logs AS a
          JOIN properties AS p
            ON p.id = a.target_id
           AND p.tenant_id = a.tenant_id
         WHERE a.tenant_id = $1
           AND a.target_type = 'property'
           AND a.action = ANY($2::text[])
           AND a.created_at >= $3
           AND COALESCE(p.lifecycle_status, 'active') = 'active'
         ORDER BY a.target_id, a.created_at DESC, a.id DESC
       )
       SELECT *
       FROM latest_property_activity
       ORDER BY property_activity_at DESC, id DESC`,
      [
        input.context.tenantId,
        ["property_created", "property_updated", "object_import_confirm", "record_archived", "record_restored"],
        input.since.toISOString(),
      ],
    );
    return result.rows
      .map((row) => {
        const property = mapProperty(row);
        const resolution = resolveRecordVisibility(input.context, {
          ...property,
          tenantId: row.tenant_id == null ? null : String(row.tenant_id),
          currentOwnerUserId: row.current_owner_user_id == null ? null : String(row.current_owner_user_id),
          visibilityScope: row.visibility_scope,
          ownerResolutionStatus: row.owner_resolution_status,
        });
        const changedAt = toDate(row.property_activity_at);
        return resolution.canRead && changedAt
          ? { property, resolution, changedAt, action: String(row.property_activity_action) }
          : null;
      })
      .filter((item): item is RecentPropertyActivity => item !== null)
      .sort((a, b) => b.changedAt.getTime() - a.changedAt.getTime() || a.property.id.localeCompare(b.property.id))
      .slice(0, limit);
  });
}

export type VisiblePropertyDetail = {
  property: Property | null;
  resolution: import("@/lib/visibility-resolver").VisibilityResolution;
};

/** Property detail path guarded by the authenticated RequestContext resolver. */
export async function getPropertyDetailForContext(input: {
  context: RequestContext;
  propertyId: string;
}): Promise<VisiblePropertyDetail> {
  const resolved = await resolvePropertyVisibilityForContext(input);
  return { property: resolved.record, resolution: resolved.resolution };
}

export async function getClientById(clientId: string, tenantId?: string) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const result = await getPool().query("SELECT * FROM clients WHERE id = $1 AND tenant_id = $2 AND owner_resolution_status = 'resolved' AND current_owner_user_id IS NOT NULL LIMIT 1", [
    clientId,
    scopeTenantId,
  ]);
  return result.rows[0] ? mapClient(result.rows[0]) : null;
}

export async function getClientDetail(clientId: string, tenantId?: string) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);

  const [clientRes, quoteRes, followRes, taskRes] = await Promise.all([
    getPool().query("SELECT * FROM clients WHERE id = $1 AND tenant_id = $2 AND owner_resolution_status = 'resolved' AND current_owner_user_id IS NOT NULL LIMIT 1", [clientId, scopeTenantId]),
    getPool().query("SELECT * FROM quotations WHERE client_id = $1 AND tenant_id = $2 ORDER BY created_at DESC", [
      clientId,
      scopeTenantId,
    ]),
    getPool().query("SELECT * FROM follow_ups WHERE client_id = $1 AND tenant_id = $2 ORDER BY created_at DESC", [
      clientId,
      scopeTenantId,
    ]),
    getPool().query(
      `SELECT * FROM tasks
       WHERE client_id = $1 AND tenant_id = $2
       ORDER BY
         CASE status WHEN 'pending' THEN 0 WHEN 'done' THEN 1 ELSE 2 END,
         due_at ASC NULLS LAST,
         created_at DESC`,
      [clientId, scopeTenantId]
    ),
  ]);

  if (!clientRes.rows[0]) return null;
  const client = mapClient(clientRes.rows[0]);

  const propertyIds = quoteRes.rows.map((row) => row.property_id).filter(Boolean) as string[];
  const properties = new Map<string, Property>();
  if (propertyIds.length > 0) {
    const propRes = await getPool().query("SELECT * FROM properties WHERE id = ANY($1) AND tenant_id = $2", [
      propertyIds,
      scopeTenantId,
    ]);
    propRes.rows.forEach((row) => {
      const property = mapProperty(row);
      properties.set(property.id, property);
    });
  }

  const ownerRes = await getPool().query("SELECT * FROM users WHERE id = $1 LIMIT 1", [client.ownerUserId]);
  const owner = ownerRes.rows[0] ? mapUser(ownerRes.rows[0]) : await getDefaultUser();

  return {
    ...client,
    quotations: quoteRes.rows.map((row) => {
      const quote = mapQuotation(row);
      return {
        ...quote,
        property: quote.propertyId ? properties.get(quote.propertyId) : undefined,
      };
    }),
    followUps: followRes.rows.map(mapFollowUp),
    tasks: taskRes.rows.map(mapTask),
    ownerUser: owner!,
  };
}

export type VisibleClientDetail = {
  detail: NonNullable<Awaited<ReturnType<typeof getClientDetail>>> | null;
  resolution: import("@/lib/visibility-resolver").VisibilityResolution;
};

/** Person detail path with independent authorization for referenced properties. */
export async function getClientDetailForContext(input: {
  context: RequestContext;
  clientId: string;
}): Promise<VisibleClientDetail> {
  const resolved = await resolveClientVisibilityForContext(input);
  if (!resolved.record || !resolved.resolution.canRead) return { detail: null, resolution: resolved.resolution };
  const detail = await getClientDetail(input.clientId, input.context.tenantId);
  if (!detail) return { detail: null, resolution: resolved.resolution };
  const current = resolveRecordVisibility(input.context, detail);
  if (!current.canRead) return { detail: null, resolution: current };
  if (!current.canWrite) {
    const grant = (await listDisclosureGrants(input.context, { kind: "client", id: detail.id }))
      .find(g => g.membershipId === input.context.membershipId && g.ownerId === detail.currentOwnerUserId);
    const projected = clientSummary(detail, grant?.level);
    return { resolution: current, detail: {
      ...projected, quotations: [], tasks: [], followUps: [],
      ownerUser: { id: detail.ownerUser.id, name: detail.ownerUser.name, email: "", passwordHash: "", createdAt: detail.ownerUser.createdAt },
    } };
  }
  const quotationResults = await Promise.all(detail.quotations.map(async (quote) => {
    if (!quote.propertyId) return quote;
    const property = await resolvePropertyVisibilityForContext({ context: input.context, propertyId: quote.propertyId });
    return property.record ? { ...quote, property: property.record } : null;
  }));
  const quotations = quotationResults.filter((quote): quote is NonNullable<typeof quote> => quote !== null);
  return { detail: { ...detail, quotations }, resolution: resolved.resolution };
}

export async function getBoardData(userId: string, tenantId?: string) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const result = await getPool().query(
    "SELECT * FROM clients WHERE owner_user_id = $1 AND tenant_id = $2 AND owner_resolution_status = 'resolved' AND current_owner_user_id IS NOT NULL ORDER BY updated_at DESC",
    [userId, scopeTenantId],
  );
  const clients = result.rows.map(mapClient);

  return clients.reduce<Record<ClientStage, Client[]>>(
    (acc, client) => {
      acc[client.stage].push(client);
      return acc;
    },
    {
      lead: [],
      contacted: [],
      quoted: [],
      viewing: [],
      negotiating: [],
      won: [],
      lost: [],
    }
  );
}

export async function listQuoteFormData(tenantId?: string, lifecycleStatus: LifecycleFilter = "active") {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const [clientsRes, propertiesRes] = await Promise.all([
    getPool().query(
      "SELECT id, name, lifecycle_status FROM clients WHERE tenant_id = $1 AND owner_resolution_status = 'resolved' AND current_owner_user_id IS NOT NULL AND ($2 = 'all' OR lifecycle_status = $2) ORDER BY updated_at DESC",
      [scopeTenantId, lifecycleStatus],
    ),
    getPool().query(
      "SELECT id, name, area, listing_price, management_fee, repair_fee, lifecycle_status FROM properties WHERE tenant_id = $1 AND owner_resolution_status = 'resolved' AND current_owner_user_id IS NOT NULL AND ($2 = 'all' OR lifecycle_status = $2) ORDER BY created_at DESC",
      [scopeTenantId, lifecycleStatus],
    ),
  ]);

  return {
    clients: clientsRes.rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      lifecycleStatus: (row.lifecycle_status ?? "active") as LifecycleStatus,
    })),
    properties: propertiesRes.rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      area: row.area != null ? String(row.area) : null,
      listingPrice: Number(row.listing_price ?? 0),
      managementFee: row.management_fee != null ? Number(row.management_fee) : null,
      repairFee: row.repair_fee != null ? Number(row.repair_fee) : null,
      lifecycleStatus: (row.lifecycle_status ?? "active") as LifecycleStatus,
    })),
  };
}

export async function setBrokerageCaseLifecycleStatus(input: {
  tenantId?: string;
  userId: string;
  caseId: string;
  status: LifecycleStatus;
  archivedById?: string;
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `UPDATE brokerage_cases
        SET lifecycle_status = $4,
            archived_at = CASE WHEN $4 = 'archived' THEN NOW() ELSE NULL END,
            archived_by_id = CASE WHEN $4 = 'archived' THEN COALESCE($5, $2) ELSE NULL END,
            updated_at = NOW()
      WHERE id = $1 AND current_owner_user_id = $2 AND tenant_id = $3
        AND owner_resolution_status = 'resolved'
      RETURNING *`,
    [input.caseId, input.userId, scopeTenantId, input.status, input.archivedById ?? null],
  );
  return result.rows[0] ? mapBrokerageCase(result.rows[0]) : null;
}

export async function setClientLifecycleStatus(input: {
  tenantId?: string;
  userId: string;
  clientId: string;
  status: LifecycleStatus;
  archivedById?: string;
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `UPDATE clients
        SET lifecycle_status = $4,
            archived_at = CASE WHEN $4 = 'archived' THEN NOW() ELSE NULL END,
            archived_by_id = CASE WHEN $4 = 'archived' THEN COALESCE($5, $2) ELSE NULL END,
            updated_at = NOW()
      WHERE id = $1 AND current_owner_user_id = $2 AND owner_resolution_status = 'resolved' AND tenant_id = $3
      RETURNING *`,
    [input.clientId, input.userId, scopeTenantId, input.status, input.archivedById ?? null],
  );
  return result.rows[0] ? mapClient(result.rows[0]) : null;
}

export async function setPropertyLifecycleStatus(input: {
  tenantId?: string;
  propertyId: string;
  status: LifecycleStatus;
  archivedById?: string;
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `UPDATE properties
        SET lifecycle_status = $3,
            archived_at = CASE WHEN $3 = 'archived' THEN NOW() ELSE NULL END,
            archived_by_id = CASE WHEN $3 = 'archived' THEN $4 ELSE NULL END
      WHERE id = $1 AND tenant_id = $2
      RETURNING *`,
    [input.propertyId, scopeTenantId, input.status, input.archivedById ?? null],
  );
  return result.rows[0] ? mapProperty(result.rows[0]) : null;
}

export async function setRecordLifecycleWithAudit(input: SetRecordLifecycleWithAuditInput) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);

  return withTransaction(async (client) => {
    let updatedRow: Record<string, unknown> | undefined;
    if (input.entityType === "case") {
      const updateResult = await client.query(
        `UPDATE brokerage_cases
            SET lifecycle_status = $4,
                archived_at = CASE WHEN $4 = 'archived' THEN NOW() ELSE NULL END,
                archived_by_id = CASE WHEN $4 = 'archived' THEN COALESCE($5, $2) ELSE NULL END,
                updated_at = NOW()
          WHERE id = $1 AND current_owner_user_id = $2 AND tenant_id = $3
            AND owner_resolution_status = 'resolved'
          RETURNING *`,
        [input.entityId, input.userId, scopeTenantId, input.status, input.archivedById ?? null],
      );
      updatedRow = updateResult.rows[0];
    } else if (input.entityType === "party") {
      const updateResult = await client.query(
        `UPDATE clients
            SET lifecycle_status = $4,
                archived_at = CASE WHEN $4 = 'archived' THEN NOW() ELSE NULL END,
                archived_by_id = CASE WHEN $4 = 'archived' THEN COALESCE($5, $2) ELSE NULL END,
                updated_at = NOW()
          WHERE id = $1 AND current_owner_user_id = $2 AND owner_resolution_status = 'resolved' AND tenant_id = $3
          RETURNING *`,
        [input.entityId, input.userId, scopeTenantId, input.status, input.archivedById ?? null],
      );
      updatedRow = updateResult.rows[0];
    } else {
      const updateResult = await client.query(
        `UPDATE properties
            SET lifecycle_status = $3,
                archived_at = CASE WHEN $3 = 'archived' THEN NOW() ELSE NULL END,
                archived_by_id = CASE WHEN $3 = 'archived' THEN $4 ELSE NULL END
          WHERE id = $1 AND tenant_id = $2
          RETURNING *`,
        [input.entityId, scopeTenantId, input.status, input.archivedById ?? null],
      );
      updatedRow = updateResult.rows[0];
    }

    if (!updatedRow) return null;

    await client.query(
      `INSERT INTO audit_logs (
        id, tenant_id, user_id, actor_id, action, target_type, target_id, message, context_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
      [
        genId("audit"),
        scopeTenantId,
        input.userId,
        input.userId,
        input.status === "archived" ? "record_archived" : "record_restored",
        input.entityType === "party" ? "client" : input.entityType,
        input.entityId,
        input.status === "archived" ? "记录已归档。" : "记录已恢复。",
        JSON.stringify({}),
      ],
    );

    if (input.entityType === "case") return mapBrokerageCase(updatedRow);
    if (input.entityType === "party") return mapClient(updatedRow);
    return mapProperty(updatedRow);
  });
}

export async function addProperty(input: {
  id?: string;
  tenantId?: string;
  createdByUserId?: string;
  currentOwnerUserId?: string;
  name: string;
  area?: string;
  address?: string;
  furigana?: string;
  roomNumber?: string;
  postalCode?: string;
  usage?: string;
  listingPrice: number;
  listingRent?: number;
  listingCommonFee?: number;
  sizeSqm?: number;
  managementFee?: number;
  repairFee?: number;
  notes?: string;
  businessFields?: Record<string, string>;
  reviewState?: PropertyReviewState;
  entryRequest?: { requestKey: string; claimToken: string };
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const ownerUserId = input.currentOwnerUserId?.trim() || null;
  const visibilityScope = ownerUserId
    ? await resolveMemberVisibilityScope(scopeTenantId, ownerUserId, "property")
    : "private";
  return withTransaction(async (client) => {
    if (input.entryRequest) {
      const fence = await client.query(
        `SELECT 1 FROM entry_request_claims
          WHERE tenant_id=$1 AND user_id=$2 AND request_key=$3
            AND target_type='property' AND state='claimed' AND claim_token=$4
          FOR UPDATE`,
        [scopeTenantId, ownerUserId, input.entryRequest.requestKey.trim(), input.entryRequest.claimToken.trim()],
      );
      if (!fence.rowCount) throw new Error("entry_request_claim_fenced");
    }
    const result = await client.query(
    `INSERT INTO properties (
      id, tenant_id, name, area, address, furigana, room_number, postal_code, usage, listing_price, listing_rent, listing_common_fee, size_sqm, management_fee, repair_fee, notes, business_fields, review_state,
      created_by_user_id, current_owner_user_id, visibility_scope, owner_resolution_status
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18::jsonb,$19,$20,$21,$22)
    RETURNING *`,
    [
      input.id?.trim() || genId("prop"),
      scopeTenantId,
      input.name,
      input.area ?? null,
      input.address ?? null,
      input.furigana ?? null,
      input.roomNumber ?? null,
      input.postalCode ?? null,
      input.usage ?? null,
      input.listingPrice,
      input.listingRent ?? null,
      input.listingCommonFee ?? null,
      input.sizeSqm ?? null,
      input.managementFee ?? null,
      input.repairFee ?? null,
      input.notes ?? null,
      JSON.stringify(normalizePropertyBusinessFields(input.businessFields)),
      input.reviewState ? JSON.stringify(input.reviewState) : null,
      input.createdByUserId?.trim() || null,
      ownerUserId,
      visibilityScope,
      ownerUserId ? "resolved" : "pending_confirmation",
    ]
    );
    return mapProperty(result.rows[0]);
  });
}

export async function getPropertyById(propertyId: string, tenantId?: string) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const result = await getPool().query(
    "SELECT * FROM properties WHERE id = $1 AND tenant_id = $2 AND owner_resolution_status = 'resolved' AND current_owner_user_id IS NOT NULL LIMIT 1",
    [propertyId, scopeTenantId],
  );
  return result.rows[0] ? mapProperty(result.rows[0]) : null;
}

export async function updateProperty(
  propertyId: string,
  input: {
    tenantId?: string;
    name: string;
    area?: string;
    address?: string;
    furigana?: string;
    roomNumber?: string;
    postalCode?: string;
    usage?: string;
    listingPrice: number;
    listingRent?: number;
    listingCommonFee?: number;
    sizeSqm?: number;
    managementFee?: number;
    repairFee?: number;
    notes?: string;
    businessFields?: Record<string, string>;
    reviewState?: PropertyReviewState;
  },
) {
  assertNoForbiddenRecordInput(input, { allowTenantId: true });
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const existing = await getPool().query("SELECT furigana, room_number, postal_code, usage, listing_rent, listing_common_fee, business_fields FROM properties WHERE id = $1 AND tenant_id = $2 LIMIT 1", [propertyId, scopeTenantId]);
  if (!existing.rows[0]) return null;
  const existingProperty = existing.rows[0] as Record<string, unknown>;
  const hasInput = (key: string) => Object.prototype.hasOwnProperty.call(input, key);
  const profileValues = {
    furigana: hasInput("furigana") ? input.furigana ?? null : existingProperty.furigana ?? null,
    roomNumber: hasInput("roomNumber") ? input.roomNumber ?? null : existingProperty.room_number ?? null,
    postalCode: hasInput("postalCode") ? input.postalCode ?? null : existingProperty.postal_code ?? null,
    usage: hasInput("usage") ? input.usage ?? null : existingProperty.usage ?? null,
    listingRent: hasInput("listingRent") ? input.listingRent ?? null : existingProperty.listing_rent ?? null,
    listingCommonFee: hasInput("listingCommonFee") ? input.listingCommonFee ?? null : existingProperty.listing_common_fee ?? null,
    businessFields: hasInput("businessFields") ? normalizePropertyBusinessFields(input.businessFields) : normalizePropertyBusinessFields(existingProperty.business_fields),
  };
  const result = await getPool().query(
    `UPDATE properties
        SET name = $3,
            area = $4,
            address = $5,
            furigana = $6,
            room_number = $7,
            postal_code = $8,
            usage = $9,
            listing_price = $10,
            listing_rent = $11,
            listing_common_fee = $12,
            size_sqm = $13,
            management_fee = $14,
            repair_fee = $15,
            notes = $16,
            business_fields = $17::jsonb,
            review_state = COALESCE($18::jsonb, review_state)
      WHERE id = $1 AND tenant_id = $2
      RETURNING *`,
    [
      propertyId,
      scopeTenantId,
      input.name,
      input.area ?? null,
      input.address ?? null,
      profileValues.furigana,
      profileValues.roomNumber,
      profileValues.postalCode,
      profileValues.usage,
      input.listingPrice,
      profileValues.listingRent,
      profileValues.listingCommonFee,
      input.sizeSqm ?? null,
      input.managementFee ?? null,
      input.repairFee ?? null,
      input.notes ?? null,
      JSON.stringify(profileValues.businessFields),
      input.reviewState ? JSON.stringify(input.reviewState) : null,
    ],
  );
  return result.rows[0] ? mapProperty(result.rows[0]) : null;
}

export async function listQuotations(limit?: number, tenantId?: string): Promise<DashboardQuoteItem[]> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const hasLimit = typeof limit === "number";
  const quoteRes = hasLimit
    ? await getPool().query("SELECT * FROM quotations WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2", [
        scopeTenantId,
        limit,
      ])
    : await getPool().query("SELECT * FROM quotations WHERE tenant_id = $1 ORDER BY created_at DESC", [scopeTenantId]);

  const quotes = quoteRes.rows.map(mapQuotation);
  if (quotes.length === 0) return [];

  const clientIds = [...new Set(quotes.map((item) => item.clientId))];
  const propertyIds = [...new Set(quotes.map((item) => item.propertyId).filter(Boolean) as string[])];

  const [clientRes, propertyRes] = await Promise.all([
    getPool().query("SELECT * FROM clients WHERE id = ANY($1) AND tenant_id = $2", [clientIds, scopeTenantId]),
    propertyIds.length > 0
      ? getPool().query("SELECT * FROM properties WHERE id = ANY($1) AND tenant_id = $2", [propertyIds, scopeTenantId])
      : Promise.resolve({ rows: [] as Array<Record<string, unknown>> }),
  ]);

  const clients = new Map(clientRes.rows.map((row) => {
    const client = mapClient(row);
    return [client.id, client] as const;
  }));

  const properties = new Map(propertyRes.rows.map((row) => {
    const property = mapProperty(row);
    return [property.id, property] as const;
  }));

  const items: DashboardQuoteItem[] = [];
  for (const quote of quotes) {
    const client = clients.get(quote.clientId);
    if (!client) continue;
    items.push({
      ...quote,
      client,
      property: quote.propertyId ? properties.get(quote.propertyId) : undefined,
    });
  }
  return items;
}

/** Resolver-bound quotation projection; hidden related records are excluded. */
export async function listQuotationsForContext(input: { context: RequestContext; limit?: number }): Promise<DashboardQuoteItem[]> {
  // Quote history preserves the legacy all-lifecycle list contract. Archived
  // person/property records remain readable to authorized users, so list and
  // detail/count must apply the same lifecycle semantics.
  const visibleClients = await listClientsForContext({ context: input.context, filter: { lifecycleStatus: "all", sort: "recent_created" } });
  const visibleProperties = await listPropertiesForContext({ context: input.context, lifecycleStatus: "all" });
  const clientIds = new Set(visibleClients.filter((item) => item.resolution.canRead).map((item) => item.client?.id).filter(Boolean));
  const propertyIds = new Set(visibleProperties.filter((item) => item.resolution.canRead).map((item) => item.property?.id).filter(Boolean));
  if (clientIds.size === 0) return [];
  const visibleClientIds = [...clientIds];
  const visiblePropertyIds = [...propertyIds];
  const quoteRes = await getPool().query(
    `SELECT * FROM quotations
      WHERE tenant_id = $1
        AND client_id = ANY($2)
        AND (property_id IS NULL OR property_id = ANY($3))
      ORDER BY created_at DESC
      LIMIT $4`,
    [input.context.tenantId, visibleClientIds, visiblePropertyIds, input.limit ?? 100],
  );
  const quotes = quoteRes.rows.map(mapQuotation);
  if (quotes.length === 0) return [];
  const [propertyRes] = await Promise.all([
    visiblePropertyIds.length > 0
      ? getPool().query("SELECT * FROM properties WHERE id = ANY($1) AND tenant_id = $2", [visiblePropertyIds, input.context.tenantId])
      : Promise.resolve({ rows: [] as Array<Record<string, unknown>> }),
  ]);
  const clients = new Map(visibleClients.map(({ client }) => [client.id, client] as const));
  const properties = new Map(propertyRes.rows.map((row) => [String(row.id), mapProperty(row)] as const));
  return quotes.flatMap((quote) => {
    const client = clients.get(quote.clientId);
    if (!client) return [];
    return [{ ...quote, client, property: quote.propertyId ? properties.get(quote.propertyId) : undefined }];
  });
}

export async function getQuotationById(quoteId: string, tenantId?: string) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);

  const quoteRes = await getPool().query("SELECT * FROM quotations WHERE id = $1 AND tenant_id = $2 LIMIT 1", [
    quoteId,
    scopeTenantId,
  ]);
  const row = quoteRes.rows[0];
  if (!row) return null;

  const quote = mapQuotation(row);
  const [clientRes, propertyRes] = await Promise.all([
    getPool().query("SELECT * FROM clients WHERE id = $1 AND tenant_id = $2 LIMIT 1", [quote.clientId, scopeTenantId]),
    quote.propertyId
      ? getPool().query("SELECT * FROM properties WHERE id = $1 AND tenant_id = $2 LIMIT 1", [
          quote.propertyId,
          scopeTenantId,
        ])
      : Promise.resolve({ rows: [] as Array<Record<string, unknown>> }),
  ]);

  return {
    ...quote,
    client: clientRes.rows[0] ? mapClient(clientRes.rows[0]) : undefined,
    property: propertyRes.rows[0] ? mapProperty(propertyRes.rows[0]) : undefined,
  };
}

/** Resolver-bound quotation detail; both related records must be readable. */
export async function getQuotationByIdForContext(input: { context: RequestContext; quoteId: string }): Promise<DashboardQuoteItem | null> {
  const quote = await getQuotationById(input.quoteId, input.context.tenantId);
  if (!quote?.client) return null;
  const client = await resolveClientVisibilityForContext({ context: input.context, clientId: quote.client.id });
  if (!client.record) return null;
  if (!quote.propertyId) return { ...quote, client: client.record, property: undefined };
  const property = await resolvePropertyVisibilityForContext({ context: input.context, propertyId: quote.propertyId });
  if (!property.record) return null;
  return { ...quote, client: client.record, property: property.record };
}

export async function addClient(input: {
  id?: string;
  tenantId?: string;
  ownerUserId: string;
  name: string;
  nameLatin?: string;
  nameKanji?: string;
  nameKatakana?: string;
  phone: string;
  lineId?: string;
  email?: string;
  furigana?: string;
  birthDate?: Date;
  gender?: string;
  currentPostalCode?: string;
  currentAddress?: string;
  employerName?: string;
  employerAddress?: string;
  employerPhone?: string;
  employerFax?: string;
  annualIncome?: number;
  annualIncomeAsOf?: Date;
  annualIncomeSource?: string;
  budgetMin?: number;
  budgetMax?: number;
  budgetType: BudgetType;
  preferredArea?: string;
  firstChoiceArea?: string;
  secondChoiceArea?: string;
  purpose: Purpose;
  loanPreApprovalStatus: LoanPreApprovalStatus;
  desiredMoveInPeriod?: string;
  stage: ClientStage;
  temperature: Temperature;
  brokerageContractType: BrokerageContractType;
  brokerageContractSignedAt?: Date;
  brokerageContractExpiresAt?: Date;
  importantMattersExplainedAt?: Date;
  contractDocumentDeliveredAt?: Date;
  personalInfoConsentAt?: Date;
  amlCheckStatus: AmlCheckStatus;
  nextFollowUpAt?: Date;
  notes?: string;
  entryRequest?: { requestKey: string; claimToken: string };
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const id = input.id?.trim() || genId("client");
  const visibilityScope = await resolveMemberVisibilityScope(scopeTenantId, input.ownerUserId, "person");

  return withTransaction(async (client) => {
    if (input.entryRequest) {
      const fence = await client.query(
        `SELECT 1 FROM entry_request_claims
          WHERE tenant_id=$1 AND user_id=$2 AND request_key=$3
            AND target_type='client' AND state='claimed' AND claim_token=$4
          FOR UPDATE`,
        [scopeTenantId, input.ownerUserId, input.entryRequest.requestKey.trim(), input.entryRequest.claimToken.trim()],
      );
      if (!fence.rowCount) throw new Error("entry_request_claim_fenced");
    }
    const result = await client.query(
    `INSERT INTO clients (
      id, tenant_id, name, name_latin, name_kanji, name_katakana, phone, line_id, email, furigana, birth_date, gender, current_postal_code, current_address,
      employer_name, employer_address, employer_phone, employer_fax, annual_income, annual_income_as_of, annual_income_source,
      budget_min, budget_max, budget_type, preferred_area,
      first_choice_area, second_choice_area, purpose, loan_pre_approval_status, desired_move_in_period,
      stage, temperature, brokerage_contract_type, brokerage_contract_signed_at, brokerage_contract_expires_at,
      important_matters_explained_at, contract_document_delivered_at, personal_info_consent_at, aml_check_status,
      next_follow_up_at, notes, owner_user_id, created_by_user_id, current_owner_user_id,
      visibility_scope, owner_resolution_status
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46)
    RETURNING *`,
    [
      id,
      scopeTenantId,
      input.name,
      input.nameLatin ?? null,
      input.nameKanji ?? null,
      input.nameKatakana ?? null,
      input.phone,
      input.lineId ?? null,
      input.email ?? null,
      input.furigana ?? null,
      toSqlDateOnly(input.birthDate),
      input.gender ?? null,
      input.currentPostalCode ?? null,
      input.currentAddress ?? null,
      input.employerName ?? null,
      input.employerAddress ?? null,
      input.employerPhone ?? null,
      input.employerFax ?? null,
      input.annualIncome ?? null,
      toSqlDateOnly(input.annualIncomeAsOf),
      input.annualIncomeSource ?? null,
      input.budgetMin ?? null,
      input.budgetMax ?? null,
      input.budgetType,
      input.preferredArea ?? null,
      input.firstChoiceArea ?? null,
      input.secondChoiceArea ?? null,
      input.purpose,
      input.loanPreApprovalStatus,
      input.desiredMoveInPeriod ?? null,
      input.stage,
      input.temperature,
      input.brokerageContractType,
      input.brokerageContractSignedAt ?? null,
      input.brokerageContractExpiresAt ?? null,
      input.importantMattersExplainedAt ?? null,
      input.contractDocumentDeliveredAt ?? null,
      input.personalInfoConsentAt ?? null,
      input.amlCheckStatus,
      input.nextFollowUpAt ?? null,
      input.notes ?? null,
      input.ownerUserId,
      input.ownerUserId,
      input.ownerUserId,
      visibilityScope,
      "resolved",
    ]
    );

    return mapClient(result.rows[0]);
  });
}

export async function updateClient(
  clientId: string,
  input: {
    tenantId?: string;
    name: string;
    nameLatin?: string;
    nameKanji?: string;
    nameKatakana?: string;
    phone: string;
    lineId?: string;
    email?: string;
    furigana?: string;
    birthDate?: Date;
    gender?: string;
    currentPostalCode?: string;
    currentAddress?: string;
    employerName?: string;
    employerAddress?: string;
    employerPhone?: string;
    employerFax?: string;
    annualIncome?: number;
    annualIncomeAsOf?: Date;
    annualIncomeSource?: string;
    budgetMin?: number;
    budgetMax?: number;
    budgetType: BudgetType;
    preferredArea?: string;
    firstChoiceArea?: string;
    secondChoiceArea?: string;
    purpose: Purpose;
    loanPreApprovalStatus: LoanPreApprovalStatus;
    desiredMoveInPeriod?: string;
    stage: ClientStage;
    temperature: Temperature;
    brokerageContractType: BrokerageContractType;
    brokerageContractSignedAt?: Date;
    brokerageContractExpiresAt?: Date;
    importantMattersExplainedAt?: Date;
    contractDocumentDeliveredAt?: Date;
    personalInfoConsentAt?: Date;
    amlCheckStatus: AmlCheckStatus;
    nextFollowUpAt?: Date;
    notes?: string;
  }
) {
  assertNoForbiddenRecordInput(input, { allowTenantId: true });
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const existing = await getPool().query("SELECT name_latin, name_kanji, name_katakana, furigana, birth_date, gender, current_postal_code, current_address, employer_name, employer_address, employer_phone, employer_fax, annual_income, annual_income_as_of, annual_income_source FROM clients WHERE id = $1 AND tenant_id = $2 LIMIT 1", [clientId, scopeTenantId]);
  if (!existing.rows[0]) return null;
  const existingClient = existing.rows[0] as Record<string, unknown>;
  const hasInput = (key: string) => Object.prototype.hasOwnProperty.call(input, key);
  const profileValues = {
    nameLatin: hasInput("nameLatin") ? input.nameLatin ?? null : existingClient.name_latin ?? null,
    nameKanji: hasInput("nameKanji") ? input.nameKanji ?? null : existingClient.name_kanji ?? null,
    nameKatakana: hasInput("nameKatakana") ? input.nameKatakana ?? null : existingClient.name_katakana ?? null,
    furigana: hasInput("furigana") ? input.furigana ?? null : existingClient.furigana ?? null,
    birthDate: hasInput("birthDate") ? toSqlDateOnly(input.birthDate) : existingClient.birth_date ?? null,
    gender: hasInput("gender") ? input.gender ?? null : existingClient.gender ?? null,
    currentPostalCode: hasInput("currentPostalCode") ? input.currentPostalCode ?? null : existingClient.current_postal_code ?? null,
    currentAddress: hasInput("currentAddress") ? input.currentAddress ?? null : existingClient.current_address ?? null,
    employerName: hasInput("employerName") ? input.employerName ?? null : existingClient.employer_name ?? null,
    employerAddress: hasInput("employerAddress") ? input.employerAddress ?? null : existingClient.employer_address ?? null,
    employerPhone: hasInput("employerPhone") ? input.employerPhone ?? null : existingClient.employer_phone ?? null,
    employerFax: hasInput("employerFax") ? input.employerFax ?? null : existingClient.employer_fax ?? null,
    annualIncome: hasInput("annualIncome") ? input.annualIncome ?? null : existingClient.annual_income ?? null,
    annualIncomeAsOf: hasInput("annualIncomeAsOf") ? toSqlDateOnly(input.annualIncomeAsOf) : existingClient.annual_income_as_of ?? null,
    annualIncomeSource: hasInput("annualIncomeSource") ? input.annualIncomeSource ?? null : existingClient.annual_income_source ?? null,
  };

  const result = await getPool().query(
    `UPDATE clients SET
      name = $2,
      name_latin = $3,
      name_kanji = $4,
      name_katakana = $5,
      phone = $6,
      line_id = $7,
      email = $8,
      furigana = $9,
      birth_date = $10,
      gender = $11,
      current_postal_code = $12,
      current_address = $13,
      employer_name = $14,
      employer_address = $15,
      employer_phone = $16,
      employer_fax = $17,
      annual_income = $18,
      annual_income_as_of = $19,
      annual_income_source = $20,
      budget_min = $21,
      budget_max = $22,
      budget_type = $23,
      preferred_area = $24,
      first_choice_area = $25,
      second_choice_area = $26,
      purpose = $27,
      loan_pre_approval_status = $28,
      desired_move_in_period = $29,
      stage = $30,
      temperature = $31,
      brokerage_contract_type = $32,
      brokerage_contract_signed_at = $33,
      brokerage_contract_expires_at = $34,
      important_matters_explained_at = $35,
      contract_document_delivered_at = $36,
      personal_info_consent_at = $37,
      aml_check_status = $38,
      next_follow_up_at = $39,
      notes = $40,
      updated_at = NOW()
    WHERE id = $1 AND tenant_id = $41
    RETURNING *`,
    [
      clientId,
      input.name,
      profileValues.nameLatin,
      profileValues.nameKanji,
      profileValues.nameKatakana,
      input.phone,
      input.lineId ?? null,
      input.email ?? null,
      profileValues.furigana,
      profileValues.birthDate,
      profileValues.gender,
      profileValues.currentPostalCode,
      profileValues.currentAddress,
      profileValues.employerName,
      profileValues.employerAddress,
      profileValues.employerPhone,
      profileValues.employerFax,
      profileValues.annualIncome,
      profileValues.annualIncomeAsOf,
      profileValues.annualIncomeSource,
      input.budgetMin ?? null,
      input.budgetMax ?? null,
      input.budgetType,
      input.preferredArea ?? null,
      input.firstChoiceArea ?? null,
      input.secondChoiceArea ?? null,
      input.purpose,
      input.loanPreApprovalStatus,
      input.desiredMoveInPeriod ?? null,
      input.stage,
      input.temperature,
      input.brokerageContractType,
      input.brokerageContractSignedAt ?? null,
      input.brokerageContractExpiresAt ?? null,
      input.importantMattersExplainedAt ?? null,
      input.contractDocumentDeliveredAt ?? null,
      input.personalInfoConsentAt ?? null,
      input.amlCheckStatus,
      input.nextFollowUpAt ?? null,
      input.notes ?? null,
      scopeTenantId,
    ]
  );

  return result.rows[0] ? mapClient(result.rows[0]) : null;
}

export async function appendFollowUp(input: {
  tenantId?: string;
  clientId: string;
  createdById: string;
  type: FollowUpType;
  content: string;
  nextAction?: string;
  nextFollowUpAt?: Date;
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);

  return withTransaction(async (client) => {
    const followId = genId("followup");
    const followRes = await client.query(
      `INSERT INTO follow_ups (
        id, tenant_id, client_id, type, content, next_action, next_follow_up_at, created_by_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      RETURNING *`,
      [
        followId,
        scopeTenantId,
        input.clientId,
        input.type,
        input.content,
        input.nextAction ?? null,
        input.nextFollowUpAt ?? null,
        input.createdById,
      ]
    );

    await client.query(
      `UPDATE clients
       SET last_contacted_at = NOW(), next_follow_up_at = $2, updated_at = NOW()
       WHERE id = $1 AND tenant_id = $3`,
      [input.clientId, input.nextFollowUpAt ?? null, scopeTenantId]
    );

    return mapFollowUp(followRes.rows[0]);
  });
}

export async function createComplianceTaskFromAlert(input: {
  tenantId?: string;
  clientId: string;
  alertType: ComplianceAlertType;
  alertTitle: string;
  reason: string;
  dueAt?: Date;
  createdById?: string;
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);

  return withTransaction(async (client) => {
    const clientRes = await client.query(
      "SELECT owner_user_id FROM clients WHERE id = $1 AND tenant_id = $2 LIMIT 1 FOR UPDATE",
      [input.clientId, scopeTenantId]
    );
    if (!clientRes.rows[0]) return null;

    const createdById = input.createdById ?? String(clientRes.rows[0].owner_user_id);

    const existingRes = await client.query(
      `SELECT * FROM tasks
       WHERE client_id = $1 AND tenant_id = $2 AND title = $3 AND status = 'pending'
       LIMIT 1`,
      [input.clientId, scopeTenantId, input.alertTitle]
    );
    if (existingRes.rows[0]) {
      return mapTask(existingRes.rows[0]);
    }

    const taskRes = await client.query(
      `INSERT INTO tasks (
        id, tenant_id, client_id, title, due_at, status, created_by_id
      ) VALUES ($1,$2,$3,$4,$5,'pending',$6)
      RETURNING *`,
      [genId("task"), scopeTenantId, input.clientId, input.alertTitle, input.dueAt ?? null, createdById]
    );

    await client.query(
      `INSERT INTO follow_ups (
        id, tenant_id, client_id, type, content, next_action, next_follow_up_at, created_by_id
      ) VALUES ($1,$2,$3,'note',$4,$5,$6,$7)`,
      [
        genId("followup"),
        scopeTenantId,
        input.clientId,
        `法定対応タスクを作成: ${input.alertTitle}`,
        input.reason,
        input.dueAt ?? null,
        createdById,
      ]
    );

    await client.query("UPDATE clients SET updated_at = NOW() WHERE id = $1 AND tenant_id = $2", [
      input.clientId,
      scopeTenantId,
    ]);
    await client.query(
      `INSERT INTO audit_logs (
        id, tenant_id, user_id, actor_id, action, target_type, target_id, message, context_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
      [
        genId("audit"),
        scopeTenantId,
        createdById,
        createdById,
        "compliance_task_created",
        "task",
        String(taskRes.rows[0].id),
        `法定対応タスクを作成しました: ${input.alertTitle}`,
        JSON.stringify({ clientId: input.clientId, alertType: input.alertType }),
      ]
    );

    return mapTask(taskRes.rows[0]);
  });
}

export async function addTask(input: {
  tenantId?: string;
  clientId?: string;
  title: string;
  dueAt?: Date;
  status?: TaskStatus;
  createdById: string;
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const result = await getPool().query(
    `INSERT INTO tasks (
      id, tenant_id, client_id, title, due_at, status, created_by_id
    ) VALUES ($1,$2,$3,$4,$5,$6,$7)
    RETURNING *`,
    [
      genId("task"),
      scopeTenantId,
      input.clientId ?? null,
      input.title,
      input.dueAt ?? null,
      input.status ?? "pending",
      input.createdById,
    ]
  );
  return mapTask(result.rows[0]);
}

export async function addAuditLog(input: {
  tenantId?: string;
  userId?: string;
  actorId?: string;
  action: string;
  targetType: AuditLog["targetType"];
  targetId?: string;
  message: string;
  context?: Record<string, unknown>;
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const actorId = input.actorId ?? input.userId;
  if (!actorId) {
    throw new Error("監査ログに必要な actorId が不足しています。");
  }
  const result = await getPool().query(
    `INSERT INTO audit_logs (
      id, tenant_id, user_id, actor_id, action, target_type, target_id, message, context_json
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
    RETURNING *`,
    [
      genId("audit"),
      scopeTenantId,
      actorId,
      actorId,
      input.action,
      input.targetType,
      input.targetId ?? null,
      input.message,
      JSON.stringify(input.context ?? {}),
    ]
  );
  return mapAuditLog(result.rows[0]);
}

export async function resolveComplianceAlert(input: {
  tenantId?: string;
  clientId: string;
  alertType: ComplianceAlertType;
  resolvedById: string;
  resolvedAt?: Date;
  extendDays?: number;
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);

  return withTransaction(async (client) => {
    const currentRes = await client.query("SELECT * FROM clients WHERE id = $1 AND tenant_id = $2 LIMIT 1 FOR UPDATE", [
      input.clientId,
      scopeTenantId,
    ]);
    if (!currentRes.rows[0]) return null;
    const current = mapClient(currentRes.rows[0]);

    const resolvedAt = input.resolvedAt ?? new Date();
    const updates: string[] = ["updated_at = NOW()"];
    const values: Array<string | Date | number | null> = [input.clientId, scopeTenantId];
    let idx = 3;
    let content = "法定対応を更新しました。";

    const pushSet = (column: string, value: string | Date | null) => {
      updates.push(`${column} = $${idx}`);
      values.push(value);
      idx += 1;
    };

    if (input.alertType === "missing_35") {
      pushSet("important_matters_explained_at", resolvedAt);
      content = "重要事項説明（35条）実施日を記録しました。";
    } else if (input.alertType === "missing_37") {
      pushSet("contract_document_delivered_at", resolvedAt);
      content = "契約書面交付（37条）日を記録しました。";
    } else if (input.alertType === "aml_pending") {
      pushSet("aml_check_status", "verified");
      content = "本人確認/AMLステータスを「確認済み」に更新しました。";
    } else if (input.alertType === "missing_pii_consent") {
      pushSet("personal_info_consent_at", resolvedAt);
      content = "個人情報利用目的の同意確認日を記録しました。";
    } else if (input.alertType === "brokerage_expired" || input.alertType === "brokerage_expiring") {
      const extendDays = input.extendDays && input.extendDays > 0 ? input.extendDays : 90;
      const nextExpire = new Date(resolvedAt.getTime() + extendDays * 24 * 60 * 60 * 1000);
      pushSet("brokerage_contract_signed_at", current.brokerageContractSignedAt ?? resolvedAt);
      pushSet("brokerage_contract_type", current.brokerageContractType === "none" ? "general" : current.brokerageContractType);
      pushSet("brokerage_contract_expires_at", nextExpire);
      content = `媒介契約の満了日を ${extendDays} 日延長して更新しました。`;
    }

    const updateRes = await client.query(
      `UPDATE clients
       SET ${updates.join(", ")}
       WHERE id = $1 AND tenant_id = $2
       RETURNING *`,
      values
    );

    await client.query(
      `INSERT INTO follow_ups (
        id, tenant_id, client_id, type, content, next_action, created_by_id
      ) VALUES ($1,$2,$3,'note',$4,$5,$6)`,
      [
        genId("followup"),
        scopeTenantId,
        input.clientId,
        `法定対応を解消: ${content}`,
        "法定対応記録を再確認",
        input.resolvedById,
      ]
    );
    await client.query(
      `INSERT INTO audit_logs (
        id, tenant_id, user_id, actor_id, action, target_type, target_id, message, context_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
      [
        genId("audit"),
        scopeTenantId,
        input.resolvedById,
        input.resolvedById,
        "compliance_resolved",
        "compliance",
        input.clientId,
        content,
        JSON.stringify({ alertType: input.alertType }),
      ]
    );

    return updateRes.rows[0] ? mapClient(updateRes.rows[0]) : null;
  });
}

export async function updateTaskStatus(input: {
  tenantId?: string;
  taskId: string;
  expectedClientId: string;
  status: TaskStatus;
  updatedById: string;
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const statusLabel = input.status === "done" ? "完了" : input.status === "canceled" ? "取消" : "未着手";

  return withTransaction(async (client) => {
    if (!input.expectedClientId) return null;
    const taskRes = await client.query("SELECT * FROM tasks WHERE id = $1 AND tenant_id = $2 AND client_id = $3 LIMIT 1 FOR UPDATE", [
      input.taskId,
      scopeTenantId,
      input.expectedClientId,
    ]);
    if (!taskRes.rows[0]) return null;
    const task = mapTask(taskRes.rows[0]);

    if (task.status === input.status) return task;

    const updatedRes = await client.query(
      "UPDATE tasks SET status = $2 WHERE id = $1 AND tenant_id = $3 AND client_id = $4 RETURNING *",
      [input.taskId, input.status, scopeTenantId, input.expectedClientId]
    );
    if (!updatedRes.rows[0]) return null;

    if (task.clientId) {
      await client.query(
        `INSERT INTO follow_ups (
          id, tenant_id, client_id, type, content, next_action, created_by_id
        ) VALUES ($1,$2,$3,'note',$4,$5,$6)`,
        [
          genId("followup"),
          scopeTenantId,
          task.clientId,
          `タスク状態を更新: ${task.title}（${statusLabel}）`,
          input.status === "done" ? "次の優先タスクを確認" : "必要に応じて再計画",
          input.updatedById,
        ]
      );
    }
    await client.query(
      `INSERT INTO audit_logs (
        id, tenant_id, user_id, actor_id, action, target_type, target_id, message, context_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
      [
        genId("audit"),
        scopeTenantId,
        input.updatedById,
        input.updatedById,
        "task_status_updated",
        "task",
        input.taskId,
        `${task.title} を ${statusLabel} に更新しました。`,
        JSON.stringify({ status: input.status }),
      ]
    );

    return mapTask(updatedRes.rows[0]);
  });
}

export async function rescheduleTask(input: {
  tenantId?: string;
  taskId: string;
  expectedClientId: string;
  dueAt: Date;
  updatedById: string;
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);

  return withTransaction(async (client) => {
    if (!input.expectedClientId) return null;
    const taskRes = await client.query("SELECT * FROM tasks WHERE id = $1 AND tenant_id = $2 AND client_id = $3 LIMIT 1 FOR UPDATE", [
      input.taskId,
      scopeTenantId,
      input.expectedClientId,
    ]);
    if (!taskRes.rows[0]) return null;
    const task = mapTask(taskRes.rows[0]);

    const updatedRes = await client.query(
      "UPDATE tasks SET due_at = $2, status = 'pending' WHERE id = $1 AND tenant_id = $3 AND client_id = $4 RETURNING *",
      [input.taskId, input.dueAt, scopeTenantId, input.expectedClientId]
    );
    if (!updatedRes.rows[0]) return null;

    if (task.clientId) {
      await client.query(
        `INSERT INTO follow_ups (
          id, tenant_id, client_id, type, content, next_action, next_follow_up_at, created_by_id
        ) VALUES ($1,$2,$3,'note',$4,$5,$6,$7)`,
        [
          genId("followup"),
          scopeTenantId,
          task.clientId,
          `タスク期限を変更: ${task.title}`,
          `新しい期限は ${input.dueAt.toLocaleDateString("ja-JP")}`,
          input.dueAt,
          input.updatedById,
        ]
      );
    }
    await client.query(
      `INSERT INTO audit_logs (
        id, tenant_id, user_id, actor_id, action, target_type, target_id, message, context_json
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
      [
        genId("audit"),
        scopeTenantId,
        input.updatedById,
        input.updatedById,
        "task_rescheduled",
        "task",
        input.taskId,
        `${task.title} の期限を ${input.dueAt.toLocaleDateString("ja-JP")} に変更しました。`,
        JSON.stringify({ dueAt: input.dueAt.toISOString() }),
      ]
    );

    return mapTask(updatedRes.rows[0]);
  });
}

export async function setClientStage(clientId: string, stage: ClientStage, tenantId?: string) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const db = getPool();
  const beforeRes = await db.query("SELECT * FROM clients WHERE id = $1 AND tenant_id = $2 LIMIT 1", [
    clientId,
    scopeTenantId,
  ]);
  if (!beforeRes.rows[0]) return null;
  const before = mapClient(beforeRes.rows[0]);
  const [quoteCountRes, followCountRes, viewingCountRes] = await Promise.all([
    db.query("SELECT COUNT(*)::int AS count FROM quotations WHERE client_id = $1 AND tenant_id = $2", [
      clientId,
      scopeTenantId,
    ]),
    db.query("SELECT COUNT(*)::int AS count FROM follow_ups WHERE client_id = $1 AND tenant_id = $2", [
      clientId,
      scopeTenantId,
    ]),
    db.query("SELECT COUNT(*)::int AS count FROM follow_ups WHERE client_id = $1 AND tenant_id = $2 AND type = 'viewing'", [
      clientId,
      scopeTenantId,
    ]),
  ]);
  const blockers = validateStageTransition({
    from: before.stage,
    to: stage,
    quotationCount: Number(quoteCountRes.rows[0]?.count ?? 0),
    followUpCount: Number(followCountRes.rows[0]?.count ?? 0),
    hasViewingFollowUp: Number(viewingCountRes.rows[0]?.count ?? 0) > 0,
    importantMattersExplainedAt: before.importantMattersExplainedAt,
    personalInfoConsentAt: before.personalInfoConsentAt,
    amlCheckStatus: before.amlCheckStatus,
  });
  if (blockers.length > 0) {
    throw new StageTransitionBlockedError(blockers);
  }

  const result = await db.query("UPDATE clients SET stage = $2, updated_at = NOW() WHERE id = $1 AND tenant_id = $3 RETURNING *", [
    clientId,
    stage,
    scopeTenantId,
  ]);
  return result.rows[0] ? mapClient(result.rows[0]) : null;
}

export async function setClientStageWithLog(input: {
  tenantId?: string;
  clientId: string;
  stage: ClientStage;
  createdById?: string;
  reason?: string;
  locale?: Locale;
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const locale = input.locale ?? "ja";
  const stageLabel = getStageLabel(locale);

  return withTransaction(async (client) => {
    const beforeRes = await client.query("SELECT * FROM clients WHERE id = $1 AND tenant_id = $2 LIMIT 1 FOR UPDATE", [
      input.clientId,
      scopeTenantId,
    ]);
    if (!beforeRes.rows[0]) return null;

    const before = mapClient(beforeRes.rows[0]);
    const [quoteCountRes, followCountRes, viewingCountRes] = await Promise.all([
      client.query("SELECT COUNT(*)::int AS count FROM quotations WHERE client_id = $1 AND tenant_id = $2", [
        input.clientId,
        scopeTenantId,
      ]),
      client.query("SELECT COUNT(*)::int AS count FROM follow_ups WHERE client_id = $1 AND tenant_id = $2", [
        input.clientId,
        scopeTenantId,
      ]),
      client.query("SELECT COUNT(*)::int AS count FROM follow_ups WHERE client_id = $1 AND tenant_id = $2 AND type = 'viewing'", [
        input.clientId,
        scopeTenantId,
      ]),
    ]);
    const blockers = validateStageTransition({
      from: before.stage,
      to: input.stage,
      quotationCount: Number(quoteCountRes.rows[0]?.count ?? 0),
      followUpCount: Number(followCountRes.rows[0]?.count ?? 0),
      hasViewingFollowUp: Number(viewingCountRes.rows[0]?.count ?? 0) > 0,
      importantMattersExplainedAt: before.importantMattersExplainedAt,
      personalInfoConsentAt: before.personalInfoConsentAt,
      amlCheckStatus: before.amlCheckStatus,
      locale,
    });
    if (blockers.length > 0) {
      throw new StageTransitionBlockedError(blockers);
    }

    const updateRes = await client.query(
      "UPDATE clients SET stage = $2, updated_at = NOW() WHERE id = $1 AND tenant_id = $3 RETURNING *",
      [input.clientId, input.stage, scopeTenantId]
    );
    const updated = mapClient(updateRes.rows[0]);

    if (before.stage !== updated.stage) {
      await client.query(
        `INSERT INTO follow_ups (
          id, tenant_id, client_id, type, content, next_action, created_by_id
        ) VALUES ($1,$2,$3,'note',$4,$5,$6)`,
        [
          genId("followup"),
          scopeTenantId,
          input.clientId,
          locale === "zh"
            ? `阶段更新: ${stageLabel[before.stage]} -> ${stageLabel[updated.stage]}`
            : locale === "ko"
              ? `단계 업데이트: ${stageLabel[before.stage]} -> ${stageLabel[updated.stage]}`
              : `ステージ更新: ${stageLabel[before.stage]} -> ${stageLabel[updated.stage]}`,
          input.reason ??
            (locale === "zh"
              ? "进入下一阶段"
              : locale === "ko"
                ? "다음 단계로 진행"
                : "次のステージへ進める"),
          input.createdById ?? updated.ownerUserId,
        ]
      );
    }

    return updated;
  });
}

export async function addQuotation(input: {
  tenantId?: string;
  clientId: string;
  propertyId?: string;
  quoteTitle: string;
  listingPrice: number;
  brokerageFee: number;
  taxFee: number;
  managementFee: number;
  repairFee: number;
  otherFee: number;
  downPayment: number;
  interestRate: number;
  loanYears: number;
  summaryText: string;
}) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  const computed = computeQuote(input);

  return withTransaction(async (client) => {
    const ownerRes = await client.query(
      "SELECT owner_user_id, stage, next_follow_up_at FROM clients WHERE id = $1 AND tenant_id = $2 LIMIT 1 FOR UPDATE",
      [input.clientId, scopeTenantId],
    );
    if (!ownerRes.rows[0]) {
      throw new Error("顧客が見つかりません。");
    }
    const ownerUserId = String(ownerRes.rows[0].owner_user_id);
    const beforeStage = String(ownerRes.rows[0].stage) as ClientStage;
    const nextFollowUpAt = ownerRes.rows[0].next_follow_up_at ?? null;

    const quoteId = genId("quote");
    const quoteRes = await client.query(
      `INSERT INTO quotations (
        id, tenant_id, client_id, property_id, quote_title,
        listing_price, brokerage_fee, tax_fee, management_fee,
        repair_fee, other_fee, down_payment, loan_amount,
        interest_rate, loan_years, monthly_payment_estimate,
        total_initial_cost, monthly_total_cost, summary_text, status
      ) VALUES (
        $1,$2,$3,$4,$5,
        $6,$7,$8,$9,
        $10,$11,$12,$13,
        $14,$15,$16,
        $17,$18,$19,'draft'
      ) RETURNING *`,
      [
        quoteId,
        scopeTenantId,
        input.clientId,
        input.propertyId ?? null,
        input.quoteTitle,
        input.listingPrice,
        input.brokerageFee,
        input.taxFee,
        input.managementFee,
        input.repairFee,
        input.otherFee,
        input.downPayment,
        computed.loanAmount,
        input.interestRate,
        input.loanYears,
        computed.monthlyPaymentEstimate,
        computed.totalInitialCost,
        computed.monthlyTotalCost,
        input.summaryText,
      ]
    );

    await client.query(
      "UPDATE clients SET stage = 'quoted', last_contacted_at = NOW(), updated_at = NOW() WHERE id = $1 AND tenant_id = $2",
      [input.clientId, scopeTenantId]
    );

    await client.query(
      `INSERT INTO follow_ups (
        id, tenant_id, client_id, type, content, next_action, next_follow_up_at, created_by_id
      ) VALUES ($1,$2,$3,'note',$4,$5,$6,$7)`,
      [
        genId("followup"),
        scopeTenantId,
        input.clientId,
        `見積を作成: ${input.quoteTitle}（月々返済 ${computed.monthlyPaymentEstimate.toLocaleString("ja-JP")} 円）`,
        "見積を送付し、顧客フィードバックを回収",
        nextFollowUpAt,
        ownerUserId,
      ]
    );

    if (beforeStage !== "quoted") {
      await client.query(
        `INSERT INTO follow_ups (
          id, tenant_id, client_id, type, content, next_action, next_follow_up_at, created_by_id
        ) VALUES ($1,$2,$3,'note',$4,$5,$6,$7)`,
        [
          genId("followup"),
          scopeTenantId,
          input.clientId,
          `ステージ提案: 「${STAGE_JA_LABEL.quoted}」へ自動反映しました。`,
          "頭金と月次支出の受容度を確認",
          nextFollowUpAt,
          ownerUserId,
        ]
      );
    }

    return mapQuotation(quoteRes.rows[0]);
  });
}

export async function duplicateQuotation(quoteId: string, tenantId?: string) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);

  const sourceRes = await getPool().query("SELECT * FROM quotations WHERE id = $1 AND tenant_id = $2 LIMIT 1", [
    quoteId,
    scopeTenantId,
  ]);
  if (!sourceRes.rows[0]) return null;
  const source = mapQuotation(sourceRes.rows[0]);

  const normalized = source.quoteTitle.replace(/\s+v\d+$/i, "").trim();
  const titleRes = await getPool().query("SELECT quote_title FROM quotations WHERE tenant_id = $1 AND quote_title ILIKE $2", [
    scopeTenantId,
    `${normalized}%`,
  ]);

  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const versionRegex = new RegExp(`^${escaped}\\s+v(\\d+)$`, "i");

  const maxVersion = titleRes.rows.reduce((max, row) => {
    const title = String(row.quote_title ?? "");
    const match = title.match(versionRegex);
    if (!match) return max;
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) ? Math.max(max, parsed) : max;
  }, 1);

  const nextVersion = maxVersion + 1;
  const newTitle = `${normalized} v${nextVersion}`;

  const result = await getPool().query(
    `INSERT INTO quotations (
      id, tenant_id, client_id, property_id, quote_title,
      listing_price, brokerage_fee, tax_fee, management_fee,
      repair_fee, other_fee, down_payment, loan_amount,
      interest_rate, loan_years, monthly_payment_estimate,
      total_initial_cost, monthly_total_cost, summary_text, status
    ) VALUES (
      $1,$2,$3,$4,$5,
      $6,$7,$8,$9,
      $10,$11,$12,$13,
      $14,$15,$16,
      $17,$18,$19,'draft'
    ) RETURNING *`,
    [
      genId("quote"),
      scopeTenantId,
      source.clientId,
      source.propertyId ?? null,
      newTitle,
      source.listingPrice,
      source.brokerageFee,
      source.taxFee,
      source.managementFee,
      source.repairFee,
      source.otherFee,
      source.downPayment,
      source.loanAmount,
      source.interestRate,
      source.loanYears,
      source.monthlyPaymentEstimate,
      source.totalInitialCost,
      source.monthlyTotalCost,
      source.summaryText,
    ]
  );

  const duplicated = mapQuotation(result.rows[0]);
  const clientRes = await getPool().query(
    "SELECT owner_user_id, next_follow_up_at FROM clients WHERE id = $1 AND tenant_id = $2 LIMIT 1",
    [duplicated.clientId, scopeTenantId]
  );
  if (clientRes.rows[0]) {
    await getPool().query(
      `INSERT INTO follow_ups (
        id, tenant_id, client_id, type, content, next_action, next_follow_up_at, created_by_id
      ) VALUES ($1,$2,$3,'note',$4,$5,$6,$7)`,
      [
        genId("followup"),
        scopeTenantId,
        duplicated.clientId,
        `見積改訂: 新バージョン ${duplicated.quoteTitle} を作成。`,
        "差分確認後に顧客へ送付",
        clientRes.rows[0].next_follow_up_at ?? null,
        String(clientRes.rows[0].owner_user_id),
      ]
    );
  }

  return duplicated;
}

export async function updateQuotationStatus(quoteId: string, status: QuoteStatus, tenantId?: string) {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(tenantId);
  const result = await getPool().query(
    "UPDATE quotations SET status = $2, updated_at = NOW() WHERE id = $1 AND tenant_id = $3 RETURNING *",
    [quoteId, status, scopeTenantId]
  );
  return result.rows[0] ? mapQuotation(result.rows[0]) : null;
}

async function getHealthBindingDiagnostics(): Promise<HealthBindingDetail | undefined> {
  const target = parseHealthBindingTarget(process.env.DATABASE_URL ?? "");
  if (!target) return undefined;

  try {
    const result = await getRawPool().query(
      "SELECT current_database() AS database_name, current_user AS role_name",
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (typeof row?.database_name !== "string" || typeof row.role_name !== "string") return undefined;

    return buildHealthBindingDetail({
      target,
      databaseName: row.database_name,
      roleName: row.role_name,
    });
  } catch {
    // Binding diagnostics are evidence-only. A failed optional probe must not
    // turn a healthy liveness check into a new failure surface.
    return undefined;
  }
}

export async function healthCheckPostgres(includeBindingDiagnostics = false) {
  await ensureSchema();
  // Health probes have no Clerk request scope by design. The readiness work
  // above still checks migrations and the restricted runtime role; this final
  // liveness query must not be routed through the business-query scope proxy.
  await getRawPool().query("SELECT 1");
  const binding = includeBindingDiagnostics ? await getHealthBindingDiagnostics() : undefined;
  return { ok: true, ...(binding ? { binding } : {}) };
}

async function resolvePostgresVisibilityForContext<T extends VisibilityRecord>(input: {
  context: RequestContext;
  sql: string;
  values: unknown[];
  map: (row: Record<string, unknown>) => T;
}): Promise<VisibilityRecordResult<T>> {
  return withPostgresAuthContext(input.context.externalAuthSubject, async () => {
    await ensureSchema();
    return withTransaction(async (client) => {
      const result = await client.query(input.sql, input.values);
      const row = result.rows[0] as Record<string, unknown> | undefined;
      // Existing mappers intentionally provide legacy compatibility defaults
      // for older page paths. The resolver cannot inherit those defaults:
      // unknown scope/owner status must remain unknown and fail closed.
      const record = row
        ? {
            ...input.map(row),
            tenantId: row.tenant_id == null ? null : String(row.tenant_id),
            currentOwnerUserId: row.current_owner_user_id == null ? null : String(row.current_owner_user_id),
            visibilityScope: row.visibility_scope,
            ownerResolutionStatus: row.owner_resolution_status,
          } as T
        : null;
      const resolution = resolveRecordVisibility(input.context, record);
      return { resolution, record: resolution.canRead ? record : null };
    });
  });
}

/**
 * Resolve visibility without opening a nested transaction. The caller must
 * pass the client held by the outer transaction; the trusted context remains
 * explicit in both the request object and the tenant predicate.
 */
async function resolvePostgresVisibilityForContextWithClient<T extends VisibilityRecord>(input: {
  client: PoolClient;
  context: RequestContext;
  sql: string;
  values: unknown[];
  map: (row: Record<string, unknown>) => T;
}): Promise<VisibilityRecordResult<T>> {
  if (!isRequestContext(input.context)) throw new ProductionReadinessError("production_tenant_scope_required");
  const result = await input.client.query(input.sql, input.values);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  const record = row
    ? {
        ...input.map(row),
        tenantId: row.tenant_id == null ? null : String(row.tenant_id),
        currentOwnerUserId: row.current_owner_user_id == null ? null : String(row.current_owner_user_id),
        visibilityScope: row.visibility_scope,
        ownerResolutionStatus: row.owner_resolution_status,
      } as T
    : null;
  const resolution = resolveRecordVisibility(input.context, record);
  return { resolution, record: resolution.canRead ? record : null };
}

/** Foundation-only probes; no page, list, search, export, attachment or PDF path uses these yet. */
export async function resolveClientVisibilityForContext(input: {
  context: RequestContext;
  clientId: string;
}): Promise<VisibilityRecordResult<Client>> {
  const found = await resolvePostgresVisibilityForContext({
    context: input.context,
    sql: "SELECT * FROM clients WHERE id = $1 AND tenant_id = $2 LIMIT 1",
    values: [input.clientId, input.context.tenantId],
    map: mapClient,
  });
  return found.record && !found.resolution.canWrite ? { ...found, record: clientSummary(found.record) } : found;
}

export async function resolveClientVisibilityForContextWithClient(input: {
  client: PoolClient;
  context: RequestContext;
  clientId: string;
}): Promise<VisibilityRecordResult<Client>> {
  const found = await resolvePostgresVisibilityForContextWithClient({
    client: input.client,
    context: input.context,
    sql: "SELECT * FROM clients WHERE id = $1 AND tenant_id = $2 LIMIT 1",
    values: [input.clientId, input.context.tenantId],
    map: mapClient,
  });
  return found.record && !found.resolution.canWrite ? { ...found, record: clientSummary(found.record) } : found;
}

export async function resolvePropertyVisibilityForContext(input: {
  context: RequestContext;
  propertyId: string;
}): Promise<VisibilityRecordResult<Property>> {
  return resolvePostgresVisibilityForContext({
    context: input.context,
    sql: "SELECT * FROM properties WHERE id = $1 AND tenant_id = $2 LIMIT 1",
    values: [input.propertyId, input.context.tenantId],
    map: mapProperty,
  });
}

export async function resolvePropertyVisibilityForContextWithClient(input: {
  client: PoolClient;
  context: RequestContext;
  propertyId: string;
}): Promise<VisibilityRecordResult<Property>> {
  return resolvePostgresVisibilityForContextWithClient({
    client: input.client,
    context: input.context,
    sql: "SELECT * FROM properties WHERE id = $1 AND tenant_id = $2 LIMIT 1",
    values: [input.propertyId, input.context.tenantId],
    map: mapProperty,
  });
}

export async function resolveCaseVisibilityForContext(input: {
  context: RequestContext;
  caseId: string;
}): Promise<VisibilityRecordResult<BrokerageCase>> {
  return resolvePostgresVisibilityForContext({
    context: input.context,
    sql: "SELECT * FROM brokerage_cases WHERE id = $1 AND tenant_id = $2 LIMIT 1",
    values: [input.caseId, input.context.tenantId],
    map: mapBrokerageCase,
  });
}

export async function resolveCaseVisibilityForContextWithClient(input: {
  client: PoolClient;
  context: RequestContext;
  caseId: string;
}): Promise<VisibilityRecordResult<BrokerageCase>> {
  return resolvePostgresVisibilityForContextWithClient({
    client: input.client,
    context: input.context,
    sql: "SELECT * FROM brokerage_cases WHERE id = $1 AND tenant_id = $2 LIMIT 1",
    values: [input.caseId, input.context.tenantId],
    map: mapBrokerageCase,
  });
}

export type {
  Attachment,
  AttachmentTargetType,
  GeneratedOutput,
  ClientListFilter,
  ClientListSort,
  Client,
  Property,
  Quotation,
  FollowUp,
  ImportJob,
  ImportJobStatus,
  ImportSourceType,
  ImportTargetEntity,
  BrokerageCase,
  BrokerageCaseStatus,
  BrokerageCaseType,
  ExtractionReviewItem,
  ExtractionReviewStatus,
  OutputTemplateVersion,
  Task,
  User,
  AuditLog,
  OutputTemplateSettings,
  OutputTemplateSettingsInput,
  GuaranteeBlankForm,
  GuaranteeBlankFormVersion,
  GuaranteeCompanyMask,
  GuaranteeCompanyMaskVersion,
  GuaranteeMaskMatch,
  GuaranteePreviewConfirmation,
};

export async function getObjectImportFeatureReadiness(): Promise<ObjectImportFeatureReadiness> {
  await ensureSchema();
  const db = getPool();
  const migration = await db.query(
    "SELECT 1 FROM broker_desk_schema_migrations WHERE name=$1 LIMIT 1",
    ["20260917_001_object_import_targets.sql"],
  );
  const cleanupMigration = await db.query(
    "SELECT 1 FROM broker_desk_schema_migrations WHERE name=$1 LIMIT 1",
    ["20261117_001_entry_preview_review_cleanup_guards.sql"],
  );
  const tables = await db.query(
    "SELECT to_regclass('public.object_import_targets') AS targets_table, to_regclass('public.object_import_fields') AS fields_table",
  );
  const targetsTablePresent = Boolean(tables.rows[0]?.targets_table);
  const fieldsTablePresent = Boolean(tables.rows[0]?.fields_table);
  if (!targetsTablePresent || !fieldsTablePresent) {
    return resolveObjectImportFeatureReadiness({
      migrationApplied: migration.rows.length > 0 && cleanupMigration.rows.length > 0,
      targetsTablePresent,
      fieldsTablePresent,
    });
  }
  const privileges = await db.query(`
    SELECT
      has_table_privilege(current_user, 'public.object_import_targets', 'SELECT')
        AND has_table_privilege(current_user, 'public.object_import_targets', 'INSERT')
        AND has_table_privilege(current_user, 'public.object_import_targets', 'UPDATE') AS targets_table_writable,
      has_table_privilege(current_user, 'public.object_import_fields', 'SELECT')
        AND has_table_privilege(current_user, 'public.object_import_fields', 'INSERT')
        AND has_table_privilege(current_user, 'public.object_import_fields', 'UPDATE') AS fields_table_writable,
      to_regprocedure('brokerdesk_private.lock_case_review_membership_v2(text,text,text)') AS membership_lock,
      to_regprocedure('brokerdesk_private.lock_case_review_source(text,text,text,text)') AS source_lock,
      to_regprocedure('brokerdesk_private.cleanup_entry_preview_review_target(text,text,text,text,text,text)') AS review_cleanup
  `);
  if (!privileges.rows[0]?.membership_lock || !privileges.rows[0]?.source_lock || !privileges.rows[0]?.review_cleanup) {
    return { ready: false, reason: "migration_required" };
  }
  if (!cleanupMigration.rows.length) return { ready: false, reason: "migration_required" };
  const helperPrivileges = await db.query(`SELECT
    has_function_privilege(current_user, 'brokerdesk_private.lock_case_review_membership_v2(text,text,text)', 'EXECUTE')
      AND has_function_privilege(current_user, 'brokerdesk_private.lock_case_review_source(text,text,text,text)', 'EXECUTE')
      AND has_function_privilege(current_user, 'brokerdesk_private.cleanup_entry_preview_review_target(text,text,text,text,text,text)', 'EXECUTE') AS allowed
  `);
  if (!helperPrivileges.rows[0]?.allowed) return { ready: false, reason: "permissions_incomplete" };
  return resolveObjectImportFeatureReadiness({
    migrationApplied: migration.rows.length > 0 && cleanupMigration.rows.length > 0,
    targetsTablePresent,
    fieldsTablePresent,
    targetsTableWritable: Boolean(privileges.rows[0]?.targets_table_writable),
    fieldsTableWritable: Boolean(privileges.rows[0]?.fields_table_writable),
  });
}

// Use the existing scoped query proxy; never expose the raw pool to callers.
export const getObjectImportTarget = (input: Parameters<PostgresObjectImportRepository["getTarget"]>[0]) => new PostgresObjectImportRepository(getPool()).getTarget(input);
export const getObjectImportTargetByJob = (input: Parameters<PostgresObjectImportRepository["getTargetByJob"]>[0]) => new PostgresObjectImportRepository(getPool()).getTargetByJob(input);
// Attachment authorization only needs the parent id, not the complete import target.
export async function getObjectImportCaseIdByJob(input: { tenantId: string; userId: string; importJobId: string }): Promise<string | null> {
  const result = await getPool().query<{ case_id: string }>(
    "SELECT case_id FROM object_import_targets WHERE tenant_id=$1 AND user_id=$2 AND import_job_id=$3 LIMIT 1",
    [input.tenantId, input.userId, input.importJobId],
  );
  return result.rows[0]?.case_id ?? null;
}

export const listObjectImportTargets = (input: Parameters<PostgresObjectImportRepository["listTargets"]>[0]) => new PostgresObjectImportRepository(getPool()).listTargets(input);
export const createObjectImportTarget = (input: Parameters<PostgresObjectImportRepository["createTarget"]>[0]) => new PostgresObjectImportRepository(getPool()).createTarget(input);
export const updateObjectImportTarget = (input: Parameters<PostgresObjectImportRepository["updateTarget"]>[0]) => new PostgresObjectImportRepository(getPool()).updateTarget(input);
export const upsertObjectImportCandidate = (input: Parameters<PostgresObjectImportRepository["upsertCandidate"]>[0]) => new PostgresObjectImportRepository(getPool()).upsertCandidate(input);
export const listObjectImportCandidates = (input: Parameters<PostgresObjectImportRepository["listCandidates"]>[0]) => new PostgresObjectImportRepository(getPool()).listCandidates(input);
export const listObjectImportCandidateStatuses = (input: Parameters<PostgresObjectImportRepository["listCandidateStatuses"]>[0]) => new PostgresObjectImportRepository(getPool()).listCandidateStatuses(input);

/**
 * Remove only a failed direct-entry review graph. The SQL helper re-checks the
 * authenticated tenant/user, the structured marker, source attachment, and
 * human-decision absence before deleting fields/target/job. The archived
 * party attachment is never deleted.
 */
export async function cleanupEntryPreviewReviewArtifacts(input: {
  tenantId: string;
  userId: string;
  importJobId: string;
  targetId: string;
  partyId: string;
  attachmentId: string;
}): Promise<boolean> {
  await ensureSchema();
  const result = await getPool().query(
    "SELECT brokerdesk_private.cleanup_entry_preview_review_target($1,$2,$3,$4,$5,$6) AS cleaned",
    [input.tenantId, input.userId, input.importJobId, input.targetId, input.partyId, input.attachmentId],
  );
  return result.rows[0]?.cleaned === true;
}

class ObjectImportRetryRaceError extends Error {
  readonly reason = "already_queued" as const;

  constructor() {
    super("object_import_retry_race");
    this.name = "ObjectImportRetryRaceError";
  }
}

/**
 * Atomically requeue one failed/ambiguous object source. The original job and
 * attachment remain immutable; only non-human candidate rows are reset so a
 * fresh model response cannot overwrite a human confirmation.
 */
export async function retryObjectImportTarget(input: {
  tenantId?: string;
  userId: string;
  targetId: string;
  targetVersion: string;
}): Promise<ObjectImportRetryResult> {
  await ensureSchema();
  const scopeTenantId = resolveTenantId(input.tenantId);
  try {
    return await withTransaction(async (client) => {
    const locked = await client.query(
      `SELECT t.id,t.import_job_id,t.status,t.attempt_count,t.source_attachment_id,
              t.target_type,t.case_id,
              j.status AS job_status,j.final_import_started_at,j.notes
       FROM object_import_targets t
       JOIN import_jobs j ON j.id=t.import_job_id AND j.tenant_id=t.tenant_id AND j.user_id=t.user_id
       WHERE t.id=$1 AND t.tenant_id=$2 AND t.user_id=$3
       FOR UPDATE OF t,j`,
      [input.targetId, scopeTenantId, input.userId],
    );
    const row = locked.rows[0];
    if (!row) return { ok: false, reason: "not_found" };
    const targetStatus = String(row.status);
    if (targetStatus === "queued" || targetStatus === "processing") return { ok: false, reason: "already_queued" };
    const candidateRows = await client.query(
      `SELECT model_value,final_value,final_source,status
       FROM object_import_fields
       WHERE object_import_target_id=$1 AND tenant_id=$2
       FOR UPDATE`,
      [input.targetId, scopeTenantId],
    );
    const hasHumanDecision = candidateRows.rows.some((candidate) => candidate.final_source === "human");
    const hasUsableCandidate = candidateRows.rows.some((candidate) => {
      const value = String(candidate.model_value ?? candidate.final_value ?? "").trim();
      return Boolean(value) && !["not_found", "failed", "rejected"].includes(String(candidate.status));
    });
    const emptyStandaloneCustomer = String(row.target_type) === "party"
      && row.case_id == null
      && targetStatus === "needs_review"
      && !hasHumanDecision
      && !hasUsableCandidate;
    if (!emptyStandaloneCustomer && targetStatus !== "failed" && targetStatus !== "conflict") return { ok: false, reason: "not_retryable" };
    if (Number(row.attempt_count ?? 0) >= 2) return { ok: false, reason: "retry_exhausted" };
    if (row.final_import_started_at) return { ok: false, reason: "final_import_started" };
    const jobStatus = String(row.job_status);
    if (jobStatus === "queued" || jobStatus === "processing") return { ok: false, reason: "already_queued" };
    if (jobStatus !== "mapped" && jobStatus !== "failed") return { ok: false, reason: "not_retryable" };
    const source = await client.query(
      `SELECT 1 FROM attachments
       WHERE id=$1 AND tenant_id=$2 AND user_id=$3
         AND target_type='import_job' AND target_id=$4 LIMIT 1`,
      [row.source_attachment_id, scopeTenantId, input.userId, row.import_job_id],
    );
    if (!source.rows[0]) return { ok: false, reason: "source_unavailable" };
    let parsedNotes: Record<string, unknown>;
    try {
      parsedNotes = JSON.parse(String(row.notes ?? "")) as Record<string, unknown>;
      const objectImport = parsedNotes.objectImport;
      if (!objectImport || typeof objectImport !== "object" || Array.isArray(objectImport)) return { ok: false, reason: "not_retryable" };
      parsedNotes.objectImport = { ...(objectImport as Record<string, unknown>), targetVersion: input.targetVersion };
    } catch {
      return { ok: false, reason: "not_retryable" };
    }

    await client.query(
      `UPDATE object_import_fields
       SET model_value=NULL,model_confidence=NULL,
           model_source=jsonb_build_object('retryReset',true,'sourceAttachmentId',$1::text),
           final_value=NULL,final_source=NULL,status='not_found',
           confirmed_by_user_id=NULL,confirmed_at=NULL
       WHERE object_import_target_id=$2 AND tenant_id=$3 AND final_source IS DISTINCT FROM 'human'`,
      [row.source_attachment_id, input.targetId, scopeTenantId],
    );
    const targetStatusPredicate = emptyStandaloneCustomer ? "status='needs_review'" : "status IN ('failed','conflict')";
    const target = await client.query(
      `UPDATE object_import_targets
       SET target_version=$1,status='queued',error_code=NULL,error_summary=NULL,updated_at=NOW()
       WHERE id=$2 AND tenant_id=$3 AND user_id=$4 AND ${targetStatusPredicate} AND attempt_count < 2
       RETURNING id,import_job_id`,
      [input.targetVersion, input.targetId, scopeTenantId, input.userId],
    );
    if (!target.rows[0]) throw new ObjectImportRetryRaceError();
    const job = await client.query(
      `UPDATE import_jobs
       SET status='queued',processing_started_at=NULL,completed_at=NULL,failed_at=NULL,
           notes=$4,
           error_code=NULL,error_summary=NULL,updated_at=NOW()
       WHERE id=$1 AND tenant_id=$2 AND user_id=$3
         AND status IN ('mapped','failed') AND final_import_started_at IS NULL
       RETURNING id`,
      [row.import_job_id, scopeTenantId, input.userId, JSON.stringify(parsedNotes)],
    );
    if (!job.rows[0]) throw new ObjectImportRetryRaceError();
    return { ok: true, targetId: String(target.rows[0].id), importJobId: String(target.rows[0].import_job_id) };
    });
  } catch (error) {
    if (error instanceof ObjectImportRetryRaceError) return { ok: false, reason: error.reason };
    throw error;
  }
}

async function hasObjectImportSource(client: PoolClient, target: ReturnType<typeof mapObjectImportTarget>, field: ReturnType<typeof mapObjectImportCandidate>): Promise<boolean> {
  if (!target.sourceAttachmentId || field.provenance.sourceAttachmentId !== target.sourceAttachmentId) return false;
  try {
    const source = await client.query("SELECT brokerdesk_private.lock_case_review_source($1,$2,$3,$4) AS sha256", [target.sourceAttachmentId,target.tenantId,target.userId,target.importJobId]);
    return Boolean(source.rows[0] && source.rows[0].sha256 === field.provenance.sourceFileHash);
  } catch (error) {
    // Missing helper or EXECUTE is a safe unavailable-review result while the
    // migration is pending; unrelated database failures must still surface.
    const code = (error as { code?: string })?.code;
    if (code === "42883" || code === "42501") return false;
    throw error;
  }
}

// SQL identifiers cannot be parameterized. Keep this mapping closed over the
// existing product field catalog so a model field key can never become a
// column name. Both confirmation entry points use this same mapping.
const OBJECT_IMPORT_PROPERTY_COLUMNS: Record<string, string> = {
  name: "name",
  furigana: "furigana",
  area: "area",
  address: "address",
  roomNumber: "room_number",
  postalCode: "postal_code",
  usage: "usage",
  sizeSqm: "size_sqm",
  listingPrice: "listing_price",
  listingRent: "listing_rent",
  listingCommonFee: "listing_common_fee",
  managementFee: "management_fee",
  repairFee: "repair_fee",
  notes: "notes",
};

const OBJECT_IMPORT_PARTY_COLUMNS: Record<string, string> = {
  name: "name",
  nameLatin: "name_latin",
  nameKanji: "name_kanji",
  nameKatakana: "name_katakana",
  phone: "phone",
  email: "email",
  furigana: "furigana",
  birthDate: "birth_date",
  gender: "gender",
  currentPostalCode: "current_postal_code",
  currentAddress: "current_address",
  lineId: "line_id",
};

function objectImportColumn(targetType: "party" | "property", key: string): string | undefined {
  return (targetType === "property" ? OBJECT_IMPORT_PROPERTY_COLUMNS : OBJECT_IMPORT_PARTY_COLUMNS)[key];
}

function prepareObjectImportPropertyBusinessUpdate(record: Record<string, unknown>, key: string, value: string | number) {
  const field = getObjectImportPropertyBusinessField(key);
  if (!field) return undefined;
  const nextRecord = { ...record };
  writeObjectImportPropertyBusinessField(nextRecord, field.key, value);
  return {
    legacyColumn: field.legacyKey ? objectImportColumn("property", field.legacyKey) : undefined,
    businessFields: nextRecord.businessFields,
  };
}

function objectImportTargetStatusSql(): string {
  return `CASE WHEN EXISTS (
    SELECT 1 FROM object_import_fields
    WHERE object_import_target_id=$2 AND tenant_id=$3
      AND status NOT IN ('not_found', 'confirmed', 'rejected')
  ) THEN 'needs_review' ELSE 'completed' END`;
}

function modelDestinationMatches(current: unknown, expected: string | number): boolean {
  if (current instanceof Date) return current.toISOString().slice(0, 10) === String(expected).slice(0, 10);
  return String(current ?? "") === String(expected);
}

async function lockMembershipForMutation(client: PoolClient, membershipId: string, tenantId: string, actorUserId: string): Promise<boolean> {
  try {
    const membership = await client.query("SELECT brokerdesk_private.lock_case_review_membership_v2($1,$2,$3) AS allowed", [membershipId, tenantId, actorUserId]);
    return Boolean(membership.rows[0]?.allowed);
  } catch (error) {
    // Review must fail closed until the helper migration and EXECUTE grant are
    // present; ordinary field saves do not use this path.
    const code = (error as { code?: string })?.code;
    if (code === "42883" || code === "42501") return false;
    throw error;
  }
}

async function lockCaseReviewMembership(client: PoolClient, context: RequestContext): Promise<boolean> {
  return lockMembershipForMutation(client, context.membershipId, context.tenantId, context.userId);
}

export async function reviewObjectImportCandidate(input: ObjectImportReviewInput): Promise<ObjectImportReviewResult> {
  const { context } = input;
  return withTransaction(async (client) => {
    if (!await databaseActorMatches(client, context.userId)) return { ok: false, reason: "not_writable" };
    if (!await lockCaseReviewMembership(client, context)) return { ok: false, reason: "not_writable" };
    // Property-profile intake can be case-less; party imports and existing case snapshots remain case-bound.
    const targetHint = await client.query("SELECT case_id,target_type FROM object_import_targets WHERE id=$1 AND tenant_id=$2 AND user_id=$3", [input.targetId, context.tenantId, context.userId]);
    if (!targetHint.rows[0]) return { ok: false, reason: "not_writable" };
    const hintedCaseId = targetHint.rows[0].case_id == null ? undefined : String(targetHint.rows[0].case_id);
    const caseRows = hintedCaseId
      ? await client.query("SELECT * FROM brokerage_cases WHERE id=$1 AND tenant_id=$2 FOR UPDATE", [hintedCaseId, context.tenantId])
      : { rows: [] as Record<string, unknown>[] };
    const caseItem = caseRows.rows[0] ? mapBrokerageCase(caseRows.rows[0]) : undefined;
    const targetRows = await client.query("SELECT * FROM object_import_targets WHERE id=$1 AND tenant_id=$2 AND user_id=$3 FOR UPDATE", [input.targetId, context.tenantId, context.userId]);
    if (!targetRows.rows[0]) return { ok: false, reason: "not_writable" };
    const target = mapObjectImportTarget(targetRows.rows[0]);
    if (target.caseId !== hintedCaseId) return { ok: false, reason: "not_writable" };
    if (target.targetType !== "party" && target.targetType !== "property") return { ok: false, reason: "unsupported_target" };
    if (target.caseId && !caseItem) return { ok: false, reason: "not_writable" };
    const table = target.targetType === "party" ? "clients" : "properties";
    const personRows = await client.query(`SELECT * FROM ${table} WHERE id=$1 AND tenant_id=$2 FOR UPDATE`, [target.targetId, context.tenantId]);
    const fieldRows = await client.query("SELECT * FROM object_import_fields WHERE id=$1 AND object_import_target_id=$2 AND tenant_id=$3 FOR UPDATE", [input.fieldId, target.id, context.tenantId]);
    if (!personRows.rows[0] || !fieldRows.rows[0]) return { ok: false, reason: "not_writable" };
    const person = target.targetType === "party" ? mapClient(personRows.rows[0]) : mapProperty(personRows.rows[0]);
    const field = mapObjectImportCandidate(fieldRows.rows[0]);
    const caseAuthorized = target.caseId
      ? Boolean(caseItem && caseItem.lifecycleStatus !== "archived" && resolveRecordVisibility(context, caseItem).canWrite && (target.targetType === "party"
        ? readCaseAssociationDraft(caseItem.confirmedDataJson).parties.some((item) => item.partyId === person.id)
        : readCaseAssociationDraft(caseItem.confirmedDataJson).primaryPropertyId === person.id))
      : target.targetType === "property" || target.targetType === "party";
    if (person.lifecycleStatus === "archived" || !resolveRecordVisibility(context, person).canWrite || !caseAuthorized) return { ok: false, reason: "not_writable" };
    if (!await hasObjectImportSource(client, target, field)) return { ok: false, reason: "not_writable" };
    const validated = validateObjectImportReview(input, target, field, person as unknown as Record<string, unknown>);
    if (!validated.ok) return validated;
    const mutableRecord = person as unknown as Record<string, unknown>;
    const before = target.targetType === "property"
      ? getObjectImportPropertyRecordValue(mutableRecord, validated.key)
      : mutableRecord[validated.key];
    if (input.decision === "confirm") {
      // Table and column names come only from the fixed allowlist, never form input.
      const businessUpdate = target.targetType === "property"
        ? prepareObjectImportPropertyBusinessUpdate(mutableRecord, validated.key, validated.recordValue)
        : undefined;
      const column = objectImportColumn(target.targetType, validated.key);
      if (!businessUpdate && !column) return { ok: false, reason: "invalid_value" };
      const updatedPerson = businessUpdate
        ? businessUpdate.legacyColumn
          ? await client.query(
            `UPDATE ${table} SET ${businessUpdate.legacyColumn}=$1,business_fields=$2::jsonb WHERE id=$3 AND tenant_id=$4 RETURNING *`,
            [validated.recordValue, JSON.stringify(businessUpdate.businessFields), person.id, context.tenantId],
          )
          : await client.query(
            `UPDATE ${table} SET business_fields=$1::jsonb WHERE id=$2 AND tenant_id=$3 RETURNING *`,
            [JSON.stringify(businessUpdate.businessFields), person.id, context.tenantId],
          )
        : await client.query(`UPDATE ${table} SET ${column}${target.targetType === "party" ? "=$1,updated_at=NOW()" : "=$1"} WHERE id=$2 AND tenant_id=$3 RETURNING *`, [validated.recordValue, person.id, context.tenantId]);
      if (!updatedPerson.rows[0]) throw new Error("object_import_record_not_updated");
      // Re-map the actual RETURNING row before calculating targetVersion so a
      // calendar date cannot drift across the SQL driver/timezone boundary.
      Object.assign(mutableRecord, target.targetType === "party" ? mapClient(updatedPerson.rows[0]) : mapProperty(updatedPerson.rows[0]));
    }
    await client.query("UPDATE object_import_fields SET final_value=$1,final_source='human',status=$2,confirmed_by_user_id=$3,confirmed_at=NOW() WHERE id=$4 AND tenant_id=$5", [input.decision === "confirm" ? validated.value : null, input.decision === "confirm" ? "confirmed" : "rejected", context.userId, field.id, context.tenantId]);
    const targetVersion = buildObjectVersionFingerprint(person as unknown as Record<string, unknown>);
    await client.query(`UPDATE object_import_targets SET target_version=$1,status=${objectImportTargetStatusSql()},updated_at=NOW() WHERE id=$2 AND tenant_id=$3`, [targetVersion, target.id, context.tenantId]);
    await client.query("INSERT INTO audit_logs (id,tenant_id,user_id,actor_id,action,target_type,target_id,message,context_json,created_at) VALUES ($1,$2,$3,$3,$4,$8,$5,$6,$7::jsonb,NOW())", [genId("audit"),context.tenantId,context.userId,`object_import_${input.decision}`,person.id,"Object import field reviewed",JSON.stringify({ importTargetId: target.id, fieldKey: validated.key, before: before ?? null, after: input.decision === "confirm" ? validated.recordValue : before ?? null, manualAttestation: input.manualAttestation === true }),target.targetType === "party" ? "client" : "property"]);
    return { ok: true, ...(target.caseId ? { caseId: target.caseId } : {}), targetId: target.targetId, targetVersion };
  });
}

/** The worker saves clear values to empty fields in one transaction. */
export async function autoSaveObjectImportCandidates(input: { tenantId: string; userId: string; targetId: string }): Promise<number> {
  return withTransaction(async (client) => {
    if (!await databaseActorMatches(client, input.userId)) return 0;
    const targetRows = await client.query("SELECT * FROM object_import_targets WHERE id=$1 AND tenant_id=$2 AND user_id=$3 FOR UPDATE", [input.targetId, input.tenantId, input.userId]);
    if (!targetRows.rows[0]) return 0;
    const target = mapObjectImportTarget(targetRows.rows[0]);
    if (target.status !== "needs_review") return 0;
    const previousErrorCode = target.errorCode;
    const previousErrorSummary = target.errorSummary;
    // The runtime role may SELECT membership metadata but cannot acquire a
    // row lock directly. Read the candidate membership id, then let the
    // narrowly scoped SECURITY DEFINER helper re-check and lock it in this
    // transaction before any formal field write.
    const membershipHint = await client.query("SELECT id FROM tenant_memberships WHERE tenant_id=$1 AND user_id=$2 AND status='active' LIMIT 1", [input.tenantId, input.userId]);
    const membershipId = membershipHint.rows[0]?.id ? String(membershipHint.rows[0].id) : "";
    const membershipLocked = membershipId
      ? await lockMembershipForMutation(client, membershipId, input.tenantId, input.userId)
      : false;
    // Re-read permission metadata only after the helper has locked and
    // revalidated the membership row. Never authorize from the pre-lock hint.
    const membership = membershipLocked
      ? await client.query("SELECT capability,role FROM tenant_memberships WHERE id=$1 AND tenant_id=$2 AND user_id=$3 AND status='active'", [membershipId, input.tenantId, input.userId])
      : { rows: [] as Record<string, unknown>[] };
    const membershipRow = membership.rows[0];
    const capability = membershipRow?.capability ?? "ordinary_member";
    const rawMembershipRole = membershipRow?.role;
    const membershipRole: TenantRole | undefined = typeof rawMembershipRole === "string" && isTenantRole(rawMembershipRole) ? rawMembershipRole : undefined;
    if (!membershipRow
      || !membershipLocked
      || !capabilityHasTenantPermission(capability, "record.update")
      || !capabilityHasTenantPermission(capability, "source.upload")
      || !membershipRole
      || !roleHasTenantPermission(membershipRole, "record.update")
      || !roleHasTenantPermission(membershipRole, "source.upload")) {
      await client.query("UPDATE object_import_targets SET error_code=$1,error_summary=$2,updated_at=NOW() WHERE id=$3 AND tenant_id=$4 AND user_id=$5 AND status='needs_review'", ["object_import_permission_denied", "Record or source permission expired before save; an authorized user must process this import.", input.targetId, input.tenantId, input.userId]);
      return 0;
    }
    const table = target.targetType === "party" ? "clients" : "properties";
    const recordRows = await client.query(`SELECT * FROM ${table} WHERE id=$1 AND tenant_id=$2 FOR UPDATE`, [target.targetId, input.tenantId]);
    if (!recordRows.rows[0]) return 0;
    const record = target.targetType === "party" ? mapClient(recordRows.rows[0]) : mapProperty(recordRows.rows[0]);
    if (record.lifecycleStatus === "archived" || record.currentOwnerUserId !== input.userId || record.ownerResolutionStatus !== "resolved") return 0;
    let brokerageCase: BrokerageCase | undefined;
    if (target.caseId) {
      const caseRows = await client.query("SELECT * FROM brokerage_cases WHERE id=$1 AND tenant_id=$2 FOR UPDATE", [target.caseId, input.tenantId]);
      if (!caseRows.rows[0]) return 0;
      brokerageCase = mapBrokerageCase(caseRows.rows[0]);
      if (brokerageCase.lifecycleStatus === "archived" || brokerageCase.currentOwnerUserId !== input.userId || !(target.targetType === "party"
        ? readCaseAssociationDraft(brokerageCase.confirmedDataJson).parties.some((item) => item.partyId === record.id)
        : readCaseAssociationDraft(brokerageCase.confirmedDataJson).primaryPropertyId === record.id)) return 0;
    }
    const mutable = record as unknown as Record<string, unknown>;
    if (buildObjectVersionFingerprint(mutable) !== target.targetVersion) return 0;
    const fieldRows = await client.query("SELECT * FROM object_import_fields WHERE object_import_target_id=$1 AND tenant_id=$2 ORDER BY id FOR UPDATE", [target.id, input.tenantId]);
    let saved = 0;
    let reconciled = 0;
    for (const row of fieldRows.rows) {
      const field = mapObjectImportCandidate(row);
      if (!isSafeModelAutoSave(field) || !await hasObjectImportSource(client, target, field)) continue;
      const validated = validateObjectImportReview({ targetId: target.id, fieldId: field.id, expectedVersion: target.targetVersion, expectedCandidateValue: field.candidateValue ?? "", decision: "confirm", ...(field.fieldKey.startsWith("lease.") ? { caseFieldKey: field.fieldKey } : {}) }, target, field, mutable);
      if (!validated.ok) continue;
      const savedAt = new Date().toISOString();
      if (validated.scope === "case") {
        if (isObjectImportCaseFieldManuallyCleared(brokerageCase?.confirmedDataJson ?? {}, validated.key)) continue;
        if (!brokerageCase) continue;
        if (!isEmptyModelDestination(validated.key, brokerageCase.confirmedDataJson[validated.key])) {
          if (field.finalSource === "model_draft" && modelDestinationMatches(brokerageCase.confirmedDataJson[validated.key], validated.recordValue)) reconciled += 1;
          continue;
        }
        brokerageCase.confirmedDataJson = { ...brokerageCase.confirmedDataJson, [validated.key]: validated.recordValue };
        const updatedCase = await client.query(
          `UPDATE brokerage_cases SET confirmed_data_json=$3,updated_at=NOW()
           WHERE id=$1 AND tenant_id=$2 AND current_owner_user_id=$4 AND owner_resolution_status='resolved'
           RETURNING *`,
          [brokerageCase.id, input.tenantId, JSON.stringify(brokerageCase.confirmedDataJson), input.userId],
        );
        if (!updatedCase.rows[0]) throw new Error("object_import_auto_save_case_missing");
        brokerageCase = mapBrokerageCase(updatedCase.rows[0]);
      } else {
        const currentValue = validated.key.startsWith("c3_") ? getObjectImportPropertyRecordValue(mutable, validated.key) : mutable[validated.key];
        if (!isEmptyModelDestination(validated.key, currentValue)) {
          if (field.finalSource === "model_draft" && modelDestinationMatches(currentValue, validated.recordValue)) reconciled += 1;
          continue;
        }
        const businessUpdate = target.targetType === "property"
          ? prepareObjectImportPropertyBusinessUpdate(mutable, validated.key, validated.recordValue)
          : undefined;
        const column = objectImportColumn(target.targetType, validated.key);
        if (!businessUpdate && !column) continue;
        const updated = businessUpdate
          ? businessUpdate.legacyColumn
            ? await client.query(
              `UPDATE ${table} SET ${businessUpdate.legacyColumn}=$1,business_fields=$2::jsonb WHERE id=$3 AND tenant_id=$4 RETURNING *`,
              [validated.recordValue, JSON.stringify(businessUpdate.businessFields), record.id, input.tenantId],
            )
            : await client.query(
              `UPDATE ${table} SET business_fields=$1::jsonb WHERE id=$2 AND tenant_id=$3 RETURNING *`,
              [JSON.stringify(businessUpdate.businessFields), record.id, input.tenantId],
            )
          : await client.query(`UPDATE ${table} SET ${column}=$1${target.targetType === "party" ? ",updated_at=NOW()" : ""} WHERE id=$2 AND tenant_id=$3 RETURNING *`, [validated.recordValue, record.id, input.tenantId]);
        if (!updated.rows[0]) throw new Error("object_import_auto_save_record_missing");
        Object.assign(mutable, target.targetType === "party" ? mapClient(updated.rows[0]) : mapProperty(updated.rows[0]));
        target.targetVersion = buildObjectVersionFingerprint(mutable);
      }
      await client.query("UPDATE object_import_fields SET final_value=$1,final_source='model_draft',model_source=$2::jsonb WHERE id=$3 AND tenant_id=$4", [validated.value, JSON.stringify({ ...field.provenance, autoSavedAt: savedAt }), field.id, input.tenantId]);
      await client.query("UPDATE object_import_targets SET target_version=$1,updated_at=NOW() WHERE id=$2 AND tenant_id=$3", [target.targetVersion, target.id, input.tenantId]);
      await client.query("INSERT INTO audit_logs (id,tenant_id,user_id,actor_id,action,target_type,target_id,message,context_json,created_at) VALUES ($1,$2,$3,$3,'object_import_auto_saved',$4,$5,$6,$7::jsonb,NOW())", [genId("audit"), input.tenantId, input.userId, validated.scope === "case" ? "case" : target.targetType === "party" ? "client" : "property", validated.scope === "case" ? brokerageCase!.id : record.id, "Clear model field saved pending human review", JSON.stringify({ importTargetId: target.id, fieldKey: validated.key, sourceAttachmentId: target.sourceAttachmentId })]);
      saved += 1;
    }
    const recovered = saved + reconciled;
    if (recovered > 0 && (previousErrorCode || previousErrorSummary)) {
      await client.query("UPDATE object_import_targets SET error_code=NULL,error_summary=NULL,updated_at=NOW() WHERE id=$1 AND tenant_id=$2 AND user_id=$3 AND status='needs_review'", [target.id, input.tenantId, input.userId]);
      await client.query("INSERT INTO audit_logs (id,tenant_id,user_id,actor_id,action,target_type,target_id,message,context_json,created_at) VALUES ($1,$2,$3,$3,'object_import_auto_save_recovered',$4,$5,$6,$7::jsonb,NOW())", [genId("audit"), input.tenantId, input.userId, target.caseId ? "case" : target.targetType === "party" ? "client" : "property", target.caseId ?? target.targetId, "Object import autosave recovered a prior save-status error", JSON.stringify({ importTargetId: target.id, previousErrorCode: previousErrorCode ?? null, previousErrorSummary: previousErrorSummary ?? null, savedFields: saved, reconciledFields: reconciled })]);
    }
    return saved;
  });
}

export async function listDisclosureGrants(context: RequestContext, target: DisclosureTarget): Promise<DisclosureGrant[]> {
  if (!isRequestContext(context)) return [];
  return withPostgresAuthContext(context.externalAuthSubject, async () => {
    const result = await getPool().query(
      `SELECT tenant_id AS "tenantId", owner_id AS "ownerId", membership_id AS "membershipId", kind, target_id AS id, level
         FROM disclosure_grants
        WHERE tenant_id=$1 AND kind=$2 AND target_id=$3
          AND (owner_id=$4 OR membership_id=$5)`,
      [context.tenantId, target.kind, target.id, context.userId, context.membershipId]);
    return result.rows;
  });
}

export async function changeDisclosureGrant(change: GrantChange): Promise<boolean> {
  if (!validGrantChange(change)) return false;
  const { context, kind, id, membershipId, level } = change;
  const { tenantId, userId } = context;
  if (membershipId === context.membershipId) return false;
  return withPostgresAuthContext(context.externalAuthSubject, () => withTransaction(async (client) => {
    const params = [tenantId, kind, id, membershipId, userId];
    const changed = level === "revoke"
      ? await client.query("DELETE FROM disclosure_grants WHERE tenant_id=$1 AND kind=$2 AND target_id=$3 AND membership_id=$4 AND owner_id=$5", params)
      : await client.query(
        `INSERT INTO disclosure_grants(tenant_id,kind,target_id,membership_id,owner_id,level)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (tenant_id,kind,target_id,membership_id) DO UPDATE SET level=EXCLUDED.level`, [...params,level]);
    if (!changed.rowCount) return false;
    await client.query(
      `INSERT INTO audit_logs(id,tenant_id,user_id,actor_id,action,target_type,target_id,message,context_json)
       VALUES ($1,$2,$3,$3,$4,$5,$6,'disclosure_changed',$7::jsonb)`,
      [genId("audit"),tenantId,userId,"disclosure_"+level,kind === "client" ? "client" : "source_file",id,JSON.stringify({ membershipId, level })]);
    return true;
  }));
}

export async function listDisclosureRecipients(context: RequestContext): Promise<{id:string; name:string}[]> {
  if (!isRequestContext(context)) return [];
  return withPostgresAuthContext(context.externalAuthSubject, async () => {
    const result=await getPool().query(
      `SELECT m.id, u.name FROM tenant_memberships m JOIN users u ON u.id=m.user_id
        WHERE m.tenant_id=$1 AND m.user_id<>$2 AND m.status='active'
        AND brokerdesk_private.current_user_id()=$2 ORDER BY u.name,m.id`,
      [context.tenantId,context.userId]);
    return result.rows;
  });
}
