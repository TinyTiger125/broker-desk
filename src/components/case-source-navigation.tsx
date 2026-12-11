"use client";

import { Button, Space } from "antd";

export function CaseSourceNavigation({ relationshipHref, propertyHref, relationshipLabel, propertyLabel }: {
  relationshipHref: string;
  propertyHref: string;
  relationshipLabel: string;
  propertyLabel: string;
}) {
  return <Space wrap size="small">
    <Button href={relationshipHref}>{relationshipLabel}</Button>
    <Button type="primary" href={propertyHref}>{propertyLabel}</Button>
  </Space>;
}
