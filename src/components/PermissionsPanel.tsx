import { Button, Group, NativeSelect, Paper, Stack, Text, TextInput, Title } from "@mantine/core";
import { useState } from "react";
import { browserTimeZone, formatLocalDateTime, periodFromLocal, selectEmployees } from "../app";
import type {
  Config,
  GrantResult,
  Permission,
  PermissionPeriod,
  PermissionStatus,
  Subject,
  UpdateResult,
} from "../app";
import { PermissionPeriodEditor } from "./PermissionPeriodEditor";

type Props = {
  config: Config;
  onGrant: (subject: Subject, serviceId: string, period?: PermissionPeriod) => GrantResult;
  onRemove: (permissionId: string) => void;
  onRevoke: (permissionId: string, revokedAt: string) => GrantResult;
  onUpdate: (permissionId: string, period: PermissionPeriod) => UpdateResult;
  statusOf: (period: PermissionPeriod) => PermissionStatus | null;
  editErrorOf: (permission: Permission) => string | null;
  evaluationTime: string;
};

const statusLabels: Record<PermissionStatus, string> = {
  permanent: "Бессрочно",
  scheduled: "Ещё не началось",
  active: "Действует",
  expired: "Срок истёк",
  revoked: "Отозвано",
};

const subjectName = (subject: Subject, config: Config): string => {
  if (subject.type === "user") {
    return config.users.find(({ id }) => id === subject.id)?.name ?? subject.id;
  }
  const name = config.groups.find(({ id }) => id === subject.id)?.name ?? subject.id;
  return `Группа «${name}»`;
};

const describePermission = (permission: Permission, config: Config): string => {
  const service = config.services.find(({ id }) => id === permission.serviceId);
  return `${subjectName(permission.subject, config)}: ${service?.name ?? permission.serviceId}`;
};

const toSubject = (value: string): Subject | null => {
  const [type, id] = value.split(":");
  return (type === "user" || type === "group") && id ? { type, id } : null;
};

