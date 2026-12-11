const INTERNAL_ORIGIN = "http://broker-desk.local";

/**
 * Keep relationship return paths limited to the same list destinations that
 * already own property navigation. Relationship links are explicit links, so
 * they must not depend on the browser history or accept an external target.
 */
export function normalizeRelationshipReturnTo(value: string | null | undefined): string {
  const fallback = "/properties";
  const path = (value ?? "").trim();
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return fallback;
  let parsed: URL;
  try {
    parsed = new URL(path, INTERNAL_ORIGIN);
  } catch {
    return fallback;
  }
  if (parsed.origin !== INTERNAL_ORIGIN || parsed.hash) return fallback;
  const decodedSegments = parsed.pathname.split("/").map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return "..";
    }
  });
  if (decodedSegments.some((segment) => segment === "." || segment === ".." || segment.includes("\\"))) return fallback;
  const keys = [...new Set(parsed.searchParams.keys())];
  if (keys.some((key) => parsed.searchParams.getAll(key).length !== 1)) return fallback;
  if (parsed.pathname === "/properties") {
    if (keys.some((key) => !["q", "lifecycle", "sort", "page"].includes(key))) return fallback;
    return `${parsed.pathname}${parsed.search}`;
  }
  if (parsed.pathname === "/organize-center") {
    if (keys.some((key) => !["type", "q", "lifecycle", "page"].includes(key))) return fallback;
    if (!["", "all", "property"].includes(parsed.searchParams.get("type") ?? "")) return fallback;
    return `${parsed.pathname}${parsed.search}`;
  }
  return fallback;
}

export function buildPropertyRelationshipHref(propertyId: string, returnTo?: string | null): string {
  const params = new URLSearchParams({ type: "property", id: propertyId });
  params.set("returnTo", normalizeRelationshipReturnTo(returnTo));
  return `/relationship-tree?${params.toString()}`;
}

export function buildPropertyEditHref(propertyId: string, returnTo?: string | null): string {
  const params = new URLSearchParams({ returnTo: normalizeRelationshipReturnTo(returnTo) });
  return `/properties/${encodeURIComponent(propertyId)}/edit?${params.toString()}`;
}

export function buildCaseFromPropertyRelationshipHref(caseId: string, propertyId: string, returnTo?: string | null): string {
  const params = new URLSearchParams({
    fromPropertyId: propertyId,
    fromPropertyReturnTo: normalizeRelationshipReturnTo(returnTo),
  });
  return `/cases/${encodeURIComponent(caseId)}?${params.toString()}`;
}
