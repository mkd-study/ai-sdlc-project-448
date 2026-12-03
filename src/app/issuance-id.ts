import type { PermissionPeriod, Subject } from "../domain/model";

/** Идентичность прежнего файла: отзыв не входит в ключ, границы уже нормализованы. */
export const legacyIssuanceId = (
  permission: { id: string; subject: Subject; serviceId: string } & PermissionPeriod,
): string =>
  `legacy:${JSON.stringify([
    permission.id,
    permission.subject.type,
    permission.subject.id,
    permission.serviceId,
    permission.startsAt ?? null,
    permission.expiresAt ?? null,
  ])}`;