export const PermissionsPanel = ({
  config,
  onGrant,
  onRemove,
  onRevoke,
  onUpdate,
  statusOf,
  editErrorOf,
  evaluationTime,
}: Props) => {
  const [subjectValue, setSubjectValue] = useState("");
  const [groupId, setGroupId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [message, setMessage] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [revokedAt, setRevokedAt] = useState("");
  const [editing, setEditing] = useState<Permission | null>(null);
  if (editing && !config.permissions.includes(editing)) {
    setEditing(null);
  }

  const storedSubject = toSubject(subjectValue);
  const selection = selectEmployees(
    config,
    groupId,
    storedSubject?.type === "user" ? storedSubject.id : "",
  );
  const subject =
    storedSubject?.type === "user"
      ? selection.userId
        ? storedSubject
        : null
      : selection.groupId && storedSubject?.id === selection.groupId
        ? storedSubject
        : null;
  const selectedServiceId = config.services.some((service) => service.id === serviceId)
    ? serviceId
    : "";
  if (groupId !== selection.groupId) {
    setGroupId(selection.groupId);
  }
  if (storedSubject && !subject) {
    setSubjectValue("");
  }
  if (serviceId !== selectedServiceId) {
    setServiceId(selectedServiceId);
  }

  const grant = () => {
    if (!subject || !selectedServiceId) {
      return;
    }
    const period = periodFromLocal(startsAt, expiresAt);
    if (!period.ok) {
      setMessage(period.error);
      return;
    }
    const result = onGrant(subject, selectedServiceId, period.period);
    setMessage(
      result.status === "invalid"
        ? result.error
        : result.status === "exists"
          ? "Это разрешение уже выдано"
          : "Разрешение выдано",
    );
  };

  const revoke = (permissionId: string) => {
    const result = onRevoke(permissionId, revokedAt);
    setMessage(
      result.status === "changed"
        ? "Разрешение отозвано"
        : result.status === "invalid"
          ? result.error
          : "Разрешение больше не существует",
    );
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Title order={2} size="h3">
          Разрешения
        </Title>
        <Text size="sm" c="dimmed">
          Статусы на момент проверки: {evaluationTime.replace("T", " ") || "не указан"}
        </Text>
        <TextInput
          type="datetime-local"
          label="Момент отзыва временных разрешений"
          description={`Общее поле для всех кнопок «Отозвать». Пустое — использовать момент проверки. Часовой пояс: ${browserTimeZone()}`}
          data-testid="permission-revoked-at"
          value={revokedAt}
          onChange={(event) => setRevokedAt(event.currentTarget.value)}
        />
        {config.permissions.map((permission) => (
          <Stack key={permission.id} gap="xs" data-testid={`permission-item-${permission.id}`}>
            <Group justify="space-between" align="flex-start">
              <Stack gap={0}>
                <Text>{describePermission(permission, config)}</Text>
                {permission.revokedAt !== undefined && (
                  <Text size="sm" c="dimmed">
                    Момент отзыва:{" "}
                    {formatLocalDateTime(new Date(permission.revokedAt)).replace("T", " ")}
                  </Text>
                )}
                {permission.startsAt && (
                  <Text size="sm" c="dimmed">
                    {formatLocalDateTime(new Date(permission.startsAt)).replace("T", " ")} —{" "}
                    {formatLocalDateTime(new Date(permission.expiresAt)).replace("T", " ")}{" "}
                    (окончание не включено)
                  </Text>
                )}
                <Text size="sm" fw={500}>
                  {statusOf(permission)
                    ? statusLabels[statusOf(permission)!]
                    : "Укажите корректный момент проверки"}
                </Text>
              </Stack>
              <Group gap="xs">
                {permission.startsAt !== undefined && permission.revokedAt === undefined && (
                  <Button
                    variant="default"
                    size="xs"
                    data-testid={`permission-revoke-${permission.id}`}
                    onClick={() => revoke(permission.id)}
                  >
                    Отозвать
                  </Button>
                )}
                <Button
                  variant="default"
                  size="xs"
                  data-testid={`permission-edit-${permission.id}`}
                  disabled={statusOf(permission) !== null && editErrorOf(permission) !== null}
                  title={editErrorOf(permission) ?? undefined}
                  onClick={() => setEditing(permission)}
                >
                  Изменить срок
                </Button>
                <Button
                  variant="default"
                  size="xs"
                  data-testid={`permission-remove-${permission.id}`}
                  onClick={() => onRemove(permission.id)}
                >
                  Удалить
                </Button>
              </Group>
            </Group>
            {editing?.id === permission.id && (
              <PermissionPeriodEditor
                key={permission.id}
                permission={editing}
                blockedReason={editErrorOf(permission)}
                onSave={onUpdate}
                onClose={() => setEditing(null)}
              />
            )}
          </Stack>
        ))}
        <NativeSelect
          label="Группа сотрудников для выдачи"
          value={selection.groupId}
          onChange={(event) => {
            const next = selectEmployees(
              config,
              event.currentTarget.value,
              subject?.type === "user" ? subject.id : "",
            );
            setGroupId(next.groupId);
            if (subject?.type === "user" && !next.userId) {
              setSubjectValue("");
            }
          }}
          data={[
            { value: "", label: "Не выбрана" },
            ...config.groups.map((group) => ({ value: group.id, label: group.name })),
          ]}
        />
        <Group align="flex-end">
          <NativeSelect
            label="Кому выдать"
            description={
              selection.groupId && selection.users.length === 0
                ? "В этой группе нет сотрудников"
                : undefined
            }
            data-testid="permission-subject-select"
            value={subject ? subjectValue : ""}
            onChange={(event) => setSubjectValue(event.currentTarget.value)}
            data={[
              { value: "", label: "Не выбрано" },
              ...(selection.groupId
                ? [{ value: `group:${selection.groupId}`, label: "Все сотрудники группы" }]
                : []),
              ...selection.users.map((user) => ({ value: `user:${user.id}`, label: user.name })),
            ]}
          />
          <NativeSelect
            label="К какому сервису"
            data-testid="permission-service-select"
            value={selectedServiceId}
            onChange={(event) => setServiceId(event.currentTarget.value)}
            data={[
              { value: "", label: "Не выбран" },
              ...config.services.map((service) => ({ value: service.id, label: service.name })),
            ]}
          />
        </Group>
        <Text size="sm" c="dimmed">
          Срок: оба поля пусты — бессрочно. Часовой пояс: {browserTimeZone()}
        </Text>
        <Group grow align="flex-start">
          <TextInput
            type="datetime-local"
            label="Начало действия"
            data-testid="permission-starts-at"
            value={startsAt}
            onChange={(event) => setStartsAt(event.currentTarget.value)}
          />
          <TextInput
            type="datetime-local"
            label="Окончание действия (не включено)"
            data-testid="permission-expires-at"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.currentTarget.value)}
          />
        </Group>
        <Button
          data-testid="permission-add"
          disabled={!subject || !selectedServiceId}
          onClick={grant}
        >
          Выдать
        </Button>
        {message && <Text data-testid="permission-message">{message}</Text>}
      </Stack>
    </Paper>
  );
};
