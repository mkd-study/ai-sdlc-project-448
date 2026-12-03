import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatLocalDateTime,
  formatDisplayDateTime,
  parseLocalDateTime,
  browserTimeZone,
  currentLocalDateTime,
  periodFromLocal,
} from "./date-time";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("локальное время", () => {
  it.each([
    ["Europe/Moscow", "2026-12-15T09:00:00Z", "2026-12-15 12:00 (Europe/Moscow, UTC+03:00)"],
    [
      "Europe/Moscow",
      "2026-12-15T09:00:12.345Z",
      "2026-12-15 12:00:12.345 (Europe/Moscow, UTC+03:00)",
    ],
    ["UTC", "2026-12-15T09:00:12Z", "2026-12-15 09:00:12 (UTC, UTC+00:00)"],
    ["UTC", "2026-12-15T09:00:00.005Z", "2026-12-15 09:00:00.005 (UTC, UTC+00:00)"],
    ["America/New_York", "2026-11-01T05:30:00Z", "2026-11-01 01:30 (America/New_York, UTC-04:00)"],
    ["America/New_York", "2026-11-01T06:30:00Z", "2026-11-01 01:30 (America/New_York, UTC-05:00)"],
    ["Asia/Kolkata", "2026-12-15T09:00:00Z", "2026-12-15 14:30 (Asia/Calcutta, UTC+05:30)"],
  ])("показывает точный момент в поясе %s: %s", (zone, instant, expected) => {
    vi.stubEnv("TZ", zone);
    const date = new Date(instant);
    expect(formatDisplayDateTime(date)).toBe(expected);
    expect(date.getTime()).toBe(Date.parse(instant));
  });
  it("обрабатывает переход часов и сохраняет неизменённые импортированные моменты", () => {
    vi.stubEnv("TZ", "America/New_York");
    expect(parseLocalDateTime("2026-03-08T02:30")).toBeNull();
    expect(parseLocalDateTime("2026-11-01T01:30")?.toISOString()).toBe("2026-11-01T05:30:00.000Z");
    const original = {
      startsAt: "2026-11-01T06:30:12.345Z",
      expiresAt: "2026-11-01T08:00:56.789Z",
    };
    expect(periodFromLocal("2026-11-01T01:30", "2026-11-01T03:00", original)).toEqual({
      ok: true,
      period: original,
    });
    expect(periodFromLocal("2026-11-01T01:30", "2026-11-01T04:00", original)).toEqual({
      ok: true,
      period: { ...original, expiresAt: "2026-11-01T09:00:00.000Z" },
    });
  });
  it.each([
    "",
    "2026-02-30T10:00",
    "2026-03-01",
    "2026-03-01T10:00:00",
    "2026-03-01T10:00Z",
    "2026-03-01T24:00",
  ])("отклоняет некорректное локальное значение %s", (value) => {
    expect(parseLocalDateTime(value)).toBeNull();
  });
  it("переносит момент между московским и UTC отображением без сдвига", () => {
    vi.stubEnv("TZ", "Europe/Moscow");
    const moment = parseLocalDateTime("2026-03-01T12:00");
    expect(moment?.toISOString()).toBe("2026-03-01T09:00:00.000Z");
    expect(browserTimeZone()).toBe("Europe/Moscow");
    expect(formatLocalDateTime(new Date("2026-03-01T09:00:42.123Z"))).toBe("2026-03-01T12:00");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T09:00:42.123Z"));
    expect(currentLocalDateTime()).toBe("2026-03-01T12:00");
    vi.stubEnv("TZ", "UTC");
    expect(formatLocalDateTime(moment!)).toBe("2026-03-01T09:00");
  });
});
