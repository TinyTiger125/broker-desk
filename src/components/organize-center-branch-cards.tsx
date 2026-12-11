"use client";

import Link from "next/link";
import { Badge, Button, Card, Col, Flex, Row, Space, Typography } from "antd";

type Branch = { type: "case" | "party" | "property"; title: string; description: string; total: number };

export function OrganizeCenterBranchCards({ branches, copy, returnTo }: { branches: Branch[]; copy: Record<string, string>; returnTo?: string }) {
  return <Card title={copy.objectCenter} extra={returnTo ? <Button type="link" href={returnTo}>{copy.backToSelector}</Button> : null}>
    <Row gutter={[16, 16]}>
      {branches.map((branch) => {
        const href = `/organize-center?type=${branch.type}${returnTo ? `&returnTo=${encodeURIComponent(returnTo)}` : ""}`;
        return <Col key={branch.type} xs={24} sm={12} xl={8}>
          <Card hoverable>
            <Link href={href} data-testid={`organize-branch-${branch.type}`}>
              <Space orientation="vertical" size="small" style={{ display: "flex" }}>
                <Flex align="center" justify="space-between" style={{ width: "100%" }}>
                  <Typography.Title level={4} style={{ margin: 0 }}>{branch.title}</Typography.Title>
                  <Badge count={branch.total} showZero color="#1677ff" />
                </Flex>
                <Typography.Paragraph type="secondary" style={{ minHeight: 48, marginBottom: 0 }}>{branch.description}</Typography.Paragraph>
                <Typography.Text type="secondary">{copy.continueCheck} →</Typography.Text>
              </Space>
            </Link>
          </Card>
        </Col>;
      })}
    </Row>
  </Card>;
}
