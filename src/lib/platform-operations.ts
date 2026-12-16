import type { TenantMembershipStatus, TenantInvitationStatus, TenantStatus } from "@/lib/data.memory";
import type { TenantInvitationDeliveryState } from "@/lib/invitation-delivery-state";

export const customerKinds = ["standard","trial","internal","unclassified"] as const;
export type CustomerKind = typeof customerKinds[number];
export type OperationsInput = {
  customerKind: CustomerKind;
  operationsNote: string;
  expectedUpdatedAt?: string;
};
export type DirectoryMember = {
  id: string; name: string; email: string; role: string; status: TenantMembershipStatus;
  invitationStatus: TenantInvitationStatus; invitationDeliveryState: TenantInvitationDeliveryState;
  isBoundToExternalAuth: boolean; invitationExpiresAt?: string | null; lastLoginAt?: string | null;
};
export type DirectoryRecord = {
  id: string;
  customerKind: CustomerKind;
  operationsNote: string;
  updatedAt: string;
  /** @deprecated Temporary compatibility aliases for the in-flight account page. */
  kind?: CustomerKind;
  note?: string;
  members: DirectoryMember[];
  history: Array<{at:string; action:string; status?:TenantStatus; seats?:string; end?:string}>;
};

export function validateOperationsInput(input?: OperationsInput, requireExpectedUpdatedAt = false): OperationsInput | undefined {
  if (!input) return undefined;
  const customerKind = customerKinds.find((kind) => kind === input.customerKind);
  const operationsNote = input.operationsNote.trim();
  const expectedUpdatedAt = input.expectedUpdatedAt?.trim();
  if (!customerKind
    || Array.from(operationsNote).length > 1000
    || (requireExpectedUpdatedAt && (!expectedUpdatedAt || !Number.isFinite(Date.parse(expectedUpdatedAt))))
    || (expectedUpdatedAt && !Number.isFinite(Date.parse(expectedUpdatedAt)))) {
    throw new Error("Invalid account details");
  }
  return {
    customerKind,
    operationsNote,
    ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
  };
}

export function readOperations(form: FormData, update: boolean): OperationsInput | undefined {
  const customerKindValue = form.get("customerKind");
  const noteValue = form.get("operationsNote");
  const expectedValue = form.get("expectedUpdatedAt");
  const hasOperationsFields = customerKindValue !== null || noteValue !== null || expectedValue !== null;
  // Keep the pre-TASK-053 account form callable while the new directory form
  // is introduced. Once any operations field is present, validate the whole
  // operations contract instead of silently accepting a partial payload.
  if (!hasOperationsFields) return undefined;
  return validateOperationsInput({
    customerKind: String(customerKindValue ?? "") as CustomerKind,
    operationsNote: String(noteValue ?? ""),
    ...(update ? { expectedUpdatedAt: String(expectedValue ?? "") } : {}),
  }, update);
}
