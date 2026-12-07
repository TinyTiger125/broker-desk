import type { ObjectReaderMode } from "@/lib/object-reader-contract";

/**
 * Server-only reader canary. The client cannot select this mode: the caller
 * must pass the authenticated session subject through this function. Both
 * gates are required so an accidentally copied subject list does not enable
 * the candidate reader by itself.
 */
export const OBJECT_READER_CANARY_ENABLED_ENV = "BROKER_DESK_OBJECT_READER_CANARY_ENABLED";
export const OBJECT_READER_CANARY_SUBJECT_ALLOWLIST_ENV = "BROKER_DESK_OBJECT_READER_CANARY_SUBJECT_ALLOWLIST";

function isExplicitlyEnabled(value: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes(value?.trim().toLowerCase() ?? "");
}

function parseSubjectAllowlist(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

export function isObjectReaderSparseCanaryEnabledForSubject(
  subject: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const normalizedSubject = subject?.trim() ?? "";
  if (!normalizedSubject || !isExplicitlyEnabled(env[OBJECT_READER_CANARY_ENABLED_ENV])) return false;
  const allowlist = parseSubjectAllowlist(env[OBJECT_READER_CANARY_SUBJECT_ALLOWLIST_ENV]);
  return allowlist.size > 0 && allowlist.has(normalizedSubject);
}

export function resolveObjectReaderModeForSubject(
  subject: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): ObjectReaderMode {
  return isObjectReaderSparseCanaryEnabledForSubject(subject, env) ? "sparse_evidence" : "legacy";
}
