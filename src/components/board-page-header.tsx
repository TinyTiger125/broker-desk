"use client";

import { Card, Typography } from "antd";

export function BoardPageHeader({ title, description }: { title: string; description: string }) {
  return <Card>
    <Typography.Title level={2} style={{ margin: 0 }}>{title}</Typography.Title>
    <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>{description}</Typography.Paragraph>
  </Card>;
}
