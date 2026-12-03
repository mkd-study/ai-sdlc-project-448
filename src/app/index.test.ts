import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSimulator } from "./index";
import type { Simulator } from "./index";
import { STORAGE_KEY } from "./storage";
import { exportConfig } from "./config-file";
import { seedConfig } from "./seed";

const importAndConfirm = (simulator: Simulator, text: string) => {
  const id = simulator.beginImport();
  const result = simulator.finishImport(id, text);
  if (!result) throw new Error("Ожидался результат подготовки файла");
  if (result.ok) simulator.confirmImport(id);
  return result;
};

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
    expect(JSON.parse(result.current.exportJson()).version).toBe(4);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).config).toEqual(
      JSON.parse(result.current.exportJson()),
    );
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
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).config).toEqual(
      JSON.parse(exportConfig(result.current.config)),
    );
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

it("новая выдача не повторяет идентичность удалённой записи с тем же коротким ID", () => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.grantPermission({ type: "user", id: "anna" }, "repository");
  });
  const first = result.current.config.permissions.at(-1)!;
  expect(first.issuanceId).toMatch(/^new:/);
  act(() => {
    result.current.removePermission(first.id);
  });
  act(() => {
    result.current.grantPermission({ type: "user", id: "anna" }, "repository");
  });
  const second = result.current.config.permissions.at(-1)!;
  expect(second.id).toBe(first.id);
  expect(second.issuanceId).not.toBe(first.issuanceId);
});

it("тот же файл без известного отзыва сохраняет действующий источник", () => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.grantPermission({ type: "user", id: "anna" }, "repository", {
      startsAt: new Date("2026-03-01T10:00").toISOString(),
      expiresAt: new Date("2026-03-01T18:00").toISOString(),
    });
  });
  const file = result.current.exportJson();
  act(() => {
    importAndConfirm(result.current, file);
  });
  act(() => {
    result.current.setEvaluationTime("2026-03-01T15:00");
  });
  expect(result.current.checkAccess("anna", "repository")?.sources).toEqual([
    { kind: "direct", permissionId: "p6" },
  ]);
});

it.each(["direct", "group"])(
  "ранний отзыв переживает повторный импорт, сохраняя независимый %s источник",
  (kind) => {
    const start = new Date("2026-03-01T10:00").toISOString();
    const end = new Date("2026-03-01T18:00").toISOString();
    const early = new Date("2026-03-01T12:00").toISOString();
    const late = new Date("2026-03-01T15:00").toISOString();
    const permission = { ...seedConfig.permissions[0], startsAt: start, expiresAt: end };
    const independent = {
      ...seedConfig.permissions[1],
      subject:
        kind === "group" ? seedConfig.permissions[1].subject : seedConfig.permissions[0].subject,
    };
    const file = (revokedAt: string) =>
      exportConfig({ ...seedConfig, permissions: [{ ...permission, revokedAt }, independent] });
    const { result } = renderHook(() => useSimulator());
    for (const [revokedAt, expected, preservedRevocations] of [
      [late, late, 0],
      [early, early, 0],
      [late, early, 1],
      [early, early, 0],
    ] as const) {
      act(() => {
        expect(importAndConfirm(result.current, file(revokedAt))).toEqual({
          ok: true,
          preservedRevocations,
        });
      });
      const permissions = [{ ...permission, revokedAt: expected }, independent];
      expect(result.current.config.permissions).toEqual(permissions);
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({
        config: { permissions },
        revocations: [{ issuanceId: permission.issuanceId, revokedAt: expected }],
      });
    }
    act(() => {
      result.current.setEvaluationTime("2026-03-01T11:59");
    });
    expect(result.current.checkAccess("anna", "ledger")?.sources).toHaveLength(2);
    for (const at of ["2026-03-01T12:00", "2026-03-01T14:00"]) {
      act(() => {
        result.current.setEvaluationTime(at);
      });
      expect(result.current.checkAccess("anna", "ledger")?.sources).toEqual([
        kind === "group"
          ? { kind: "group", permissionId: "p2", groupId: "accounting" }
          : { kind: "direct", permissionId: "p2" },
      ]);
    }
  },
);

