import { Button, Group, List, Paper, Stack, Text, Title } from "@mantine/core";
import type { ReactNode } from "react";
import { formatDisplayDateTime } from "../app";
import type {
  Config,
  ImportState,
  NamedChange,
  Permission,
  PermissionChange,
  PermissionField,
  UserChange,
} from "../app";

type Preview = Extract<ImportState, { status: "preview" }>;
type Directories = Preview["directories"];
type Named = { id: string; name: string };

const categories = {
  added: "Добавлено",
  removed: "Удалено",
  changed: "Изменено",
  kept: "Отзыв сохранён",
};

const entity = ({ id, name }: Named) => `${name} (${id})`;
const entityById = (entries: Named[], id: string) => {
  const entry = entries.find((entry) => entry.id === id);
  return entry ? entity(entry) : id;
};

const instant = (value?: string) => (value ? formatDisplayDateTime(new Date(value)) : "—");

const permissionFields: Record<PermissionField, string> = {
  subject: "Получатель",
  serviceId: "Сервис",
  startsAt: "Начало",
  expiresAt: "Окончание",
  revokedAt: "Отзыв",
  issuanceId: "Идентификатор выдачи",
};

const permissionValue = (p: Permission, field: PermissionField, directories: Directories) => {
  switch (field) {
    case "subject":
      return p.subject.type === "user"
        ? `Сотрудник ${entityById(directories.users, p.subject.id)}`
        : `Группа ${entityById(directories.groups, p.subject.id)}`;
    case "serviceId":
      return entityById(directories.services, p.serviceId);
    case "issuanceId":
      return p.issuanceId;
    default:
      return instant(p[field]);
  }
};

const permissionSummary = (p: Permission, directories: Directories) => {
  const description = [
    permissionValue(p, "subject", directories),
    permissionValue(p, "serviceId", directories),
  ];
  description.push(
    p.startsAt === undefined ? "Бессрочно" : `${instant(p.startsAt)} → ${instant(p.expiresAt)}`,
  );
  if (p.revokedAt !== undefined) description.push(`Отзыв с ${instant(p.revokedAt)}`);
  return description.join(" · ");
};

const Section = ({ name, children }: { name: string; children: ReactNode[] }) =>
  children.length > 0 && (
    <Stack gap={4}>
      <Title order={4} size="h5">
        {name}
      </Title>
      <List spacing="xs" size="sm">
        {children}
      </List>
    </Stack>
  );

const PermissionRow = ({
  change,
  current,
  next,
}: {
  change: PermissionChange;
  current: Directories;
  next: Directories;
}) => {
  const id = change.kind === "removed" ? change.before.id : change.after.id;
  return (
    <List.Item data-testid={`import-preview-${change.kind}-${id}`}>
      <Text size="sm" fw={600}>
        {categories[change.kind]} · {id}
      </Text>
      {change.kind === "added" && <Text size="sm">{permissionSummary(change.after, next)}</Text>}
      {change.kind === "removed" && (
        <>
          <Text size="sm">{permissionSummary(change.before, current)}</Text>
          {change.before.revokedAt && <Text size="sm">Память об отзыве сохранится.</Text>}
        </>
      )}
      {(change.kind === "changed" || change.kind === "kept") && (
        <>
          {change.fields.map((field) => (
            <Text size="sm" key={field}>
              {permissionFields[field]} — {permissionValue(change.before, field, current)} →{" "}
              {permissionValue(change.after, field, next)}
            </Text>
          ))}
          {change.fields.includes("issuanceId") && (
            <Text size="sm">
              Это другая выдача. Отзыв прежней выдачи относится к её идентификатору.
            </Text>
          )}
        </>
      )}
      {(change.kind === "kept" || change.kind === "added") && change.preservedRevocation && (
        <Text size="sm">
          Сохранён отзыв с {instant(change.preservedRevocation)}. С этого момента выдача не
          восстановит доступ.
        </Text>
      )}
    </List.Item>
  );
};

const membership = (ids: string[], groups: Named[]) =>
  ids.length ? ids.map((id) => entityById(groups, id)).join(", ") : "Нет групп";

const DirectoryRow = ({
  change,
  current,
  next,
}: {
  change: NamedChange | UserChange;
  current: Directories;
  next: Directories;
}) => {
  const entry: Named & { groupIds?: string[] } =
    change.kind === "removed" ? change.before : change.after;
  const heading = change.kind === "changed" ? entry.id : entity(entry);
  let groups: string | undefined;
  if (change.kind === "changed") {
    const { before, after, fields } = change;
    if (
      fields.some((field) => field === "groupIds") &&
      "groupIds" in before &&
      "groupIds" in after
    ) {
      groups = `${membership(before.groupIds, current.groups)} → ${membership(after.groupIds, next.groups)}`;
    }
  } else if (entry.groupIds) {
    groups = membership(entry.groupIds, change.kind === "removed" ? current.groups : next.groups);
  }
  return (
    <List.Item>
      <Text span fw={600}>
        {categories[change.kind]} · {heading}
      </Text>
      {change.kind === "changed" && (
        <Text size="sm">
          {change.fields.includes("name")
            ? `Имя — ${change.before.name} → ${change.after.name}`
            : change.after.name}
        </Text>
      )}
      {groups && <Text size="sm">Группы — {groups}</Text>}
    </List.Item>
  );
};

export const ImportPreviewPanel = ({
  current,
  preview,
  onConfirm,
  onCancel,
}: {
  current: Config;
  preview: Preview;
  onConfirm: () => void;
  onCancel: () => void;
}) => {
  const { changes, directories } = preview;
  return (
    <Paper
      component="section"
      aria-label="Предпросмотр импорта"
      withBorder
      p="md"
      data-testid="import-preview"
      style={{ overflowWrap: "anywhere" }}
    >
      <Stack gap="sm">
        <Title order={3} size="h4">
          Предпросмотр импорта
        </Title>
        <Section name="Разрешения">
          {changes.permissions.map((change) => (
            <PermissionRow
              key={change.kind === "removed" ? change.before.id : change.after.id}
              change={change}
              current={current}
              next={directories}
            />
          ))}
        </Section>
        <Section name="Пользователи">
          {changes.users.map((change) => (
            <DirectoryRow
              key={change.kind === "removed" ? change.before.id : change.after.id}
              change={change}
              current={current}
              next={directories}
            />
          ))}
        </Section>
        <Section name="Группы">
          {changes.groups.map((change) => (
            <DirectoryRow
              key={change.kind === "removed" ? change.before.id : change.after.id}
              change={change}
              current={current}
              next={directories}
            />
          ))}
        </Section>
        <Section name="Сервисы">
          {changes.services.map((change) => (
            <DirectoryRow
              key={change.kind === "removed" ? change.before.id : change.after.id}
              change={change}
              current={current}
              next={directories}
            />
          ))}
        </Section>
        {Object.values(changes).every((rows) => rows.length === 0) && (
          <Text data-testid="import-preview-empty">Различий нет</Text>
        )}
        <Group>
          <Button data-testid="import-confirm" onClick={onConfirm}>
            Подтвердить импорт
          </Button>
          <Button data-testid="import-cancel" variant="default" onClick={onCancel}>
            Отменить
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
};
