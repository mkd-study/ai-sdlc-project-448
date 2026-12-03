import type { Config, Permission, PermissionPeriod, Subject } from "../domain/model";
import { parseInstant, parsePermissionPeriod } from "../domain/permission-period";

export type PermissionChange = { config: Config } & (
  | { status: "changed" | "unchanged" | "exists" | "missing" }
  | { status: "invalid"; error: string }
);

const samePeriod = (left: PermissionPeriod, right: PermissionPeriod): boolean =>
  left.startsAt === undefined || right.startsAt === undefined
    ? left.startsAt === right.startsAt
    : Date.parse(left.startsAt) === Date.parse(right.startsAt) &&
      Date.parse(left.expiresAt) === Date.parse(right.expiresAt);

const sameSubject = (left: Subject, right: Subject): boolean =>
  left.type === right.type && left.id === right.id;

const nextPermissionId = (config: Config): string => {
  const taken = new Set(config.permissions.map(({ id }) => id));
  let number = config.permissions.length + 1;
  while (taken.has(`p${number}`)) {
    number += 1;
  }
  return `p${number}`;
};

/** Выдаёт разрешение без изменения остальных записей. */
export const addPermission = (
  config: Config,
  subject: Subject,
  serviceId: string,
  period: PermissionPeriod = {},
  issuanceId: string,
): PermissionChange => {
  const checked = parsePermissionPeriod(period);
  if (!checked.ok) return { config, status: "invalid", error: checked.error };
  const exists = config.permissions.some(
    (permission) =>
      permission.revokedAt === undefined &&
      sameSubject(permission.subject, subject) &&
      permission.serviceId === serviceId &&
      samePeriod(permission, checked.period),
  );
  if (exists) {
    return { config, status: "exists" };
  }
  return {
    status: "changed",
    config: {
      ...config,
      permissions: [
        ...config.permissions,
        {
          id: nextPermissionId(config),
          issuanceId,
          subject: { ...subject },
          serviceId,
          ...checked.period,
        },
      ],
    },
  };
};

/** Причина, по которой нельзя редактировать срок на выбранный момент. */
export const permissionEditError = (permission: Permission, at: Date | null): string | null => {
  if (!at || !Number.isFinite(at.getTime()))
    return "Укажите корректный момент проверки для изменения срока";
  if (permission.revokedAt !== undefined && at.getTime() >= Date.parse(permission.revokedAt)) {
    return "К выбранному времени момент отзыва уже наступил. Для изменения срока выберите момент до отзыва";
  }
  return null;
};

/** Меняет только срок выбранного разрешения, сохраняя отзыв. */
export const updatePermissionPeriod = (
  config: Config,
  permissionId: string,
  period: PermissionPeriod,
  at: Date | null,
): PermissionChange => {
  const selected = config.permissions.find(({ id }) => id === permissionId);
  if (!selected) return { config, status: "missing" };
  const editError = permissionEditError(selected, at);
  if (editError) return { config, status: "invalid", error: editError };
  const checked = parsePermissionPeriod(period);
  if (!checked.ok) return { config, status: "invalid", error: checked.error };
  if (selected.revokedAt !== undefined && checked.period.startsAt === undefined) {
    return { config, status: "invalid", error: "Разрешение с отзывом нельзя сделать бессрочным" };
  }
  const exists = config.permissions.some(
    (permission) =>
      permission.id !== permissionId &&
      sameSubject(permission.subject, selected.subject) &&
      permission.serviceId === selected.serviceId &&
      samePeriod(permission, checked.period),
  );
  if (exists) return { config, status: "exists" };
  if (samePeriod(selected, checked.period)) return { config, status: "unchanged" };
  const { id, issuanceId, subject, serviceId } = selected;
  const updated: Permission =
    checked.period.startsAt === undefined
      ? { id, issuanceId, subject, serviceId }
      : {
          id,
          issuanceId,
          subject,
          serviceId,
          ...checked.period,
          ...(selected.revokedAt === undefined ? {} : { revokedAt: selected.revokedAt }),
        };
  return {
    status: "changed",
    config: {
      ...config,
      permissions: config.permissions.map((permission) =>
        permission.id === permissionId ? updated : permission,
      ),
    },
  };
};

/** Записывает однократный отзыв, сохраняя исходный срок и остальные разрешения. */
export const revokePermission = (
  config: Config,
  permissionId: string,
  revokedAt: string,
): PermissionChange => {
  const selected = config.permissions.find(({ id }) => id === permissionId);
  if (!selected) return { config, status: "missing" };
  if (selected.startsAt === undefined) {
    return { config, status: "invalid", error: "Отозвать можно только временное разрешение" };
  }
  if (selected.revokedAt !== undefined) {
    return { config, status: "invalid", error: "Разрешение уже отозвано" };
  }
  const instant = parseInstant(revokedAt);
  if (!instant) return { config, status: "invalid", error: "Укажите корректный момент отзыва" };
  return {
    status: "changed",
    config: {
      ...config,
      permissions: config.permissions.map((permission) =>
        permission.id === permissionId
          ? { ...selected, revokedAt: instant.toISOString() }
          : permission,
      ),
    },
  };
};

/** Удаляет ровно одно разрешение по идентификатору. Остальные источники доступа не трогает. */
export const removePermission = (config: Config, permissionId: string): Config => ({
  ...config,
  permissions: config.permissions.filter(({ id }) => id !== permissionId),
});
