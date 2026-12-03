import type { Config, PermissionPeriod, Subject } from "../domain/model";
import { parsePermissionPeriod } from "../domain/permission-period";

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
): PermissionChange => {
  const checked = parsePermissionPeriod(period);
  if (!checked.ok) return { config, status: "invalid", error: checked.error };
  const exists = config.permissions.some(
    (permission) =>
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
        { id: nextPermissionId(config), subject: { ...subject }, serviceId, ...checked.period },
      ],
    },
  };
};

/** Меняет только срок выбранного разрешения. */
export const updatePermissionPeriod = (
  config: Config,
  permissionId: string,
  period: PermissionPeriod,
): PermissionChange => {
  const selected = config.permissions.find(({ id }) => id === permissionId);
  if (!selected) return { config, status: "missing" };
  const checked = parsePermissionPeriod(period);
  if (!checked.ok) return { config, status: "invalid", error: checked.error };
  const exists = config.permissions.some(
    (permission) =>
      permission.id !== permissionId &&
      sameSubject(permission.subject, selected.subject) &&
      permission.serviceId === selected.serviceId &&
      samePeriod(permission, checked.period),
  );
  if (exists) return { config, status: "exists" };
  if (samePeriod(selected, checked.period)) return { config, status: "unchanged" };
  const { id, subject, serviceId } = selected;
  return {
    status: "changed",
    config: {
      ...config,
      permissions: config.permissions.map((permission) =>
        permission.id === permissionId ? { id, subject, serviceId, ...checked.period } : permission,
      ),
    },
  };
};

/** Снимает ровно одно разрешение по идентификатору. Остальные источники доступа не трогает. */
export const removePermission = (config: Config, permissionId: string): Config => ({
  ...config,
  permissions: config.permissions.filter(({ id }) => id !== permissionId),
});
