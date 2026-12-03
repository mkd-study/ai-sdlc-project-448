import type { PermissionPeriod } from "./model";

export type PeriodResult = { ok: true; period: PermissionPeriod } | { ok: false; error: string };

export const parseInstant = (value: unknown): Date | null => {
  if (typeof value !== "string") return null;
  const match =
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{1,3})?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      value,
    );
  if (!match) return null;
  const calendar = new Date(`${match[1]}Z`);
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 19) !== match[1]) {
    return null;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
};

export const parsePermissionPeriod = (input: {
  startsAt?: unknown;
  expiresAt?: unknown;
}): PeriodResult => {
  if (input.startsAt === undefined && input.expiresAt === undefined) {
    return { ok: true, period: {} };
  }
  if (typeof input.startsAt !== "string" || typeof input.expiresAt !== "string") {
    return { ok: false, error: "Укажите обе границы срока" };
  }
  const start = parseInstant(input.startsAt);
  const end = parseInstant(input.expiresAt);
  if (!start || !end) {
    return { ok: false, error: "Укажите корректные дату и время" };
  }
  if (start >= end) {
    return { ok: false, error: "Окончание должно быть позже начала" };
  }
  return { ok: true, period: { startsAt: start.toISOString(), expiresAt: end.toISOString() } };
};
