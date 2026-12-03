import { describe, expect, it } from "vitest";
import { calculateAccess } from "../domain/access";
import { addPermission, removePermission, updatePermissionPeriod } from "./permissions";
import { seedConfig } from "./seed";

const accessOf = (config: typeof seedConfig, userId: string, serviceId: string) =>
  calculateAccess(config, { userId, serviceId, at: new Date("2026-01-01T00:00:00Z") });

describe("изменение срока разрешения", () => {
  it("меняет только срок выбранной записи и позволяет вернуть бессрочность", () => {
    const period = { startsAt: "2026-03-01T09:00:00.000Z", expiresAt: "2026-03-15T09:00:00.000Z" };
    const result = updatePermissionPeriod(seedConfig, "p1", period);
    expect(result).toEqual({
      status: "changed",
      config: {
        ...seedConfig,
        permissions: seedConfig.permissions.map((p) => (p.id === "p1" ? { ...p, ...period } : p)),
      },
    });
    expect(updatePermissionPeriod(result.config, "p1", period)).toEqual({
      status: "unchanged",
      config: result.config,
    });
    const extended = updatePermissionPeriod(result.config, "p1", {
      ...period,
      expiresAt: "2026-03-20T09:00:00.000Z",
    });
    expect(extended.config.permissions[0]).toEqual({
      ...seedConfig.permissions[0],
      ...period,
      expiresAt: "2026-03-20T09:00:00.000Z",
    });
    expect(updatePermissionPeriod(extended.config, "p1", {})).toEqual({
      status: "changed",
      config: seedConfig,
    });
    expect(updatePermissionPeriod(seedConfig, "missing", period)).toEqual({
      status: "missing",
      config: seedConfig,
    });
    expect(
      updatePermissionPeriod(seedConfig, "p1", { ...period, expiresAt: period.startsAt }),
    ).toMatchObject({ status: "invalid", config: seedConfig });
    const duplicate = addPermission(
      seedConfig,
      { type: "user", id: "anna" },
      "ledger",
      period,
    ).config;
    expect(updatePermissionPeriod(duplicate, "p1", period)).toEqual({
      status: "exists",
      config: duplicate,
    });
  });
});

describe("добавление разрешения", () => {
  it("выдаёт временное рядом с постоянным и отклоняет только точный повтор", () => {
    const period = { startsAt: "2026-03-01T09:00:00Z", expiresAt: "2026-03-15T09:00:00Z" };
    const result = addPermission(seedConfig, { type: "user", id: "anna" }, "ledger", period);
    expect(result.status).toBe("changed");
    expect(result.config.permissions).toHaveLength(seedConfig.permissions.length + 1);
    expect(result.config.permissions.slice(0, -1)).toEqual(seedConfig.permissions);
    expect(result.config.users).toEqual(seedConfig.users);
    expect(result.config.groups).toEqual(seedConfig.groups);
    expect(result.config.services).toEqual(seedConfig.services);
    expect(
      addPermission(result.config, { type: "user", id: "anna" }, "ledger", period),
    ).toMatchObject({ status: "exists", config: result.config });
    const overlapping = addPermission(result.config, { type: "user", id: "anna" }, "ledger", {
      ...period,
      startsAt: "2026-03-02T09:00:00Z",
    });
    expect(overlapping.status).toBe("changed");
    expect(overlapping.config.permissions).toHaveLength(seedConfig.permissions.length + 2);
    expect(
      addPermission(seedConfig, { type: "user", id: "anna" }, "ledger", {
        ...period,
        expiresAt: period.startsAt,
      }),
    ).toMatchObject({ status: "invalid", config: seedConfig });
  });
  it("добавляет постоянное разрешение пользователю и не трогает остальные", () => {
    const next = addPermission(seedConfig, { type: "user", id: "vera" }, "ledger").config;

    expect(next.permissions).toHaveLength(seedConfig.permissions.length + 1);
    expect(next.permissions.slice(0, seedConfig.permissions.length)).toEqual(
      seedConfig.permissions,
    );
    expect(accessOf(next, "vera", "ledger").granted).toBe(true);
  });

  it("добавляет разрешение группе, и доступ получают её участники", () => {
    const next = addPermission(seedConfig, { type: "group", id: "support" }, "ledger").config;

    expect(accessOf(next, "boris", "ledger").granted).toBe(true);
    expect(accessOf(next, "vera", "ledger").granted).toBe(false);
  });

  it("не создаёт дубль уже выданного разрешения", () => {
    const next = addPermission(seedConfig, { type: "user", id: "anna" }, "ledger").config;

    expect(next).toEqual(seedConfig);
  });

  it("не мутирует исходную конфигурацию и выдаёт уникальные идентификаторы", () => {
    const before = structuredClone(seedConfig);
    const first = addPermission(seedConfig, { type: "user", id: "vera" }, "ledger").config;
    const second = addPermission(first, { type: "user", id: "vera" }, "mail").config;

    expect(seedConfig).toEqual(before);
    const ids = second.permissions.map((permission) => permission.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("отзыв разрешения", () => {
  it("убирает только выбранное разрешение", () => {
    const next = removePermission(seedConfig, "p1");

    expect(next.permissions.map((permission) => permission.id)).toEqual(["p2", "p3", "p4", "p5"]);
  });

  it("сохраняет независимый источник доступа того же сотрудника", () => {
    const next = removePermission(seedConfig, "p1");
    const result = accessOf(next, "anna", "ledger");

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([{ kind: "group", permissionId: "p2", groupId: "accounting" }]);
  });

  it("закрывает доступ, когда источник был единственным", () => {
    const next = removePermission(seedConfig, "p3");

    expect(accessOf(next, "boris", "repository").granted).toBe(false);
  });

  it("не меняет конфигурацию при неизвестном идентификаторе", () => {
    expect(removePermission(seedConfig, "missing")).toEqual(seedConfig);
  });
});
