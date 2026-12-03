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
  it("пересчитывает полное объяснение на выбранный момент без записи в хранилище", () => {
    const config = {
      ...seedConfig,
      permissions: seedConfig.permissions.map((p) =>
        p.id === "p1"
          ? {
              ...p,
              startsAt: new Date("2026-03-01T00:00").toISOString(),
              expiresAt: new Date("2026-03-15T00:00").toISOString(),
              revokedAt: new Date("2026-03-06T00:00").toISOString(),
            }
          : p,
      ),
    };
    localStorage.setItem(STORAGE_KEY, exportConfig(config));
    const saved = localStorage.getItem(STORAGE_KEY);
    const { result } = renderHook(() => useSimulator());
    for (const [value, status] of [
      ["2026-02-28T00:00", "pending"],
      ["2026-03-05T00:00", "active"],
      ["2026-03-06T00:00", "revoked"],
      ["2026-03-15T00:00", "expired"],
    ]) {
      act(() => result.current.setEvaluationTime(value));
      expect(
        result.current.checkAccess("anna", "ledger")?.explanations.map(({ status }) => status),
      ).toEqual([status, "active"]);
      expect(result.current.config).toEqual(config);
      expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    }
    for (const value of ["", "ошибка"]) {
      act(() => result.current.setEvaluationTime(value));
      expect(result.current.checkAccess("anna", "ledger")).toBeNull();
    }
  });
  it("проверяет актуальный момент при сохранении срока и разрешает возврат до отзыва", () => {
    const { result } = renderHook(() => useSimulator());
    const period = { startsAt: "2026-03-01T00:00:00Z", expiresAt: "2026-03-15T00:00:00Z" };
    act(() => {
      result.current.changePermissionPeriod("p1", period);
    });
    act(() => {
      result.current.revokePermission("p1", "2026-03-06T00:00");
    });
    const saved = localStorage.getItem(STORAGE_KEY);
    const next = { ...period, expiresAt: "2026-03-20T00:00:00Z" };
    for (const at of ["2026-03-06T00:00", "2026-03-07T00:00", "", "ошибка"]) {
      act(() => {
        result.current.setEvaluationTime(at);
      });
      act(() => {
        expect(result.current.changePermissionPeriod("p1", next).status).toBe("invalid");
      });
      expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
      expect(result.current.editErrorOf(result.current.config.permissions[0])).toBeTruthy();
    }
    act(() => {
      result.current.setEvaluationTime("2026-03-05T23:59");
    });
    expect(result.current.editErrorOf(result.current.config.permissions[0])).toBeNull();
    act(() => {
      expect(result.current.changePermissionPeriod("p1", next).status).toBe("changed");
    });
    expect(result.current.config.permissions[0].revokedAt).toBe(
      new Date("2026-03-06T00:00").toISOString(),
    );
  });
  it("ошибочный отзыв не сохраняет данные, а явная дата не зависит от времени проверки", () => {
    const { result } = renderHook(() => useSimulator());
    act(() => {
      result.current.changePermissionPeriod("p1", {
        startsAt: "2026-03-01T00:00:00Z",
        expiresAt: "2026-03-15T00:00:00Z",
      });
    });
    const previous = result.current.config;
    const saved = localStorage.getItem(STORAGE_KEY);
    for (const evaluationTime of ["", "ошибка"]) {
      act(() => {
        result.current.setEvaluationTime(evaluationTime);
      });
      act(() => {
        expect(result.current.revokePermission("p1", "2026-02-30T09:00").status).toBe("invalid");
        expect(result.current.revokePermission("p1", "").status).toBe("invalid");
      });
      expect(result.current.config).toEqual(previous);
      expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    }
    act(() => {
      result.current.setEvaluationTime("2026-03-06T00:00");
    });
    act(() => {
      expect(result.current.revokePermission("p1", "2026-02-30T09:00").status).toBe("invalid");
    });
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
    act(() => {
      result.current.setEvaluationTime("");
    });
    act(() => {
      expect(result.current.revokePermission("p1", "2026-03-07T09:00").status).toBe("changed");
    });
    expect(result.current.config.permissions[0].revokedAt).toBe(
      new Date("2026-03-07T09:00").toISOString(),
    );
    expect(result.current.checkAccess("anna", "ledger")).toBeNull();
    const revoked = localStorage.getItem(STORAGE_KEY);
    act(() => {
      expect(result.current.revokePermission("p1", "2026-03-08T09:00").status).toBe("invalid");
    });
    expect(localStorage.getItem(STORAGE_KEY)).toBe(revoked);
  });
  it("отзывает по последнему времени расчёта, сохраняет запись и отдельно удаляет её", () => {
    const { result } = renderHook(() => useSimulator());
    act(() => {
      result.current.changePermissionPeriod("p1", {
        startsAt: "2026-03-01T00:00:00Z",
        expiresAt: "2026-03-15T00:00:00Z",
      });
    });
    act(() => {
      result.current.setEvaluationTime("2026-03-06T00:00");
    });
    act(() => {
      expect(result.current.revokePermission("p1", "").status).toBe("changed");
    });
    expect(result.current.config.permissions[0].revokedAt).toBe(
      new Date("2026-03-06T00:00").toISOString(),
    );
    expect(result.current.config.permissions).toHaveLength(5);
    expect(JSON.parse(result.current.exportJson()).version).toBe(3);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(result.current.exportJson());
    act(() => {
      result.current.removePermission("p1");
    });
    expect(result.current.config.permissions.map(({ id }) => id)).toEqual(["p2", "p3", "p4", "p5"]);
  });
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
      result.current.removePermission("p1");
    });
    expect(result.current.checkAccess("anna", "ledger")?.granted).toBe(true);
  });
});
