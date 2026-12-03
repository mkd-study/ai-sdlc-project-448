import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSimulator } from "./index";
import { STORAGE_KEY } from "./storage";
import { exportConfig } from "./config-file";
import { seedConfig } from "./seed";

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-16T00:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("операции симулятора", () => {
  it("сохраняет только успешные изменения и оставляет независимый доступ", () => {
    const { result } = renderHook(() => useSimulator());
    const period = { startsAt: "2026-03-01T09:00:00Z", expiresAt: "2026-03-15T09:00:00Z" };
    act(() => {
      expect(result.current.grantPermission({ type: "user", id: "anna" }, "ledger").status).toBe(
        "exists",
      );
      expect(
        result.current.changePermissionPeriod("p1", { ...period, expiresAt: period.startsAt })
          .status,
      ).toBe("invalid");
      expect(result.current.changePermissionPeriod("p1", {}).status).toBe("unchanged");
    });
    expect(result.current.config).toEqual(seedConfig);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    act(() => {
      expect(result.current.changePermissionPeriod("p1", period).status).toBe("changed");
    });
    expect(localStorage.getItem(STORAGE_KEY)).toBe(exportConfig(result.current.config));
    expect(result.current.checkAccess("anna", "ledger")?.sources).toEqual([
      { kind: "group", permissionId: "p2", groupId: "accounting" },
    ]);
    const saved = localStorage.getItem(STORAGE_KEY);
    act(() => {
      result.current.changePermissionPeriod("p1", period);
    });
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    act(() => {
      result.current.revokePermission("p1");
    });
    expect(result.current.checkAccess("anna", "ledger")?.granted).toBe(true);
  });
});
