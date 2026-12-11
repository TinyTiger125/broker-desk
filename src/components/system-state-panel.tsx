import type { ReactNode } from "react";
import { Card, Result } from "antd";
import type { SystemStateLocale } from "@/lib/system-state-copy";

type Props = {locale:SystemStateLocale;title:string;description:string;tone:"empty"|"error";requestIdLabel?:string;requestId?:string;actions:ReactNode};
export function SystemStatePanel({locale,title,description,tone,requestIdLabel,requestId,actions}:Props) {
  return <section lang={locale} className="bd-system-state" role={tone==="error"?"alert":"status"}>
    <Card><Result status={tone==="error"?"error":"info"} title={<h1 className="bd-state-heading">{title}</h1>}
      subTitle={<>{description}{requestId && requestIdLabel && <small className="block">{requestIdLabel}: {requestId}</small>}</>}
      extra={actions}/></Card>
  </section>;
}