it("отклоняет бессрочный снимок отозванной выдачи без изменения любых сохранённых данных", () => {
  const { result } = renderHook(() => useSimulator());
  const timeless = result.current.exportJson();
  act(() => {
    result.current.changePermissionPeriod("p1", {
      startsAt: "2026-03-01T00:00:00Z",
      expiresAt: "2026-03-30T00:00:00Z",
    });
  });
  act(() => {
    result.current.revokePermission("p1", "2026-03-06T00:00");
  });
  const before = result.current.config;
  const saved = { ...localStorage };
  act(() => {
    expect(importAndConfirm(result.current, timeless)).toEqual({
      ok: false,
      errors: ["Разрешение «p1»: бессрочный снимок конфликтует с известным отзывом выдачи"],
    });
  });
  expect(result.current.config).toBe(before);
  expect({ ...localStorage }).toEqual(saved);
});

it.each(["ссылка", "конфликт"])("отказ (%s) не запоминает отзывы других строк файла", (failure) => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.changePermissionPeriod("p1", {
      startsAt: "2026-03-01T00:00:00Z",
      expiresAt: "2026-03-30T00:00:00Z",
    });
  });
  act(() => {
    result.current.revokePermission("p1", "2026-03-06T00:00");
  });
  const before = result.current.config;
  const saved = { ...localStorage };
  const candidate = {
    ...seedConfig,
    permissions: [
      {
        ...seedConfig.permissions[2],
        startsAt: "2026-03-01T00:00:00.000Z",
        expiresAt: "2026-03-30T00:00:00.000Z",
        revokedAt: "2026-03-05T00:00:00.000Z",
      },
      failure === "ссылка"
        ? { ...seedConfig.permissions[1], serviceId: "missing" }
        : seedConfig.permissions[0],
    ],
  };
  act(() => {
    expect(importAndConfirm(result.current, exportConfig(candidate)).ok).toBe(false);
  });
  expect(result.current.config).toBe(before);
  expect({ ...localStorage }).toEqual(saved);
  const { revokedAt: _revokedAt, ...unrevoked } = candidate.permissions[0];
  act(() => {
    expect(
      importAndConfirm(result.current, exportConfig({ ...seedConfig, permissions: [unrevoked] }))
        .ok,
    ).toBe(true);
  });
  expect(result.current.config.permissions[0].revokedAt).toBeUndefined();
  expect(result.current.checkAccess("boris", "repository")?.granted).toBe(true);
});

it("берёт состав и порядок целиком из файла, усиливая только известный отзыв", () => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.changePermissionPeriod("p1", {
      startsAt: "2026-03-01T00:00:00Z",
      expiresAt: "2026-03-30T00:00:00Z",
    });
  });
  const old = result.current.config.permissions[0];
  act(() => {
    result.current.revokePermission("p1", "2026-03-06T00:00");
  });
  const candidate = {
    users: [{ id: "anna", name: "Анна после импорта", groupIds: [] }],
    groups: [],
    services: [seedConfig.services[1], seedConfig.services[0]],
    permissions: [
      { ...old, id: "independent", issuanceId: "new:independent", serviceId: "repository" },
      old,
    ],
  };
  act(() => {
    expect(importAndConfirm(result.current, exportConfig(candidate)).ok).toBe(true);
  });
  expect(result.current.config).toEqual({
    ...candidate,
    permissions: [
      candidate.permissions[0],
      { ...old, revokedAt: new Date("2026-03-06T00:00").toISOString() },
    ],
  });
  expect(result.current.checkAccess("anna", "ledger")?.granted).toBe(false);
  expect(result.current.checkAccess("anna", "repository")?.granted).toBe(true);
});

it.each(["удаление", "членство", "срок"])(
  "старый файл восстанавливает доступ без отзыва: %s",
  (change) => {
    const { result } = renderHook(() => useSimulator());
    const original = {
      ...seedConfig,
      permissions: [
        {
          ...(change === "членство" ? seedConfig.permissions[1] : seedConfig.permissions[0]),
          startsAt: "2026-03-01T00:00:00.000Z",
          expiresAt: "2026-03-30T00:00:00.000Z",
        },
      ],
    };
    act(() => {
      importAndConfirm(result.current, exportConfig(original));
    });
    const file = result.current.exportJson();
    if (change === "удаление")
      act(() => {
        result.current.removePermission("p1");
      });
    if (change === "членство")
      act(() => {
        importAndConfirm(
          result.current,
          exportConfig({ ...original, users: original.users.map((u) => ({ ...u, groupIds: [] })) }),
        );
      });
    if (change === "срок")
      act(() => {
        result.current.changePermissionPeriod("p1", {
          startsAt: "2026-03-01T00:00:00Z",
          expiresAt: "2026-03-10T00:00:00Z",
        });
      });
    expect(result.current.checkAccess("anna", "ledger")?.granted).toBe(false);
    act(() => {
      importAndConfirm(result.current, file);
    });
    expect(result.current.checkAccess("anna", "ledger")?.granted).toBe(true);
  },
);

