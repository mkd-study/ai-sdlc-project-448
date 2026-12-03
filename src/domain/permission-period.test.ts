import { describe, expect, it } from "vitest";
import { parsePermissionPeriod } from "./permission-period";

describe("проверка срока разрешения", () => {
  it.each([
    { startsAt: "2026-03-01T09:00:00Z" },
    { expiresAt: "2026-03-01T09:00:00Z" },
    { startsAt: null, expiresAt: null },
    { startsAt: "", expiresAt: "" },
    { startsAt: "2026-02-30T09:00:00Z", expiresAt: "2026-03-15T09:00:00Z" },
    { startsAt: "2026-03-01T09:00", expiresAt: "2026-03-15T09:00" },
    { startsAt: "2026-03-01T09:00:00Z", expiresAt: "2026-03-01T09:00:00Z" },
    { startsAt: "2026-03-15T09:00:00Z", expiresAt: "2026-03-01T09:00:00Z" },
    { startsAt: "2026-03-01T24:00:00Z", expiresAt: "2026-03-15T09:00:00Z" },
  ])("отклоняет недопустимый интервал %j", (period) => {
    expect(parsePermissionPeriod(period).ok).toBe(false);
  });
  it("принимает бессрочный вариант и нормализует корректную пару моментов", () => {
    expect(parsePermissionPeriod({})).toEqual({ ok: true, period: {} });
    expect(
      parsePermissionPeriod({
        startsAt: "2026-03-01T12:00:00+03:00",
        expiresAt: "2026-03-15T09:00:00Z",
      }),
    ).toEqual({
      ok: true,
      period: {
        startsAt: "2026-03-01T09:00:00.000Z",
        expiresAt: "2026-03-15T09:00:00.000Z",
      },
    });
  });
});
