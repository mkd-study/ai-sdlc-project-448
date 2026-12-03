import { describe, expect, it } from "vitest";
import { parseConfigFile as parseV1 } from "./__fixtures__/config-v1/app/config-file";
import { parseConfigFile as parseV2 } from "./__fixtures__/config-v2/app/config-file";
import { CONFIG_VERSION, exportConfig, parseConfigFile } from "./config-file";
import { seedConfig } from "./seed";

const parseWith = (change: (file: Record<string, any>) => void) => {
  const file = JSON.parse(exportConfig(seedConfig));
  change(file);
  return parseConfigFile(JSON.stringify(file));
};

const errorsOf = (result: ReturnType<typeof parseConfigFile>) => (result.ok ? [] : result.errors);

describe("экспорт и импорт конфигурации", () => {
  it.each([
    { version: 1, parse: parseV1 },
    { version: 2, parse: parseV2 },
  ])("прежний парсер v$version отвергает экспорт v3 целиком", ({ version, parse }) => {
    expect(parse(JSON.stringify({ version, ...seedConfig }))).toEqual({
      ok: true,
      config: seedConfig,
    });
    const config = {
      ...seedConfig,
      permissions: [
        {
          ...seedConfig.permissions[0],
          startsAt: "2026-03-01T09:00:00.000Z",
          expiresAt: "2026-03-15T09:00:00.000Z",
          revokedAt: "2026-03-06T09:00:00.000Z",
        },
      ],
    };
    expect(parse(exportConfig(config))).toEqual({
      ok: false,
      errors: [`Версия формата 3 новее поддерживаемой ${version}`],
    });
  });
  it("читает отзыв v3 со смещением и переносит его без потери точности", () => {
    const result = parseWith((file) => {
      file.version = 3;
      Object.assign(file.permissions[0], {
        startsAt: "2026-03-01T09:00:00Z",
        expiresAt: "2026-03-15T09:00:00Z",
        revokedAt: "2026-03-06T12:00:12.345+03:00",
      });
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.permissions[0]).toEqual({
      ...seedConfig.permissions[0],
      startsAt: "2026-03-01T09:00:00.000Z",
      expiresAt: "2026-03-15T09:00:00.000Z",
      revokedAt: "2026-03-06T09:00:12.345Z",
    });
    expect(JSON.parse(exportConfig(result.config)).version).toBe(3);
    expect(parseConfigFile(exportConfig(result.config))).toEqual(result);
  });
  it("читает временное разрешение v2 и нормализует явное смещение", () => {
    const result = parseWith((file) => {
      file.version = 2;
      file.permissions[0].startsAt = "2026-03-01T12:00:12.345+03:00";
      file.permissions[0].expiresAt = "2026-03-15T09:00:00Z";
    });
    expect(result).toEqual({
      ok: true,
      config: {
        ...seedConfig,
        permissions: [
          {
            ...seedConfig.permissions[0],
            startsAt: "2026-03-01T09:00:12.345Z",
            expiresAt: "2026-03-15T09:00:00.000Z",
          },
          ...seedConfig.permissions.slice(1),
        ],
      },
    });
  });
  it("пишет в файл целочисленную версию формата", () => {
    const file = JSON.parse(exportConfig(seedConfig));

    expect(file.version).toBe(CONFIG_VERSION);
    expect(Number.isInteger(file.version)).toBe(true);
  });

  it("возвращает ту же конфигурацию после экспорта и импорта", () => {
    const result = parseConfigFile(exportConfig(seedConfig));

    expect(result).toEqual({ ok: true, config: seedConfig });
  });

  it("принимает пустую конфигурацию", () => {
    const empty = { users: [], groups: [], services: [], permissions: [] };

    expect(parseConfigFile(exportConfig(empty))).toEqual({ ok: true, config: empty });
  });

  it("игнорирует неизвестные поля, чтобы файлы с будущими необязательными полями читались", () => {
    const result = parseWith((file) => {
      file.exportedBy = "later";
      file.users[0].nickname = "an";
    });

    expect(result).toEqual({ ok: true, config: seedConfig });
  });
});

describe("проверка файла импорта", () => {
  it("собирает ошибки отзывов и не возвращает частичную конфигурацию", () => {
    for (const revokedAt of [null, "", 123, "2026-02-30T09:00:00Z", "2026-03-06T09:00"]) {
      const result = parseWith((file) => {
        Object.assign(file.permissions[0], {
          startsAt: "2026-03-01T00:00:00Z",
          expiresAt: "2026-03-15T00:00:00Z",
          revokedAt,
        });
        file.permissions[1].revokedAt = "2026-03-06T00:00:00Z";
      });
      expect(result).toEqual({
        ok: false,
        errors: [
          "permissions[0]: отзыв требует временное разрешение и корректный момент с часовым поясом",
          "permissions[1]: отзыв требует временное разрешение и корректный момент с часовым поясом",
        ],
      });
    }
  });
  it.each([
    "2026-02-28T00:00:00Z",
    "2026-03-01T00:00:00Z",
    "2026-03-15T00:00:00Z",
    "2026-03-20T00:00:00Z",
  ])("принимает отзыв %s независимо от положения относительно интервала", (revokedAt) => {
    const result = parseWith((file) =>
      Object.assign(file.permissions[0], {
        startsAt: "2026-03-01T00:00:00Z",
        expiresAt: "2026-03-15T00:00:00Z",
        revokedAt,
      }),
    );
    expect(result.ok).toBe(true);
  });
  it.each([2, 1, 0, -1])("не отбрасывает отзыв в прежней версии %s", (version) => {
    for (const revokedAt of ["2026-03-06T00:00:00Z", null, ""]) {
      const result = parseWith((file) => {
        file.version = version;
        Object.assign(file.permissions[0], {
          startsAt: "2026-03-01T00:00:00Z",
          expiresAt: "2026-03-15T00:00:00Z",
          revokedAt,
        });
      });
      expect(result).toEqual({
        ok: false,
        errors: ["permissions[0]: поле revokedAt требует версию 3"],
      });
    }
  });
  it.each([1, 0, -1])(
    "сохраняет прежние бессрочные данные версии %s и дубли с разными ID",
    (version) => {
      const permissions = [
        ...seedConfig.permissions,
        { ...seedConfig.permissions[0], id: "another" },
      ];
      expect(parseConfigFile(JSON.stringify({ version, ...seedConfig, permissions }))).toEqual({
        ok: true,
        config: { ...seedConfig, permissions },
      });
    },
  );
  it("собирает ошибки сроков разных записей без частичной конфигурации", () => {
    const result = parseWith((file) => {
      file.permissions[0].startsAt = "2026-03-01T09:00:00Z";
      file.permissions[1].expiresAt = "2026-03-01T09:00:00Z";
    });
    expect(result).toEqual({
      ok: false,
      errors: [
        "permissions[0]: Укажите обе границы срока",
        "permissions[1]: Укажите обе границы срока",
      ],
    });
  });
  it("отклоняет поля срока в прежнем формате вместо потери ограничений", () => {
    const result = parseWith((file) => {
      file.version = 1;
      Object.assign(file.permissions[0], {
        startsAt: "2026-03-01T09:00:00Z",
        expiresAt: "2026-03-15T09:00:00Z",
      });
    });
    expect(errorsOf(result)).toEqual(["permissions[0]: поля срока требуют версию 2"]);
  });
  it.each([
    { startsAt: "2026-03-01T09:00:00Z" },
    { startsAt: null, expiresAt: null },
    { startsAt: "2026-02-30T09:00:00Z", expiresAt: "2026-03-15T09:00:00Z" },
    { startsAt: "2026-03-01T09:00", expiresAt: "2026-03-15T09:00" },
    { startsAt: "2026-03-01T09:00:00Z", expiresAt: "2026-03-01T09:00:00Z" },
    { startsAt: "2026-03-15T09:00:00Z", expiresAt: "2026-03-01T09:00:00Z" },
  ])("отклоняет ошибочный срок v2 %j", (period) => {
    const result = parseWith((file) => Object.assign(file.permissions[0], period));
    expect(result.ok).toBe(false);
    expect(errorsOf(result)[0]).toContain("permissions[0]:");
  });
  it("отвергает текст, который не разбирается как JSON", () => {
    expect(errorsOf(parseConfigFile("{oops"))).toEqual(["Файл не разбирается как JSON"]);
  });

  it("отвергает корень, который не объект", () => {
    expect(errorsOf(parseConfigFile("[]"))).toEqual(["Файл должен содержать объект конфигурации"]);
    expect(errorsOf(parseConfigFile("null"))).toEqual([
      "Файл должен содержать объект конфигурации",
    ]);
  });

  it("отвергает файл без версии", () => {
    expect(errorsOf(parseWith((file) => delete file.version))).toEqual([
      "Нет поля version с целым числом",
    ]);
  });

  it.each(["1", null, 1.5])("отвергает версию %j без целого числа", (version) => {
    expect(errorsOf(parseWith((file) => (file.version = version)))).toEqual([
      "Нет поля version с целым числом",
    ]);
  });

  it("отвергает версию новее поддерживаемой", () => {
    expect(errorsOf(parseWith((file) => (file.version = CONFIG_VERSION + 1)))).toEqual([
      `Версия формата ${CONFIG_VERSION + 1} новее поддерживаемой ${CONFIG_VERSION}`,
    ]);
  });

  it("отвергает отсутствующий список", () => {
    expect(errorsOf(parseWith((file) => delete file.groups))).toEqual([
      "Поле groups должно быть списком",
    ]);
  });

  it("отвергает запись неправильной формы с указанием места", () => {
    expect(errorsOf(parseWith((file) => (file.users[1].name = 5)))).toEqual([
      "users[1]: поле name должно быть непустой строкой",
    ]);
  });

  it("отвергает повтор идентификатора", () => {
    const result = parseWith((file) => (file.services[1].id = "ledger"));

    expect(errorsOf(result)).toContain("services[1]: идентификатор «ledger» уже занят");
  });

  it("отвергает разрешение на несуществующего пользователя", () => {
    const result = parseWith((file) => (file.permissions[0].subject.id = "nobody"));

    expect(errorsOf(result)).toEqual(["permissions[0]: нет пользователя «nobody»"]);
  });

  it("отвергает разрешение на несуществующую группу", () => {
    const result = parseWith((file) => (file.permissions[1].subject.id = "ghosts"));

    expect(errorsOf(result)).toEqual(["permissions[1]: нет группы «ghosts»"]);
  });

  it("отвергает разрешение на несуществующий сервис", () => {
    const result = parseWith((file) => (file.permissions[2].serviceId = "vault"));

    expect(errorsOf(result)).toEqual(["permissions[2]: нет сервиса «vault»"]);
  });

  it("отвергает пользователя в несуществующей группе", () => {
    const result = parseWith((file) => file.users[0].groupIds.push("ghosts"));

    expect(errorsOf(result)).toEqual(["users[0]: нет группы «ghosts»"]);
  });

  it("отвергает неизвестный тип субъекта", () => {
    const result = parseWith((file) => (file.permissions[0].subject.type = "team"));

    expect(errorsOf(result)).toEqual(["permissions[0]: тип субъекта должен быть user или group"]);
  });

  it("собирает все ошибки файла, а не только первую", () => {
    const result = parseWith((file) => {
      file.permissions[0].serviceId = "vault";
      file.permissions[1].subject.id = "ghosts";
    });

    expect(errorsOf(result)).toHaveLength(2);
  });
});