it.each(["user", "group"] as const)(
  "повторная выдача %s после отзыва независима и блокирует следующий дубль",
  (type) => {
    const { result } = renderHook(() => useSimulator());
    const subject = { type, id: type === "user" ? "anna" : "accounting" };
    const period = { startsAt: "2026-03-01T00:00:00.000Z", expiresAt: "2026-03-30T00:00:00.000Z" };
    act(() => {
      result.current.grantPermission(subject, "repository", period);
    });
    const first = result.current.config.permissions.at(-1)!;
    act(() => {
      result.current.revokePermission(first.id, "2026-03-06T00:00");
    });
    const revoked = result.current.config.permissions.at(-1)!;
    act(() => {
      expect(result.current.grantPermission(subject, "repository", period).status).toBe("changed");
    });
    const second = result.current.config.permissions.at(-1)!;
    expect(second.issuanceId).not.toBe(first.issuanceId);
    expect(second.revokedAt).toBeUndefined();
    expect(result.current.config.permissions.find(({ id }) => id === first.id)).toEqual(revoked);
    act(() => {
      expect(result.current.grantPermission(subject, "repository", period).status).toBe("exists");
    });
    expect(result.current.checkAccess("anna", "repository")?.sources).toEqual([
      type === "user"
        ? { kind: "direct", permissionId: second.id }
        : { kind: "group", permissionId: second.id, groupId: "accounting" },
    ]);
    const file = result.current.exportJson();
    act(() => {
      result.current.removePermission(first.id);
    });
    act(() => {
      result.current.removePermission(second.id);
    });
    expect(result.current.config.permissions).toEqual(seedConfig.permissions);
    act(() => {
      expect(importAndConfirm(result.current, file)).toEqual({ ok: true, preservedRevocations: 0 });
    });
    expect(result.current.config.permissions).toEqual([
      ...seedConfig.permissions,
      { ...first, revokedAt: new Date("2026-03-06T00:00").toISOString() },
      second,
    ]);
    expect(result.current.checkAccess("anna", "repository")?.sources).toEqual([
      type === "user"
        ? { kind: "direct", permissionId: second.id }
        : { kind: "group", permissionId: second.id, groupId: "accounting" },
    ]);
    act(() => {
      result.current.removePermission(second.id);
    });
    act(() => {
      result.current.removePermission(first.id);
    });
    act(() => {
      result.current.grantPermission(subject, "repository", period);
    });
    const reused = result.current.config.permissions.at(-1)!;
    expect(reused.id).toBe(first.id);
    expect(reused.issuanceId).not.toBe(first.issuanceId);
    expect(reused.revokedAt).toBeUndefined();
    expect(result.current.checkAccess("anna", "repository")?.granted).toBe(true);
  },
);

it("старый экспорт v4 сохраняет идентичность и будущий отзыв после изменения интервала", () => {
  const { result } = renderHook(() => useSimulator());
  const period = {
    startsAt: new Date("2026-03-01T10:00").toISOString(),
    expiresAt: new Date("2026-03-30T18:00").toISOString(),
  };
  const changedPeriod = {
    startsAt: new Date("2026-03-02T10:00").toISOString(),
    expiresAt: new Date("2026-03-20T18:00").toISOString(),
  };
  const revokedAt = new Date("2026-03-10T14:00").toISOString();
  act(() => {
    result.current.setEvaluationTime("2026-03-05T11:00");
  });
  act(() => {
    expect(
      result.current.grantPermission({ type: "user", id: "anna" }, "repository", period).status,
    ).toBe("changed");
  });
  const issued = result.current.config.permissions.at(-1)!;
  const file = result.current.exportJson();
  expect(JSON.parse(file)).toMatchObject({ version: 4 });
  act(() => {
    expect(result.current.revokePermission(issued.id, "2026-03-10T14:00").status).toBe("changed");
  });
  act(() => {
    expect(result.current.changePermissionPeriod(issued.id, changedPeriod).status).toBe("changed");
  });
  expect(result.current.config.permissions.at(-1)).toEqual({
    ...issued,
    ...changedPeriod,
    revokedAt,
  });
  act(() => {
    expect(importAndConfirm(result.current, file)).toEqual({ ok: true, preservedRevocations: 1 });
  });
  expect(result.current.config.permissions).toEqual([
    ...seedConfig.permissions,
    { ...issued, revokedAt },
  ]);
  act(() => {
    result.current.setEvaluationTime("2026-03-10T13:59");
  });
  expect(result.current.checkAccess("anna", "repository")?.sources).toEqual([
    { kind: "direct", permissionId: issued.id },
  ]);
  act(() => {
    result.current.setEvaluationTime("2026-03-10T14:00");
  });
  expect(result.current.checkAccess("anna", "repository")).toMatchObject({
    granted: false,
    sources: [],
  });
});

