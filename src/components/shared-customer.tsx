import type { Client } from "@/lib/data.memory";
import type { Locale } from "@/lib/locale";

const labels = {
  zh:["共享摘要","只显示负责人已授权的资料。","姓名","需求区域","电话","邮箱","出生日期","住址","工作单位","年收入","工作地址","工作电话","邮编"],
  ja:["共有概要","担当者が許可した情報のみ表示します。","氏名","希望エリア","電話番号","メール","生年月日","住所","勤務先","年収","勤務先住所","勤務先電話","郵便番号"],
  ko:["공유 요약","담당자가 허용한 정보만 표시합니다.","이름","희망 지역","전화","이메일","생년월일","주소","직장","연소득","직장 주소","직장 전화","우편번호"],
};
export function SharedCustomer({locale,customer:c}:{locale:Locale; customer:Client}) {
  const t=labels[locale];
  const values=[c.name,c.preferredArea,c.phone,c.email,c.birthDate?.toISOString().slice(0,10),c.currentAddress,c.employerName,
    c.annualIncome,c.employerAddress,c.employerPhone,c.currentPostalCode,c.lineId];
  return <section data-testid="shared-customer" className="rounded-xl border border-slate-200 bg-white p-5">
    <h2 className="font-semibold">{t[0]}</h2><p className="mb-4 text-sm text-slate-500">{t[1]}</p>
    <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{values.map((value,i)=>value!==undefined && value!==null && value!=="" ?
      <div key={i}><dt className="text-xs text-slate-500">{t[i+2] ?? "LINE"}</dt><dd className="break-words">{value}</dd></div> : null)}</dl>
  </section>;
}
