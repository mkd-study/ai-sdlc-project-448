import { describe, expect, it } from "vitest";
import { calculateAccess } from "../domain/access";
import {
  addPermission,
  removePermission,
  revokePermission,
  updatePermissionPeriod,
} from "./permissions";
import { seedConfig } from "./seed";

const accessOf = (config: typeof seedConfig, userId: string, serviceId: string) =>
  calculateAccess(config, { userId, serviceId, at: new Date("2026-01-01T00:00:00Z") });

describe("изменение срока разрешения", () => {
  it.each([
    { startsAt: "2026-03-01T00:00:00.000Z", expiresAt: "2026-03-05T00:00:00.000Z" },
    { startsAt: "2026-03-07T00:00:00.000Z", expiresAt: "2026-03-20T00:00:00.000Z" },
  ])(
    "сохраняет точный отзыв при изменении срока на %j и блокирует позднее сохранение",
    (period) => {
      const permission = {
        ...seedConfig.permissions[0],
        startsAt: "2026-03-01T00:00:00Z",
        expiresAt: "2026-03-15T00:00:00Z",
        revokedAt: "2026-03-06T00:00:12.345Z",
      };
      const config = {
        ...seedConfig,
        permissions: [permission, ...seedConfig.permissions.slice(1)],
      };
      const before = new Date("2026-03-06T00:00:12.344Z");
      expect(updatePermissionPeriod(config, "p1", period, before)).toEqual({
        status: "changed",
        config: {
          ...config,
          permissions: [{ ...permission, ...period }, ...config.permissions.slice(1)],
        },
      });
      for (const at of [
        new Date(permission.revokedAt),
        new Date("2026-03-20T00:00:00Z"),
        null,
        new Date("ошибка"),
      ]) {
        expect(updatePermissionPeriod(config, "p1", period, at)).toMatchObject({
          status: "invalid",
          config,
        });
      }
      expect(updatePermissionPeriod(config, "p1", {}, before)).toMatchObject({
        status: "invalid",
        config,
      });
      expect(
        addPermission(config, permission.subject, permission.serviceId, permission),
      ).toMatchObject({ status: "exists", config });
    },
  );
  it("меняет только срок выбранной записи и позволяет вернуть бессрочность", () => {
    const update = (
      config: typeof seedConfig,
      id: string,
      period: Parameters<typeof updatePermissionPeriod>[2],
    ) => updatePermissionPeriod(config, id, period, new Date("2026-03-01T00:00:00Z"));
    const period = { startsAt: "2026-03-01T09:00:00.000Z", expiresAt: "2026-03-15T09:00:00.000Z" };
    const result = update(seedConfig, "p1", period);
    expect(result).toEqual({
      status: "changed",
      config: {
        ...seedConfig,
        permissions: seedConfig.permissions.map((p) => (p.id === "p1" ? { ...p, ...period } : p)),
      },
    });
    expect(update(result.config, "p1", period)).toEqual({
      status: "unchanged",
      config: result.config,
    });
    const extended = update(result.config, "p1", {
      ...period,
      expiresAt: "2026-03-20T09:00:00.000Z",
    });
    expect(extended.config.permissions[0]).toEqual({
      ...seedConfig.permissions[0],
      ...period,
      expiresAt: "2026-03-20T09:00:00.000Z",
    });
    expect(update(extended.config, "p1", {})).toEqual({
      status: "changed",
      config: seedConfig,
    });
    expect(update(seedConfig, "missing", period)).toEqual({
      status: "missing",
      config: seedConfig,
    });
    expect(update(seedConfig, "p1", { ...period, expiresAt: period.startsAt })).toMatchObject({
      status: "invalid",
      config: seedConfig,
    });
    const duplicate = addPermission(
      seedConfig,
      { type: "user", id: "anna" },
      "ledger",
      period,
    ).config;
    expect(update(duplicate, "p1", period)).toEqual({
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

describe("удаление разрешения", () => {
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

describe("досрочный отзыв разрешения", () => {
  it("отклоняет повторный, постоянный, неизвестный и некорректный отзыв без изменений", () => {
    const config = {
      ...seedConfig,
      permissions: [
        {
          ...seedConfig.permissions[0],
          startsAt: "2026-03-01T00:00:00Z",
          expiresAt: "2026-03-15T00:00:00Z",
        },
        ...seedConfig.permissions.slice(1),
      ],
    };
    const before = structuredClone(config);
    expect(revokePermission(config, "missing", "2026-03-06T00:00:00Z")).toEqual({
      status: "missing",
      config,
    });
    expect(revokePermission(config, "p2", "2026-03-06T00:00:00Z")).toMatchObject({
      status: "invalid",
      config,
    });
    expect(revokePermission(config, "p1", "2026-02-30T00:00:00Z")).toMatchObject({
      status: "invalid",
      config,
    });
    const revoked = revokePermission(config, "p1", "2026-03-06T00:00:00Z").config;
    expect(revokePermission(revoked, "p1", "2026-03-07T00:00:00Z")).toMatchObject({
      status: "invalid",
      config: revoked,
    });
    expect(config).toEqual(before);
  });
  it("сохраняет выбранную запись и её срок, меняя только момент отзыва", () => {
    const permission = {
      ...seedConfig.permissions[0],
      startsAt: "2026-03-01T00:00:00.000Z",
      expiresAt: "2026-03-15T00:00:00.000Z",
    };
    const config = { ...seedConfig, permissions: [permission, ...seedConfig.permissions.slice(1)] };
    const before = structuredClone(config);
    const result = revokePermission(config, "p1", "2026-03-06T03:00:12.345+03:00");
    expect(result).toEqual({
      status: "changed",
      config: {
        ...config,
        permissions: [
          { ...permission, revokedAt: "2026-03-06T00:00:12.345Z" },
          ...config.permissions.slice(1),
        ],
      },
    });
    expect(config).toEqual(before);
  });
});
