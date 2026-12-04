import type { PermissionPeriod, Subject } from "../domain/model";

export const newIssuanceId = (): string => {
  if (typeof crypto.randomUUID === "function") return `new:${crypto.randomUUID()}`;

  // В HTTP-контексте getRandomValues доступен. Задаём версию и вариант UUID v4.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `new:${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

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