it("узнаёт старый v3 после отзыва и перезагрузки, игнорируя чужую память в файле", () => {
  const old = JSON.stringify({
    version: 3,
    ...seedConfig,
    permissions: [
      {
        id: "old",
        subject: { type: "user", id: "anna" },
        serviceId: "repository",
        startsAt: "2026-03-01T03:00:00+03:00",
        expiresAt: "2026-03-30T00:00:00Z",
      },
    ],
  });
  localStorage.setItem(STORAGE_KEY, old);
  const first = renderHook(() => useSimulator());
  act(() => {
    first.result.current.revokePermission("old", "2026-03-06T00:00");
  });
  act(() => {
    first.result.current.removePermission("old");
  });
  first.unmount();
  const { result } = renderHook(() => useSimulator());
  act(() => {
    expect(importAndConfirm(result.current, old)).toEqual({ ok: true, preservedRevocations: 1 });
  });
  expect(result.current.checkAccess("anna", "repository")?.granted).toBe(false);
  const v4 = JSON.parse(result.current.exportJson());
  v4.permissions[0].issuanceId = "new:independent";
  delete v4.permissions[0].revokedAt;
  v4.revocations = [{ issuanceId: "new:independent", revokedAt: "2026-03-01T00:00:00Z" }];
  act(() => {
    expect(importAndConfirm(result.current, JSON.stringify(v4))).toEqual({
      ok: true,
      preservedRevocations: 0,
    });
  });
  expect(result.current.checkAccess("anna", "repository")?.granted).toBe(true);
});

it("заменяет конфигурацию и память отзывов одной записью только при подтверждении", () => {
  localStorage.setItem(STORAGE_KEY, exportConfig(seedConfig));
  const { result, unmount } = renderHook(useSimulator);
  const before = result.current.exportJson();
  const saved = { ...localStorage };
  const candidate = {
    ...seedConfig,
    permissions: [
      {
        ...seedConfig.permissions[2],
        startsAt: "2026-03-01T00:00:00.000Z",
        expiresAt: "2026-03-30T00:00:00.000Z",
        revokedAt: "2026-03-05T00:00:00.000Z",
      },
    ],
  };
  const file = exportConfig(candidate);
  const write = vi.spyOn(Storage.prototype, "setItem");
  try {
    let id = 0;
    act(() => {
      id = result.current.beginImport();
      result.current.finishImport(id, file);
    });
    expect(result.current.importState).toMatchObject({ status: "preview", id });
    expect(result.current.exportJson()).toBe(before);
    expect({ ...localStorage }).toEqual(saved);
    expect(write).not.toHaveBeenCalled();
    act(() => {
      result.current.confirmImport(id);
      result.current.confirmImport(id);
    });
    expect(write).toHaveBeenCalledTimes(1);
    expect(result.current.importState).toEqual({ status: "success", preservedRevocations: 0 });
    expect(result.current.config).toEqual(candidate);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({
      config: candidate,
      revocations: [
        {
          issuanceId: candidate.permissions[0].issuanceId,
          revokedAt: "2026-03-05T00:00:00.000Z",
        },
      ],
    });
    unmount();
    expect(renderHook(useSimulator).result.current.exportJson()).toBe(result.current.exportJson());
  } finally {
    write.mockRestore();
  }
});

