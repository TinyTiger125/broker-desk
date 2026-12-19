import { NextResponse } from "next/server";
import { createRequestContext } from "@/lib/visibility-resolver";
import { CalendarServiceError, executeCalendarCommand, listCalendar } from "@/lib/calendar/service";
import type { CalendarCommandRequest } from "@/lib/calendar/contract";
import { TenantSessionError } from "@/lib/tenant-session";
import { requireCalendarTenantSession } from "@/lib/calendar/session";

export const dynamic = "force-dynamic";

function errorResponse(error: unknown) {
  if (error instanceof CalendarServiceError) return NextResponse.json({ ok: false, error: error.message, code: error.code, suggestions: error.suggestions }, { status: error.status });
  if (error instanceof TenantSessionError) {
    const messages: Record<TenantSessionError["code"], string> = {
      user_not_found: "需要已验证的工作区成员。", tenant_not_found: "工作区不存在。", tenant_selection_required: "请先选择工作区。",
      tenant_forbidden: "当前成员无权访问该工作区。", permission_denied: "当前成员没有日历所需权限。",
    };
    return NextResponse.json({ ok: false, error: messages[error.code], code: error.code }, { status: error.status });
  }
  return NextResponse.json({ ok: false, error: "日历服务暂时不可用。", code: "calendar_unavailable" }, { status: 503 });
}

export async function GET(request: Request) {
  try {
    const session = await requireCalendarTenantSession({ permission: "record.read" });
    return NextResponse.json(await listCalendar({ session, context: createRequestContext(session), url: new URL(request.url) }));
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const session = await requireCalendarTenantSession({ permissions: ["record.read", "record.update"] });
    let command: CalendarCommandRequest;
    try { command = await request.json() as CalendarCommandRequest; }
    catch { return NextResponse.json({ ok: false, error: "请求 JSON 无效。", code: "invalid_json" }, { status: 400 }); }
    return NextResponse.json(await executeCalendarCommand({ session, context: createRequestContext(session), command }));
  } catch (error) { return errorResponse(error); }
}
