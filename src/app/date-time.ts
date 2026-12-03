import type { PermissionPeriod } from "../domain/model";
import { parsePermissionPeriod } from "../domain/permission-period";
import type { PeriodResult } from "../domain/permission-period";

export const formatLocalDateTime = (date: Date): string => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const parseLocalDateTime = (value: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && formatLocalDateTime(date) === value ? date : null;
};

export const currentLocalDateTime = (): string => formatLocalDateTime(new Date());
export const browserTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Точный момент для чтения; минутные поля ввода используют отдельный формат. */
export const formatDisplayDateTime = (date: Date): string => {
  const pad = (value: number) => String(value).padStart(2, "0");
  const seconds = date.getSeconds();
  const milliseconds = date.getMilliseconds();
  const precision = seconds || milliseconds ? `:${pad(seconds)}` : "";
  const fraction = milliseconds ? `.${String(milliseconds).padStart(3, "0")}` : "";
  const offset = -date.getTimezoneOffset();
  const offsetText = `${offset < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  return `${formatLocalDateTime(date).replace("T", " ")}${precision}${fraction} (${browserTimeZone()}, UTC${offsetText})`;
};

export const periodFromLocal = (
  startsAt: string,
  expiresAt: string,
  original: PermissionPeriod = {},
): PeriodResult => {
  if (!startsAt && !expiresAt) return { ok: true, period: {} };
  const instant = (value: string, previous?: string): string | null => {
    if (previous && formatLocalDateTime(new Date(previous)) === value) return previous;
    return parseLocalDateTime(value)?.toISOString() ?? null;
  };
  return parsePermissionPeriod({
    startsAt: instant(startsAt, original.startsAt),
    expiresAt: instant(expiresAt, original.expiresAt),
  });
};
