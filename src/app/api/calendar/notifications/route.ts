import { NextResponse } from "next/server";
import { createRequestContext } from "@/lib/visibility-resolver";
import { CalendarServiceError, getCalendarNotificationSnapshot, markCalendarNotificationsRead } from "@/lib/calendar/service";
import type { CalendarNotificationReadRequest } from "@/lib/calendar/contract";
import { TenantSessionError } from "@/lib/tenant-session";
import { requireCalendarTenantSession } from "@/lib/calendar/session";

export const dynamic = "force-dynamic";

function errorResponse(error: unknown) {
  if (error instanceof CalendarServiceError) {
    return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: error.status });
  }
  if (error instanceof TenantSessionError) {
    const messages: Record<TenantSessionError["code"], string> = {
      user_not_found: "需要已验证的工作区成员。",
      tenant_not_found: "工作区不存在。",
      tenant_selection_required: "请先选择工作区。",
      tenant_forbidden: "当前成员无权访问该工作区。",
      permission_denied: "当前成员没有日历所需权限。",
    };
    return NextResponse.json({ ok: false, error: messages[error.code], code: error.code }, { status: error.status });
  }
  return NextResponse.json({ ok: false, error: "通知暂时不可用。", code: "calendar_notifications_unavailable" }, { status: 503 });
}

export async function GET() {
  try {
    const session = await requireCalendarTenantSession({ permission: "record.read" });
    return NextResponse.json(await getCalendarNotificationSnapshot({ session, context: createRequestContext(session) }), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireCalendarTenantSession({ permission: "record.read" });
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ ok: false, error: "请求 JSON 无效。", code: "invalid_json" }, { status: 400 });
    }
    const candidate = body && typeof body === "object" ? body as Record<string, unknown> : {};
    let mutation: CalendarNotificationReadRequest;
    if (candidate.action === "read_all") {
      mutation = { action: "read_all" };
    } else if (candidate.action === "read" && typeof candidate.notificationId === "string") {
      mutation = { action: "read", notificationId: candidate.notificationId };
    } else {
      return NextResponse.json({ ok: false, error: "通知已读请求无效。", code: "invalid_notification_request" }, { status: 400 });
    }
    return NextResponse.json(await markCalendarNotificationsRead({ session, context: createRequestContext(session) }, mutation), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
