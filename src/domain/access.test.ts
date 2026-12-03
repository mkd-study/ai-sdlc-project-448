import { describe, expect, it } from "vitest";
import { calculateAccess, permissionStatus } from "./access";
import type { Config } from "./model";

const config: Config = {
  users: [
    { id: "anna", name: "Анна Белова", groupIds: ["accounting", "support"] },
    { id: "boris", name: "Борис Каримов", groupIds: ["support"] },
    { id: "vera", name: "Вера Лисицына", groupIds: [] },
  ],
  groups: [
    { id: "accounting", name: "Бухгалтерия" },
    { id: "support", name: "Поддержка" },
  ],
  services: [
    { id: "ledger", name: "Учёт" },
    { id: "mail", name: "Почта" },
  ],
  permissions: [
    { id: "p1", subject: { type: "user", id: "boris" }, serviceId: "ledger" },
    { id: "p2", subject: { type: "group", id: "accounting" }, serviceId: "ledger" },
    { id: "p3", subject: { type: "group", id: "support" }, serviceId: "mail" },
    { id: "p4", subject: { type: "user", id: "anna" }, serviceId: "mail" },
  ],
};

const at = new Date("2026-10-06T12:00:00Z");

describe("calculateAccess", () => {
  it("отзыв сохраняет независимые источники и порядок, а возврат в прошлое восстанавливает источник", () => {
    const period = { startsAt: "2026-03-01T00:00:00Z", expiresAt: "2026-03-15T00:00:00Z" };
    const timed: Config = {
      ...config,
      permissions: [
        { id: "g", subject: { type: "group", id: "support" }, serviceId: "mail", ...period },
        { id: "d1", subject: { type: "user", id: "anna" }, serviceId: "mail", ...period },
        {
          id: "d2",
          subject: { type: "user", id: "anna" },
          serviceId: "mail",
          ...period,
          expiresAt: "2026-03-16T00:00:00Z",
        },
        { id: "permanent", subject: { type: "user", id: "anna" }, serviceId: "mail" },
      ],
    };
    const query = { userId: "anna", serviceId: "mail", at: new Date("2026-03-06T00:00:00Z") };
    const expected = [
      { kind: "direct", permissionId: "d1" },
      { kind: "direct", permissionId: "d2" },
      { kind: "direct", permissionId: "permanent" },
      { kind: "group", permissionId: "g", groupId: "support" },
    ];
    for (const revokedId of ["d1", "g"]) {
      const revoked: Config = {
        ...timed,
        permissions: timed.permissions.map((permission) =>
          permission.id === revokedId && permission.startsAt !== undefined
            ? { ...permission, revokedAt: "2026-03-06T00:00:00Z" }
            : permission,
        ),
      };
      const before = structuredClone(revoked);
      expect(calculateAccess(revoked, query)).toEqual({
        granted: true,
        sources: expected.filter(({ permissionId }) => permissionId !== revokedId),
      });
      expect(calculateAccess(revoked, query)).toEqual(calculateAccess(revoked, query));
      expect(
        calculateAccess(revoked, { ...query, at: new Date("2026-03-05T23:59:59Z") }).sources,
      ).toEqual(expected);
      expect(revoked).toEqual(before);
      expect(query.at.toISOString()).toBe("2026-03-06T00:00:00.000Z");
      const onlyRevoked = {
        ...revoked,
        permissions: revoked.permissions.filter(({ id }) => id === revokedId),
      };
      expect(calculateAccess(onlyRevoked, query)).toEqual({ granted: false, sources: [] });
    }
  });

  it.each([
    ["2026-02-28T00:00:00Z", false, false, "revoked"],
    ["2026-03-01T09:00:00Z", false, false, "revoked"],
    ["2026-03-15T09:00:00Z", true, false, "revoked"],
    ["2026-03-20T00:00:00Z", true, false, "expired"],
  ] as const)("отзыв %s не расширяет исходный интервал", (revokedAt, inside, end, status) => {
    const permission = {
      ...config.permissions[0],
      startsAt: "2026-03-01T09:00:00Z",
      expiresAt: "2026-03-15T09:00:00Z",
      revokedAt,
    };
    const timed = { ...config, permissions: [permission] };
    for (const [instant, granted] of [
      ["2026-02-27T00:00:00Z", false],
      ["2026-03-01T09:00:00Z", inside],
      ["2026-03-10T00:00:00Z", inside],
      ["2026-03-15T09:00:00Z", end],
      ["2026-03-21T00:00:00Z", false],
    ] as const) {
      expect(
        calculateAccess(timed, { userId: "boris", serviceId: "ledger", at: new Date(instant) })
          .granted,
      ).toBe(granted);
    }
    expect(permissionStatus(permission, new Date("2026-03-15T09:00:00Z"))).toBe(status);
  });

  it("прекращает действие ровно в момент отзыва, сохраняя прежний интервал", () => {
    const permission = {
      ...config.permissions[0],
      startsAt: "2026-03-01T09:00:00Z",
      expiresAt: "2026-03-15T09:00:00Z",
      revokedAt: "2026-03-06T00:00:00Z",
    };
    const timed = { ...config, permissions: [permission] };
    for (const [instant, granted, status] of [
      ["2026-03-05T23:59:59.999Z", true, "active"],
      ["2026-03-06T00:00:00Z", false, "revoked"],
      ["2026-03-20T00:00:00Z", false, "revoked"],
    ] as const) {
      const query = { userId: "boris", serviceId: "ledger", at: new Date(instant) };
      expect(calculateAccess(timed, query)).toEqual({
        granted,
        sources: granted ? [{ kind: "direct", permissionId: "p1" }] : [],
      });
      expect(permissionStatus(permission, query.at)).toBe(status);
    }
    expect(permission.expiresAt).toBe("2026-03-15T09:00:00Z");
  });

  it("повторяет расчёт без изменения конфигурации и запроса с моментом времени", () => {
    const timed: Config = {
      ...structuredClone(config),
      permissions: [
        {
          id: "g",
          subject: { type: "group", id: "support" },
          serviceId: "mail",
          startsAt: "2026-03-01T09:00:00Z",
          expiresAt: "2026-03-15T09:00:00Z",
        },
        { id: "d", subject: { type: "user", id: "anna" }, serviceId: "mail" },
      ],
    };
    const query = {
      userId: "anna",
      serviceId: "mail",
      at: new Date("2026-03-10T12:34:56.789Z"),
    };
    const configBefore = structuredClone(timed);
    const queryBefore = structuredClone(query);

    const first = calculateAccess(timed, query);
    expect(timed).toEqual(configBefore);
    expect(query).toEqual(queryBefore);
    expect(first).toEqual({
      granted: true,
      sources: [
        { kind: "direct", permissionId: "d" },
        { kind: "group", permissionId: "g", groupId: "support" },
      ],
    });
    const firstBefore = structuredClone(first);
    const second = calculateAccess(timed, query);
    expect(second).toEqual(firstBefore);
    expect(first).toEqual(firstBefore);
    expect(timed).toEqual(configBefore);
    expect(query).toEqual(queryBefore);
    expect(query.at.toISOString()).toBe("2026-03-10T12:34:56.789Z");
  });

  it("сохраняет порядок нескольких разрешений внутри прямых и групповых источников", () => {
    const period = { startsAt: "2026-03-01T09:00:00Z", expiresAt: "2026-03-15T09:00:00Z" };
    const timed: Config = {
      ...config,
      permissions: [
        { id: "g2", subject: { type: "group", id: "support" }, serviceId: "mail", ...period },
        { id: "d2", subject: { type: "user", id: "anna" }, serviceId: "mail", ...period },
        { id: "g1", subject: { type: "group", id: "accounting" }, serviceId: "mail" },
        { id: "d1", subject: { type: "user", id: "anna" }, serviceId: "mail" },
      ],
    };

    expect(
      calculateAccess(timed, {
        userId: "anna",
        serviceId: "mail",
        at: new Date("2026-03-10T12:00:00Z"),
      }),
    ).toEqual({
      granted: true,
      sources: [
        { kind: "direct", permissionId: "d2" },
        { kind: "direct", permissionId: "d1" },
        { kind: "group", permissionId: "g2", groupId: "support" },
        { kind: "group", permissionId: "g1", groupId: "accounting" },
      ],
    });
  });

  it("на стыке договоров сохраняет новый и независимый постоянный источники", () => {
    const timed: Config = {
      ...config,
      permissions: [
        {
          id: "old",
          subject: { type: "group", id: "support" },
          serviceId: "mail",
          startsAt: "2026-03-01T00:00:00Z",
          expiresAt: "2026-03-15T00:00:00Z",
        },
        {
          id: "next",
          subject: { type: "group", id: "support" },
          serviceId: "mail",
          startsAt: "2026-03-15T00:00:00Z",
          expiresAt: "2026-03-29T00:00:00Z",
        },
        { id: "permanent", subject: { type: "user", id: "anna" }, serviceId: "mail" },
      ],
    };
    const query = { userId: "anna", serviceId: "mail", at: new Date("2026-03-15T00:00:00Z") };
    expect(calculateAccess(timed, query).sources).toEqual([
      { kind: "direct", permissionId: "permanent" },
      { kind: "group", permissionId: "next", groupId: "support" },
    ]);
    expect(
      calculateAccess({ ...timed, users: [{ id: "anna", name: "Анна", groupIds: [] }] }, query),
    ).toEqual({ granted: true, sources: [{ kind: "direct", permissionId: "permanent" }] });
    expect(permissionStatus({}, query.at)).toBe("permanent");
  });
  it.each([
    ["2026-03-01T08:59:59.999Z", false, "scheduled"],
    ["2026-03-01T09:00:00.000Z", true, "active"],
    ["2026-03-15T08:59:59.999Z", true, "active"],
    ["2026-03-15T09:00:00.000Z", false, "expired"],
    ["2026-03-15T09:01:00.000Z", false, "expired"],
  ])("учитывает личный и групповой сроки на %s", (moment, granted, status) => {
    const period = { startsAt: "2026-03-01T09:00:00.000Z", expiresAt: "2026-03-15T09:00:00.000Z" };
    const timed: Config = {
      ...config,
      permissions: [
        { id: "g", subject: { type: "group", id: "support" }, serviceId: "mail", ...period },
        { id: "d", subject: { type: "user", id: "anna" }, serviceId: "mail", ...period },
      ],
    };
    const before = structuredClone(timed);
    const query = { userId: "anna", serviceId: "mail", at: new Date(moment) };
    expect(calculateAccess(timed, query)).toEqual({
      granted,
      sources: granted
        ? [
            { kind: "direct", permissionId: "d" },
            { kind: "group", permissionId: "g", groupId: "support" },
          ]
        : [],
    });
    expect(permissionStatus(period, query.at)).toBe(status);
    expect(timed).toEqual(before);
  });
  it("даёт доступ по прямому разрешению", () => {
    const result = calculateAccess(config, { userId: "boris", serviceId: "ledger", at });

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([{ kind: "direct", permissionId: "p1" }]);
  });

  it("даёт доступ по разрешению группы", () => {
    const result = calculateAccess(config, { userId: "boris", serviceId: "mail", at });

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([{ kind: "group", permissionId: "p3", groupId: "support" }]);
  });

  it("называет прямой и групповой источники вместе", () => {
    const result = calculateAccess(config, { userId: "anna", serviceId: "mail", at });

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([
      { kind: "direct", permissionId: "p4" },
      { kind: "group", permissionId: "p3", groupId: "support" },
    ]);
  });

  it("называет источники нескольких групп", () => {
    const result = calculateAccess(config, { userId: "anna", serviceId: "ledger", at });

    expect(result.sources).toEqual([{ kind: "group", permissionId: "p2", groupId: "accounting" }]);
  });

  it("не даёт доступ без разрешений", () => {
    const result = calculateAccess(config, { userId: "vera", serviceId: "ledger", at });

    expect(result).toEqual({ granted: false, sources: [] });
  });

  it("не берёт разрешения чужих групп и других сервисов", () => {
    const result = calculateAccess(config, { userId: "boris", serviceId: "unknown", at });

    expect(result.granted).toBe(false);
  });

  it("принимает момент расчёта параметром и даёт тот же ответ в любое время", () => {
    const early = calculateAccess(config, {
      userId: "boris",
      serviceId: "ledger",
      at: new Date("2020-01-01T00:00:00Z"),
    });
    const late = calculateAccess(config, {
      userId: "boris",
      serviceId: "ledger",
      at: new Date("2040-01-01T00:00:00Z"),
    });

    expect(early).toEqual(late);
  });
});
