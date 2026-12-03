import { Paper, Stack, Text, Title } from "@mantine/core";
import { formatDisplayDateTime } from "../app";
import type { AccessExplanationResult, Config, ExplanationStatus } from "../app";
import { describeSource } from "./access-source";

const statusLabels: Record<ExplanationStatus, string> = {
  active: "действует",
  pending: "ещё не началось",
  expired: "истекло",
  revoked: "отозвано",
};

type Props = { result: AccessExplanationResult | null; config: Config };

export const AccessExplanationPanel = ({ result, config }: Props) => (
  <Paper withBorder p="md" data-testid="access-explanation">
    <Stack gap="sm">
      <Title order={2} size="h3">
        Объяснение доступа
      </Title>
      {result === null ? (
        <Text>Укажите корректный момент расчёта</Text>
      ) : result.explanations.length === 0 ? (
        <Text>Разрешений для этой пары нет</Text>
      ) : null}
      {result?.explanations.map((item) => (
        <Stack
          gap={2}
          key={item.source.permissionId}
          data-testid={`explanation-item-${item.source.permissionId}`}
          data-status={item.status}
        >
          <Text fw={500}>
            {item.source.permissionId} · {describeSource(item.source, config)} ·{" "}
            {statusLabels[item.status]}
          </Text>
          {item.startsAt === undefined ? (
            <Text size="sm" c="dimmed">
              Бессрочно
            </Text>
          ) : (
            <>
              <Text size="sm" c="dimmed">
                Начало: {formatDisplayDateTime(new Date(item.startsAt))}
              </Text>
              <Text size="sm" c="dimmed">
                Окончание (не включено): {formatDisplayDateTime(new Date(item.expiresAt))}
              </Text>
            </>
          )}
          {item.revokedAt !== undefined && (
            <Text size="sm" c="dimmed">
              Момент отзыва: {formatDisplayDateTime(new Date(item.revokedAt))}
            </Text>
          )}
        </Stack>
      ))}
    </Stack>
  </Paper>
);
