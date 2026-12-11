import { Card } from "antd";
import type { ReactNode } from "react";

export function SectionCard({title,subtitle,children}:{title:string;subtitle?:string;children:ReactNode}) {
  return <section aria-label={title}><Card title={<h2 className="bd-card-heading">{title}</h2>}>
    {subtitle && <p className="bd-card-description">{subtitle}</p>}
    {children}
  </Card></section>;
}
