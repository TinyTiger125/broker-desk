"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Alert, Badge, Card, Col, Flex, Row, Space, Tag, Typography } from "antd";
import { formatCurrency, formatDate } from "@/lib/format";
import { type ClientStage } from "@/lib/domain";
import type { Locale } from "@/lib/locale";
import { getStageLabel, getStageOptions } from "@/lib/options";

type BoardCard = {
  id: string;
  name: string;
  preferredArea?: string;
  budgetMax?: number;
  lastContactedAt?: string;
  nextFollowUpAt?: string;
};

type BoardState = Record<ClientStage, BoardCard[]>;

type BoardKanbanProps = {
  initialBoard: BoardState;
  locale?: Locale;
};

type DragMeta = {
  id: string;
  from: ClientStage;
};

const texts = {
  ja: {
    dragHint: "顧客カードを別ステージへドラッグすると更新されます。",
    saving: "保存中...",
    updateFailed: "ステージ更新に失敗しました。",
    areaNotSet: "エリア未設定",
    budgetNotSet: "予算未設定",
    lastContact: "最終連絡",
    nextFollow: "次回フォロー",
    noClients: "顧客なし",
    boardReasonPrefix: "ボード操作",
  },
  zh: {
    dragHint: "将客户卡片拖拽到其他阶段即可更新。",
    saving: "保存中...",
    updateFailed: "阶段更新失败。",
    areaNotSet: "未设置区域",
    budgetNotSet: "未设置预算",
    lastContact: "最近联系",
    nextFollow: "下次跟进",
    noClients: "无客户",
    boardReasonPrefix: "看板操作",
  },
  ko: {
    dragHint: "고객 카드를 다른 단계로 드래그하면 상태가 업데이트됩니다.",
    saving: "저장 중...",
    updateFailed: "단계 업데이트에 실패했습니다.",
    areaNotSet: "지역 미설정",
    budgetNotSet: "예산 미설정",
    lastContact: "최근 연락",
    nextFollow: "다음 팔로업",
    noClients: "고객 없음",
    boardReasonPrefix: "보드 조작",
  },
} as const;

function parseDragData(raw: string): DragMeta | null {
  try {
    const parsed = JSON.parse(raw) as DragMeta;
    if (!parsed.id || !parsed.from) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function BoardKanban({ initialBoard, locale = "ja" }: BoardKanbanProps) {
  const [board, setBoard] = useState<BoardState>(initialBoard);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const text = texts[locale];
  const stageLabel = getStageLabel(locale);
  const stageOptions = getStageOptions(locale);

  const counts = useMemo(
    () =>
      stageOptions.reduce<Record<ClientStage, number>>(
        (acc, stage) => {
          acc[stage.value] = board[stage.value].length;
          return acc;
        },
        {
          lead: 0,
          contacted: 0,
          quoted: 0,
          viewing: 0,
          negotiating: 0,
          won: 0,
          lost: 0,
        }
      ),
    [board, stageOptions]
  );

  async function moveCard(clientId: string, from: ClientStage, to: ClientStage) {
    if (from === to) return;
    setErrorMessage(null);

    const previous = board;
    const card = previous[from].find((item) => item.id === clientId);
    if (!card) return;

    setBoard((current) => {
      const next: BoardState = {
        lead: [...current.lead],
        contacted: [...current.contacted],
        quoted: [...current.quoted],
        viewing: [...current.viewing],
        negotiating: [...current.negotiating],
        won: [...current.won],
        lost: [...current.lost],
      };

      next[from] = next[from].filter((item) => item.id !== clientId);
      next[to] = [card, ...next[to]];
      return next;
    });

    setSaving(true);
    const response = await fetch(`/api/clients/${clientId}/stage`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        stage: to,
        reason: `${text.boardReasonPrefix}: ${stageLabel[from]} -> ${stageLabel[to]}`,
      }),
    });
    setSaving(false);

    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string; blockers?: string[] };
      const reason = payload.blockers?.[0] ?? payload.error ?? text.updateFailed;
      setErrorMessage(reason);
      setBoard(previous);
      return;
    }
    setErrorMessage(null);
  }

  return (
    <Space orientation="vertical" size="middle" style={{ display: "flex" }}>
      <Flex align="center" justify="space-between" wrap="wrap" gap="small">
        <Typography.Text type="secondary">{text.dragHint}</Typography.Text>
        {saving ? <Tag color="processing">{text.saving}</Tag> : null}
      </Flex>
      {errorMessage ? <Alert type="error" showIcon title={errorMessage} /> : null}
      <Row gutter={[12, 12]} wrap>
        {stageOptions.map((column) => (
          <Col key={column.value} xs={24} sm={12} lg={6} xl={24 / 7}>
            <Card
              size="small"
              title={
                <Flex align="center" justify="space-between" gap="small">
                  <Typography.Text strong>{stageLabel[column.value]}</Typography.Text>
                  <Badge count={counts[column.value]} showZero color="#1677ff" />
                </Flex>
              }
              styles={{ body: { padding: 8, minHeight: 112 } }}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const data = parseDragData(event.dataTransfer.getData("text/plain"));
                if (!data) return;
                void moveCard(data.id, data.from, column.value);
              }}
            >
              <Space orientation="vertical" size="small" style={{ display: "flex" }}>
                {board[column.value].slice(0, 20).map((client) => (
                  <Card
                    key={client.id}
                    size="small"
                    draggable
                    onDragStart={(event) => {
                      const payload: DragMeta = { id: client.id, from: column.value };
                      event.dataTransfer.setData("text/plain", JSON.stringify(payload));
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    styles={{ body: { padding: 10 } }}
                  >
                    <Space orientation="vertical" size={2} style={{ display: "flex" }}>
                      <Link href={`/clients/${client.id}`}><Typography.Text strong>{client.name}</Typography.Text></Link>
                      <Typography.Text type="secondary">{client.preferredArea ?? text.areaNotSet}</Typography.Text>
                      <Typography.Text type="secondary">{client.budgetMax ? formatCurrency(client.budgetMax, locale) : text.budgetNotSet}</Typography.Text>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{text.lastContact} {formatDate(client.lastContactedAt, locale)}</Typography.Text>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{text.nextFollow} {formatDate(client.nextFollowUpAt, locale)}</Typography.Text>
                    </Space>
                  </Card>
                ))}
                {board[column.value].length === 0 ? <Typography.Text type="secondary">{text.noClients}</Typography.Text> : null}
              </Space>
            </Card>
          </Col>
          ))}
      </Row>
    </Space>
  );
}