it("сбрасывает подготовку после размонтирования без записи через старое подтверждение", () => {
  const { result, unmount } = renderHook(useSimulator);
  localStorage.setItem(STORAGE_KEY, result.current.exportJson());
  const saved = { ...localStorage };
  const old = result.current;
  let id = 0;
  act(() => {
    id = old.beginImport();
    old.finishImport(id, exportConfig({ ...seedConfig, permissions: [] }));
  });
  expect(result.current.importState.status).toBe("preview");
  unmount();
  old.confirmImport(id);
  expect({ ...localStorage }).toEqual(saved);
  expect(renderHook(useSimulator).result.current.importState).toEqual({ status: "idle" });
});

const importPeriod = {
  startsAt: "2026-03-01T00:00:00.000Z",
  expiresAt: "2026-03-30T00:00:00.000Z",
};
const timedConfig = {
  ...seedConfig,
  permissions: [
    { ...seedConfig.permissions[0], ...importPeriod },
    ...seedConfig.permissions.slice(1),
  ],
};

it.each([
  {
    operation: "выдача",
    edit: (simulator: Simulator) => simulator.grantPermission({ type: "user", id: "anna" }, "mail"),
    expected: [
      ...timedConfig.permissions,
      expect.objectContaining({ id: "p6", serviceId: "mail" }),
    ],
  },
  {
    operation: "удаление",
    edit: (simulator: Simulator) => simulator.removePermission("p1"),
    expected: timedConfig.permissions.slice(1),
  },
  {
    operation: "отзыв",
    edit: (simulator: Simulator) => simulator.revokePermission("p1", "2026-03-10T12:00"),
    expected: [
      { ...timedConfig.permissions[0], revokedAt: new Date("2026-03-10T12:00").toISOString() },
      ...timedConfig.permissions.slice(1),
    ],
  },
  {
    operation: "смена срока",
    edit: (simulator: Simulator) =>
      simulator.changePermissionPeriod("p1", {
        ...importPeriod,
        expiresAt: "2026-03-31T00:00:00.000Z",
      }),
    expected: [
      { ...timedConfig.permissions[0], expiresAt: "2026-03-31T00:00:00.000Z" },
      ...timedConfig.permissions.slice(1),
    ],
  },
])("сохраняет правку и закрывает устаревший предпросмотр: $operation", ({ edit, expected }) => {
  localStorage.setItem(STORAGE_KEY, exportConfig(timedConfig));
  const { result } = renderHook(useSimulator);
  const candidate = exportConfig({ ...timedConfig, permissions: [] });
  let id = 0;
  act(() => {
    id = result.current.beginImport();
    result.current.finishImport(id, candidate);
  });
  expect(result.current.importState.status).toBe("preview");
  const oldConfirm = result.current.confirmImport;
  act(() => {
    edit(result.current);
  });
  expect(result.current.config.permissions).toEqual(expected);
  const saved = { ...localStorage };
  expect(JSON.parse(saved[STORAGE_KEY]).config.permissions).toEqual(expected);
  expect(result.current.importState).toEqual({ status: "invalidated" });
  act(() => oldConfirm(id));
  expect(result.current.config.permissions).toEqual(expected);
  expect({ ...localStorage }).toEqual(saved);
});

it("старое подтверждение до следующего рендера не перезаписывает правку", () => {
  const { result } = renderHook(useSimulator);
  const old = result.current;
  act(() => {
    const id = old.beginImport();
    old.finishImport(id, exportConfig({ ...seedConfig, permissions: [] }));
    old.removePermission("p3");
    old.confirmImport(id);
  });
  expect(result.current.importState).toEqual({ status: "invalidated" });
  const permissions = seedConfig.permissions.filter(({ id }) => id !== "p3");
  expect(result.current.config.permissions).toEqual(permissions);
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).config.permissions).toEqual(permissions);
});

