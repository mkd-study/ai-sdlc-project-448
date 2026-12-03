import type { Config, PermissionPeriod } from "./model";

export type PermissionStatus = "permanent" | "scheduled" | "active" | "expired" | "revoked";

export const permissionStatus = (
  period: PermissionPeriod & { revokedAt?: string },
  at: Date,
): PermissionStatus => {
  if (period.startsAt === undefined) return "permanent";
  if (at.getTime() < Date.parse(period.startsAt)) return "scheduled";
  if (at.getTime() >= Date.parse(period.expiresAt)) return "expired";
  if (period.revokedAt !== undefined && at.getTime() >= Date.parse(period.revokedAt))
    return "revoked";
  return "active";
};

export type AccessQuery = {
  userId: string;
  serviceId: string;
  /** Момент расчёта. Модуль не читает часы, время приходит от вызывающего. */
  at: Date;
};

export type AccessSource =
  | { kind: "direct"; permissionId: string }
  | { kind: "group"; permissionId: string; groupId: string };

export type AccessResult = { granted: boolean; sources: AccessSource[] };

export type ExplanationStatus = "active" | "pending" | "expired" | "revoked";
export type AccessExplanation = {
  source: AccessSource;
  status: ExplanationStatus;
  revokedAt?: string;
} & PermissionPeriod;
export type AccessExplanationResult = AccessResult & { explanations: AccessExplanation[] };

export const explainAccess = (config: Config, query: AccessQuery): AccessExplanationResult => {
  const user = config.users.find((candidate) => candidate.id === query.userId);
  const groupIds = user?.groupIds ?? [];
  const explanations: AccessExplanation[] = config.permissions
    .filter(
      ({ serviceId, subject }) =>
        serviceId === query.serviceId &&
        (subject.type === "user" ? subject.id === query.userId : groupIds.includes(subject.id)),
    )
    .map((permission) => {
      const status = permissionStatus(permission, query.at);
      const period: PermissionPeriod =
        permission.startsAt === undefined
          ? {}
          : { startsAt: permission.startsAt, expiresAt: permission.expiresAt };
      return {
        source:
          permission.subject.type === "user"
            ? { kind: "direct", permissionId: permission.id }
            : { kind: "group", permissionId: permission.id, groupId: permission.subject.id },
        status: status === "permanent" ? "active" : status === "scheduled" ? "pending" : status,
        ...period,
        ...(permission.revokedAt === undefined ? {} : { revokedAt: permission.revokedAt }),
      };
    });
  const active = explanations
    .filter(({ status }) => status === "active")
    .map(({ source }) => source);

  // Прямые источники идут первыми, групповые следуют в порядке разрешений.
  const sources = [
    ...active.filter(({ kind }) => kind === "direct"),
    ...active.filter(({ kind }) => kind === "group"),
  ];

  return { granted: sources.length > 0, sources, explanations };
};

export const calculateAccess = (config: Config, query: AccessQuery): AccessResult => {
  const { granted, sources } = explainAccess(config, query);
  return { granted, sources };
};
