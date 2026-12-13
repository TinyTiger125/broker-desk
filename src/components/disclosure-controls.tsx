import { revalidatePath } from "next/cache";
import { changeDisclosureGrant, listDisclosureGrants, listDisclosureRecipients, resolveClientVisibilityForContext, setRecordVisibilityScope } from "@/lib/data";
import { requireTenantSession } from "@/lib/tenant-session";
import { createRequestContext, type DisclosureLevel, type DisclosureTarget } from "@/lib/visibility-resolver";
import { getW93AttachmentForContext } from "@/lib/w93-access";
import type { ObjectAttachmentItem } from "@/lib/object-attachments";
import type { Locale } from "@/lib/locale";
import { auditDisclosure } from "@/lib/disclosure-audit";

async function savePermission(form: FormData) {
  "use server";
  const kind = form.get("kind");
  if (kind !== "client" && kind !== "attachment") throw Error("invalid_resource");
  const session = await requireTenantSession({ permission: kind === "client" ? "record.update" : "source.download_original" });
  const context = createRequestContext(session);
  const id = String(form.get("target") ?? "");
  const level = String(form.get("level") ?? "");
  const membershipId = String(form.get("member") ?? "");
  const allowed = kind === "client"
    ? (await resolveClientVisibilityForContext({ context, clientId: id })).resolution.canWrite
    : (await getW93AttachmentForContext(context,id))?.userId === context.userId;
  if (!allowed || form.get("tenant") !== context.tenantId) {
    await auditDisclosure(context, kind, id, "change", false);
    throw Error("access_denied");
  }
  if (kind === "client" && (level === "private" || level === "company_read")) {
    if (!await setRecordVisibilityScope({tenantId:context.tenantId,actorUserId:context.userId,objectType:"person",recordId:id,visibilityScope:level})) throw Error("access_denied");
  } else {
    const members = await listDisclosureRecipients(context);
    const recipient = members.find(m=>m.id === membershipId);
    const target = { context, kind, id, membershipId, level: level as DisclosureLevel | "revoke" } as const;
    if (!recipient || !await changeDisclosureGrant(target)) {
      await auditDisclosure(context,kind,id,"change",false);
      throw Error("access_denied");
    }
  }
  revalidatePath("/", "layout");
}

const labels = {
  zh: ["共享与授权","仅负责人","公司可见摘要","共享摘要","恢复私有并撤销客户授权","选择同事","联系方式","联系方式、住址、生日与收入","允许预览与下载","保存授权","撤销","客户资料","文件授权仅在关联记录可见时生效。客户授权不包含原件。","没有其他在职成员","只读 · 仅显示获授权的信息"],
  ja: ["共有と権限","担当者のみ","社内に概要を公開","概要を共有","非公開に戻し顧客の権限を解除","メンバーを選択","連絡先","連絡先・住所・生年月日・収入","閲覧・ダウンロードを許可","権限を保存","解除","顧客情報","原本の権限は関連情報を閲覧できる場合のみ有効です。顧客情報の共有に原本は含まれません。","有効な他のメンバーはいません","閲覧専用 · 許可された情報のみ表示"],
  ko: ["공유 및 권한","담당자 전용","사내 요약 공개","요약 공유","비공개 및 고객 권한 해제","구성원 선택","연락처","연락처 · 주소 · 생년월일 · 소득","미리보기 및 다운로드 허용","권한 저장","해제","고객 정보","원본은 관련 기록을 볼 수 있을 때만 열 수 있습니다. 고객 공유에는 원본이 포함되지 않습니다.","다른 활성 구성원이 없습니다","읽기 전용 · 허용된 정보만 표시"],
};

export async function DisclosureControls({ locale, customer, files }: {
  locale:Locale; customer?:{ id:string; shared:boolean }; files:ObjectAttachmentItem[];
}) {
  const context = createRequestContext(await requireTenantSession());
  const text = labels[locale];
  const targets: (DisclosureTarget & { title:string })[] = files.filter(f=>f.attachment.userId===context.userId)
    .map(f=>({kind:"attachment", id:f.attachment.id, title:f.attachment.fileName}));
  if (customer?.shared) targets.unshift({kind:"client",id:customer.id,title:text[11]});
  if (!customer && !targets.length) return null;
  const members = targets.length ? await listDisclosureRecipients(context) : [];
  const permissions = await Promise.all(targets.map(t=>listDisclosureGrants(context,t)));
  const hidden = (kind:string,id:string) => <>
    <input type="hidden" name="tenant" value={context.tenantId}/>
    <input type="hidden" name="kind" value={kind}/><input type="hidden" name="target" value={id}/>
  </>;
  const control="h-9 max-w-full rounded-md border border-slate-300 bg-white px-3 text-sm";
  return <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm" data-testid="sharing">
    <summary className="cursor-pointer font-semibold text-slate-800">{text[0]} {customer && <span className="ml-2 text-xs text-slate-500">{text[customer.shared?2:1]}</span>}</summary>
    <p className="my-3 text-slate-600">{text[12]}</p>
    {customer && <form action={savePermission}>{hidden("client",customer.id)}
      <button className={control} name="level" value={customer.shared?"private":"company_read"}>{text[customer.shared?4:3]}</button>
    </form>}
    {targets.map((t,i)=><div key={t.kind+t.id} className="mt-3 border-t border-slate-100 pt-3" data-resource={t.kind}>
      <strong className="break-all">{t.title}</strong>
      {permissions[i].map(g=><form key={g.membershipId} data-approved={g.level} action={savePermission} className="mt-2 flex flex-wrap items-center gap-3">
        {hidden(t.kind,t.id)}<input type="hidden" name="member" value={g.membershipId}/>
        {members.find(m=>m.id===g.membershipId)?.name} · {text[g.level==="contact"?6:g.level==="original"?8:7]}
        <button className={control} name="level" value="revoke">{text[10]}</button>
      </form>)}
      {members.length ? <form action={savePermission} className="mt-2 flex flex-wrap items-center gap-2">
        {hidden(t.kind,t.id)}
        <select name="member" required defaultValue="" aria-label={text[5]} className={control}>
          <option value="" disabled>{text[5]}</option>
          {members.map(m=><option key={m.id} value={m.id}>{m.name} · {m.id.slice(-6)}</option>)}
        </select>
        {t.kind==="client" ? <select name="level" aria-label={text[0]} className={control}><option value="contact">{text[6]}</option><option value="sensitive">{text[7]}</option></select>
          : <input name="level" type="hidden" value="original"/>}
        <button type="submit" className="h-9 rounded-md bg-blue-700 px-4 font-semibold text-white">{text[t.kind==="client"?9:8]}</button>
      </form> : <p>{text[13]}</p>}
    </div>)}
  </details>;
}