it.each(["применённого", "отменённого"])(
  "игнорирует поздние операции для %s кандидата при новом предпросмотре",
  (previous) => {
    const { result } = renderHook(useSimulator);
    const old = result.current;
    const candidate = { ...seedConfig, permissions: [seedConfig.permissions[0]] };
    let newId = 0;
    act(() => {
      const id = old.beginImport();
      old.finishImport(id, exportConfig(candidate));
      if (previous === "применённого") old.confirmImport(id);
      else old.cancelImport(id);

      const saved = { ...localStorage };
      newId = old.beginImport();
      old.finishImport(newId, exportConfig({ ...seedConfig, permissions: [] }));
      old.confirmImport(id);
      old.cancelImport(id);
      old.finishImport(id, "битый файл");
      old.failImport(id);
      expect({ ...localStorage }).toEqual(saved);
    });
    expect(result.current.importState).toMatchObject({ status: "preview", id: newId });
    expect(result.current.config).toEqual(previous === "применённого" ? candidate : seedConfig);
    act(() => result.current.confirmImport(newId));
    expect(result.current.config.permissions).toEqual([]);
    expect(result.current.importState.status).toBe("success");
  },
);

it("оставляет предпросмотр при расчётах и операциях без правки, а повторный выбор учитывает отзыв и удаление", () => {
  localStorage.setItem(STORAGE_KEY, exportConfig(timedConfig));
  const { result } = renderHook(useSimulator);
  const before = result.current.exportJson();
  const saved = { ...localStorage };
  const file = exportConfig({ ...timedConfig, permissions: timedConfig.permissions.slice(0, -1) });
  let id = 0;
  act(() => {
    id = result.current.beginImport();
    result.current.finishImport(id, file);
  });
  const preview = result.current.importState;
  expect(preview).toMatchObject({
    status: "preview",
    changes: { permissions: [{ kind: "removed", before: { id: "p5" } }] },
  });
  act(() => result.current.setEvaluationTime("2026-03-20T12:00"));
  expect(result.current.checkAccess("anna", "ledger")?.sources).toEqual([
    { kind: "direct", permissionId: "p1" },
    { kind: "group", permissionId: "p2", groupId: "accounting" },
  ]);
  expect(result.current.checkAccess("boris", "mail")?.sources).toEqual([
    { kind: "group", permissionId: "p5", groupId: "support" },
  ]);
  act(() => {
    const current = result.current;
    expect(
      current.grantPermission({ type: "user", id: "anna" }, "ledger", importPeriod).status,
    ).toBe("exists");
    expect(current.changePermissionPeriod("p1", importPeriod).status).toBe("unchanged");
    expect(current.revokePermission("p2", "2026-03-10T12:00").status).toBe("invalid");
    current.removePermission("missing");
  });
  expect(result.current.importState).toBe(preview);
  expect(result.current.exportJson()).toBe(before);
  expect({ ...localStorage }).toEqual(saved);

  act(() => {
    result.current.revokePermission("p1", "2026-03-10T12:00");
    result.current.removePermission("p5");
    result.current.confirmImport(id);
  });
  expect(result.current.importState.status).toBe("invalidated");
  const revokedAt = new Date("2026-03-10T12:00").toISOString();
  act(() => {
    id = result.current.beginImport();
    result.current.finishImport(id, file);
  });
  expect(result.current.importState).toMatchObject({
    status: "preview",
    changes: {
      permissions: [
        {
          kind: "kept",
          after: { id: "p1", revokedAt },
          fields: [],
          preservedRevocation: revokedAt,
        },
      ],
    },
  });
  act(() => result.current.confirmImport(id));
  expect(result.current.checkAccess("anna", "ledger")?.sources).toEqual([
    { kind: "group", permissionId: "p2", groupId: "accounting" },
  ]);
  expect(result.current.checkAccess("boris", "mail")?.granted).toBe(false);
});

it("отмена лишает тот же идентификатор возможности применить кандидат или записать отзыв", () => {
  localStorage.setItem(STORAGE_KEY, exportConfig(timedConfig));
  const { result } = renderHook(useSimulator);
  const before = result.current.exportJson();
  const saved = { ...localStorage };
  const file = exportConfig({
    ...timedConfig,
    permissions: [
      { ...timedConfig.permissions[0], ...importPeriod, revokedAt: importPeriod.startsAt },
    ],
  });
  const write = vi.spyOn(Storage.prototype, "setItem");
  try {
    const simulator = result.current;
    act(() => {
      const id = simulator.beginImport();
      simulator.finishImport(id, file);
      simulator.cancelImport(id);
      simulator.confirmImport(id);
    });
    expect(result.current.importState).toEqual({ status: "idle" });
    expect(result.current.exportJson()).toBe(before);
    expect({ ...localStorage }).toEqual(saved);
    expect(write).not.toHaveBeenCalled();
  } finally {
    write.mockRestore();
  }
});
