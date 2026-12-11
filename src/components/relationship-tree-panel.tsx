"use client";

import { Alert, Button, Card, Col, Empty, Flex, Listy, Row, Space, Tag, Typography } from "antd";

type RelationshipNode = {
  id: string;
  title: string;
  subtitle: string;
  href?: string;
  kind: "case" | "party" | "property";
};

type RelationshipTreePanelProps = {
  root: RelationshipNode;
  groups: Array<{ label: string; nodes: RelationshipNode[] }>;
  copy: Record<string, string>;
};

export function RelationshipTreePanel({ root, groups, copy }: RelationshipTreePanelProps) {
  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={8}>
        <Card title={copy.root} size="small">
          <Space orientation="vertical" size={4} style={{ display: "flex" }}>
            <Typography.Text strong>{root.title}</Typography.Text>
            <Typography.Text type="secondary">{root.subtitle}</Typography.Text>
            <Tag color="blue">{copy[root.kind]}</Tag>
          </Space>
        </Card>
      </Col>
      <Col xs={24} lg={16}>
        {groups.map((group) => (
          <Card key={group.label} title={group.label} extra={<Typography.Text type="secondary">{group.nodes.length}</Typography.Text>}>
            {group.nodes.length > 0 ? (
              <Listy
                items={group.nodes}
                rowKey="id"
                itemRender={(node) => (
                  <Flex align="center" justify="space-between" gap="middle" style={{ width: "100%" }}>
                    <Space orientation="vertical" size={0}>
                      <Typography.Text>{node.title}</Typography.Text>
                      <Typography.Text type="secondary">{node.subtitle}</Typography.Text>
                    </Space>
                    {node.href ? <Button type="link" href={node.href}>{copy.open}</Button> : null}
                  </Flex>
                )}
              />
            ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={copy.empty} />}
          </Card>
        ))}
      </Col>
    </Row>
  );
}

export function RelationshipTreeState({ type, message }: { type: "info" | "warning"; message: string }) {
  return <Alert type={type} showIcon title={message} />;
}
