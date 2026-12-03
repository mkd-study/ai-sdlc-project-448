import { Button, Group, Paper, Stack, Text, TextInput } from "@mantine/core";
import { useState } from "react";
import { browserTimeZone, formatLocalDateTime, periodFromLocal } from "../app";
import type { Permission, PermissionPeriod, UpdateResult } from "../app";

type Props = {
  permission: Permission;
  blockedReason: string | null;
  onSave: (permissionId: string, period: PermissionPeriod) => UpdateResult;
  onClose: () => void;
};

export const PermissionPeriodEditor = ({ permission, blockedReason, onSave, onClose }: Props) => {
  const [startsAt, setStartsAt] = useState(() =>
    permission.startsAt ? formatLocalDateTime(new Date(permission.startsAt)) : "",
  );
  const [expiresAt, setExpiresAt] = useState(() =>
    permission.expiresAt ? formatLocalDateTime(new Date(permission.expiresAt)) : "",
  );
  const [error, setError] = useState("");
  const save = () => {
    const period = periodFromLocal(startsAt, expiresAt, permission);
    if (!period.ok) {
      setError(period.error);
      return;
    }
    const result = onSave(permission.id, period.period);
    if (result.status === "invalid") {
      setError(result.error);
      return;
    }
    if (result.status === "exists") {
      setError("Это разрешение уже выдано");
      return;
    }
    if (result.status === "missing") {
      setError("Разрешение больше не существует");
      return;
    }
    onClose();
  };
  return (
    <Paper withBorder p="sm" data-testid="permission-editor">
      <Stack gap="sm">
        <Text size="sm">
          Изменение срока.{" "}
          {permission.revokedAt === undefined
            ? "Оба поля пусты — бессрочно."
            : "Момент отзыва сохраняется; обе границы обязательны."}{" "}
          Часовой пояс: {browserTimeZone()}
        </Text>
        <Group grow align="flex-start">
          <TextInput
            type="datetime-local"
            label="Новое начало действия"
            data-testid="permission-edit-starts-at"
            value={startsAt}
            onChange={(event) => setStartsAt(event.currentTarget.value)}
          />
          <TextInput
            type="datetime-local"
            label="Новое окончание (не включено)"
            data-testid="permission-edit-expires-at"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.currentTarget.value)}
          />
        </Group>
        {(blockedReason || error) && (
          <Text role="alert" c="red">
            {blockedReason || error}
          </Text>
        )}
        <Group>
          <Button onClick={save} disabled={blockedReason !== null}>
            Сохранить срок
          </Button>
          <Button variant="default" onClick={onClose}>
            Отменить
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
};
