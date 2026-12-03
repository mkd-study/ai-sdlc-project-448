import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { exportConfig } from "../app/config-file";
import { seedConfig } from "../app/seed";
import { STORAGE_KEY } from "../app/storage";

const renderApp = () =>
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );

const pick = async (user: string, service: string) => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), user);
  await events.selectOptions(screen.getByTestId("service-select"), service);
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("экран расчёта доступа", () => {
  it("сохраняет порядок объяснения на границах интервала с ранним отзывом", async () => {
    const period = {
      startsAt: new Date("2026-12-10T00:00").toISOString(),
      expiresAt: new Date("2026-12-20T00:00").toISOString(),
    };
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        permissions: [
          { ...seedConfig.permissions[1], ...period },
          {
            ...seedConfig.permissions[0],
            id: "p6",
            issuanceId: "test:p6",
            ...period,
            revokedAt: new Date("2026-12-08T00:00").toISOString(),
          },
        ],
      }),
    );
    renderApp();
    await pick("anna", "ledger");
    for (const [value, states, sourceCount] of [
      ["2026-12-09T00:00", ["pending", "pending"], 0],
      ["2026-12-10T00:00", ["active", "revoked"], 1],
      ["2026-12-20T00:00", ["expired", "expired"], 0],
      ["2026-12-09T00:00", ["pending", "pending"], 0],
    ] as const) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      const rows = within(screen.getByTestId("access-explanation")).getAllByTestId(
        /^explanation-item-/,
      );
      expect(rows.map((row) => row.getAttribute("data-testid"))).toEqual([
        "explanation-item-p2",
        "explanation-item-p6",
      ]);
      expect(rows.map((row) => row.getAttribute("data-status"))).toEqual(states);
      expect(rows.filter((row) => row.getAttribute("data-status") === "active")).toHaveLength(
        sourceCount,
      );
      expect(screen.getByTestId("access-result")).toHaveTextContent(
        sourceCount ? "Доступ есть" : "Доступа нет",
      );
      const sources = screen.queryByTestId("access-sources");
      expect(sources ? within(sources).getAllByRole("listitem").length : 0).toBe(sourceCount);
      expect(sources !== null).toBe(sourceCount > 0);
      expect(screen.getByTestId("access-explanation")).not.toHaveTextContent(
        "Разрешений для этой пары нет",
      );
    }
  });
  it("различает неполный выбор, пустую пару и некорректное время объяснения", async () => {
    vi.stubEnv("TZ", "America/New_York");
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("user-select"), "anna");
    expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
    await events.selectOptions(screen.getByTestId("service-select"), "ledger");
    expect(
      within(screen.getByTestId("access-explanation")).getAllByTestId(/^explanation-item-/),
    ).toHaveLength(2);
    for (const value of ["", "2026-03-08T02:30"]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(screen.getByTestId("access-explanation")).toHaveTextContent(
        "Укажите корректный момент расчёта",
      );
      expect(screen.queryAllByTestId(/^explanation-item-/)).toHaveLength(0);
      expect(screen.getByTestId("access-result")).not.toHaveTextContent("Доступ есть");
      expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    }
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-08T03:30" },
    });
    expect(screen.getAllByTestId(/^explanation-item-/)).toHaveLength(2);
    await events.selectOptions(screen.getByTestId("service-select"), "repository");
    expect(screen.getByTestId("access-explanation")).toHaveTextContent(
      "Разрешений для этой пары нет",
    );
    expect(screen.queryAllByTestId(/^explanation-item-/)).toHaveLength(0);
    fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value: "" } });
    expect(screen.getByTestId("access-explanation")).toHaveTextContent(
      "Укажите корректный момент расчёта",
    );
    expect(screen.getByTestId("access-explanation")).not.toHaveTextContent(
      "Разрешений для этой пары нет",
    );
    await events.selectOptions(screen.getByTestId("service-select"), "");
    expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
  });
  it("объясняет доступ через группу рядом с отозванным прямым разрешением и точными датами", async () => {
    vi.stubEnv("TZ", "Europe/Moscow");
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        permissions: [
          seedConfig.permissions[1],
          {
            ...seedConfig.permissions[0],
            id: "p6",
            issuanceId: "test:p6",
            startsAt: "2026-03-01T09:00:00Z",
            expiresAt: "2026-03-15T09:00:00Z",
            revokedAt: "2026-03-06T09:00:12.345Z",
          },
          {
            ...seedConfig.permissions[0],
            id: "p7",
            issuanceId: "test:p7",
            startsAt: "2026-03-10T09:00:00Z",
            expiresAt: "2026-03-20T09:00:00Z",
          },
          {
            ...seedConfig.permissions[0],
            id: "p8",
            issuanceId: "test:p8",
            startsAt: "2026-02-01T09:00:00Z",
            expiresAt: "2026-03-01T09:00:00Z",
          },
        ],
      }),
    );
    renderApp();
    expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
    await pick("anna", "ledger");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-07T12:00" },
    });
    const explanation = screen.getByTestId("access-explanation");
    const rows = within(explanation).getAllByTestId(/^explanation-item-/);
    expect(rows.map((row) => row.getAttribute("data-testid"))).toEqual([
      "explanation-item-p2",
      "explanation-item-p6",
      "explanation-item-p7",
      "explanation-item-p8",
    ]);
    expect(rows.map((row) => row.getAttribute("data-status"))).toEqual([
      "active",
      "revoked",
      "pending",
      "expired",
    ]);
    for (const [index, label] of ["действует", "отозвано", "ещё не началось", "истекло"].entries())
      expect(rows[index]).toHaveTextContent(label);
    expect(rows[0]).toHaveTextContent("p2 · Группа «Бухгалтерия»");
    expect(rows[0]).toHaveTextContent("Бессрочно");
    expect(rows[1]).toHaveTextContent("p6 · Прямое разрешение");
    expect(rows[1]).toHaveTextContent("Начало: 2026-03-01 12:00 (Europe/Moscow, UTC+03:00)");
    expect(rows[1]).toHaveTextContent(
      "Окончание (не включено): 2026-03-15 12:00 (Europe/Moscow, UTC+03:00)",
    );
    expect(rows[1]).toHaveTextContent(
      "Момент отзыва: 2026-03-06 12:00:12.345 (Europe/Moscow, UTC+03:00)",
    );
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
  });
  it("сохраняет все даты и нейтральную подпись отзыва до отзыва и после окончания", async () => {
    vi.stubEnv("TZ", "Europe/Moscow");
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        permissions: [
          {
            ...seedConfig.permissions[0],
            id: "p6",
            issuanceId: "test:p6",
            startsAt: "2026-03-01T09:00:00Z",
            expiresAt: "2026-03-15T09:00:00Z",
            revokedAt: "2026-03-06T09:00:12.345Z",
          },
        ],
      }),
    );
    renderApp();
    await pick("anna", "ledger");

    for (const [value, status, label] of [
      ["2026-03-05T12:00", "active", "действует"],
      ["2026-03-16T12:00", "expired", "истекло"],
    ]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      const row = screen.getByTestId("explanation-item-p6");
      expect(row).toHaveAttribute("data-status", status);
      expect(within(row).getByText(`p6 · Прямое разрешение · ${label}`)).toBeVisible();
      for (const text of [
        "Начало: 2026-03-01 12:00 (Europe/Moscow, UTC+03:00)",
        "Окончание (не включено): 2026-03-15 12:00 (Europe/Moscow, UTC+03:00)",
        "Момент отзыва: 2026-03-06 12:00:12.345 (Europe/Moscow, UTC+03:00)",
      ]) {
        expect(within(row).getByText(text, { exact: true })).toBeVisible();
      }
      expect(row).not.toHaveTextContent(/отозвано/i);
    }
  });
  it("на окончании разрешения другой группы сохраняет фильтр, сотрудника и сервис", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        users: [{ ...seedConfig.users[0], groupIds: ["accounting", "support"] }],
        permissions: [
          {
            ...seedConfig.permissions[4],
            startsAt: new Date(2026, 2, 1, 9).toISOString(),
            expiresAt: new Date(2026, 2, 15, 9).toISOString(),
          },
        ],
      }),
    );
    renderApp();
    await userEvent.setup().selectOptions(screen.getByTestId("group-filter"), "accounting");
    await pick("anna", "mail");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-15T08:59" },
    });
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Поддержка»");
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(1);

    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-15T09:00" },
    });

    expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-15T09:00");
    expect(screen.getByTestId("group-filter")).toHaveValue("accounting");
    expect(screen.getByTestId("user-select")).toHaveValue("anna");
    expect(screen.getByTestId("service-select")).toHaveValue("mail");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("подписывает часовой пояс и объясняет текущую конфигурацию", () => {
    renderApp();
    expect(screen.getByLabelText("Момент проверки")).toHaveAttribute("type", "datetime-local");
    expect(
      screen.getByText(`Часовой пояс: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`),
    ).toBeInTheDocument();
    expect(screen.getByText(/Расчёт по текущим разрешениям и составу групп/)).toBeInTheDocument();
  });
  it("оставляет постоянный источник после окончания временного", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        permissions: [
          seedConfig.permissions[0],
          {
            ...seedConfig.permissions[1],
            startsAt: new Date(2026, 2, 1, 9).toISOString(),
            expiresAt: new Date(2026, 2, 15, 9).toISOString(),
          },
        ],
      }),
    );
    renderApp();
    await pick("anna", "ledger");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-01T09:00" },
    });
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2026-03-15T09:00" },
    });
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
  });
  it("пересчитывает групповой доступ на границах и убирает прежний ответ при пустом времени", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        permissions: [
          {
            ...seedConfig.permissions[1],
            startsAt: new Date(2026, 2, 1, 9).toISOString(),
            expiresAt: new Date(2026, 2, 15, 9).toISOString(),
          },
        ],
      }),
    );
    renderApp();
    await pick("anna", "ledger");
    for (const [value, granted] of [
      ["2026-03-01T08:59", false],
      ["2026-03-01T09:00", true],
      ["2026-03-15T08:59", true],
      ["2026-03-15T09:00", false],
      ["2026-03-16T09:00", false],
    ] as const) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
      expect(screen.getByTestId("access-result")).toHaveTextContent(
        granted ? "Доступ есть" : "Доступа нет",
      );
      expect(screen.queryByTestId("access-sources")?.textContent ?? null).toBe(
        granted ? "Группа «Бухгалтерия»" : null,
      );
    }
    fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value: "" } });
    expect(screen.getByTestId("access-result")).toHaveTextContent(
      "Укажите корректный момент проверки",
    );
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });
  it("подставляет локальное время один раз и сохраняет ручной момент при выборе", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 1, 9, 0, 42));
    renderApp();
    expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-01T09:00");
    vi.setSystemTime(new Date(2026, 2, 1, 9, 1));
    await pick("anna", "ledger");
    expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-01T09:00");
    fireEvent.change(screen.getByTestId("evaluation-time"), {
      target: { value: "2020-01-01T12:00" },
    });
    await userEvent.setup().selectOptions(screen.getByTestId("group-filter"), "accounting");
    expect(screen.getByTestId("evaluation-time")).toHaveValue("2020-01-01T12:00");
    expect(screen.queryByRole("button", { name: "Сейчас" })).not.toBeInTheDocument();
  });
  it("сохраняет видимого сотрудника и все источники доступа при смене его группы", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        users: [{ ...seedConfig.users[0], groupIds: ["accounting", "support"] }],
        permissions: [
          seedConfig.permissions[0],
          seedConfig.permissions[1],
          {
            id: "extra",
            issuanceId: "test:extra",
            subject: { type: "group", id: "support" },
            serviceId: "ledger",
          },
        ],
      }),
    );
    renderApp();
    await pick("Анна Белова", "Учёт");
    const events = userEvent.setup();
    for (const group of ["accounting", "support", ""]) {
      await events.selectOptions(screen.getByLabelText("Группа сотрудников для проверки"), group);
      expect(screen.getByLabelText("Сотрудник")).toHaveValue("anna");
      expect(screen.getByLabelText("Сервис")).toHaveValue("ledger");
      expect(
        within(screen.getByTestId("access-sources"))
          .getAllByRole("listitem")
          .map((item) => item.textContent),
      ).toEqual(["Прямое разрешение", "Группа «Бухгалтерия»", "Группа «Поддержка»"]);
      expect(
        screen.getAllByTestId(/^explanation-item-/).map((row) => row.getAttribute("data-testid")),
      ).toEqual(["explanation-item-p1", "explanation-item-p2", "explanation-item-extra"]);
    }
    await events.selectOptions(
      screen.getByLabelText("Группа сотрудников для проверки"),
      "accounting",
    );
    await events.selectOptions(screen.getByLabelText("Сервис"), "repository");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("сбрасывает скрытого сотрудника и результат без смены сервиса и восстановления выбора", async () => {
    renderApp();
    await pick("Анна Белова", "Учёт");
    const events = userEvent.setup();
    const filter = screen.getByLabelText("Группа сотрудников для проверки");
    await events.selectOptions(filter, "support");

    expect(screen.getByLabelText("Сотрудник")).toHaveValue("");
    expect(screen.getByLabelText("Сервис")).toHaveValue("ledger");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
    expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    await events.selectOptions(filter, "");
    expect(screen.getByLabelText("Сотрудник")).toHaveValue("");
  });

  it("позволяет выбрать сотрудника при отсутствии групп", () => {
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        users: [{ id: "vera", name: "Вера", groupIds: [] }],
        groups: [],
        services: [],
        permissions: [],
      }),
    );
    renderApp();
    expect(
      within(screen.getByLabelText("Группа сотрудников для проверки")).getAllByRole("option"),
    ).toHaveLength(1);
    expect(
      within(screen.getByLabelText("Сотрудник")).getByRole("option", { name: "Вера" }),
    ).toBeInTheDocument();
  });

  it("показывает участника нескольких групп один раз, а сотрудника без групп только в полном списке", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        users: [
          { id: "anna", name: "Анна", groupIds: ["accounting", "support", "accounting"] },
          { id: "vera", name: "Вера", groupIds: [] },
        ],
        permissions: [],
      }),
    );
    renderApp();
    const events = userEvent.setup();
    const filter = screen.getByLabelText("Группа сотрудников для проверки");
    const employees = screen.getByLabelText("Сотрудник");
    for (const group of ["accounting", "support"]) {
      await events.selectOptions(filter, group);
      expect(
        within(employees)
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["Не выбран", "Анна"]);
    }
    await events.selectOptions(filter, "");
    expect(within(employees).getByRole("option", { name: "Вера" })).toBeInTheDocument();
  });

  it("объясняет отсутствие сотрудников в пустой группе", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        groups: [...seedConfig.groups, { id: "archive", name: "Архив" }],
      }),
    );
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByLabelText("Группа сотрудников для проверки"), "archive");

    expect(screen.getByText("В этой группе нет сотрудников")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Сотрудник")).getAllByRole("option")).toHaveLength(1);
    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
    await events.selectOptions(screen.getByLabelText("Группа сотрудников для проверки"), "");
    expect(screen.queryByText("В этой группе нет сотрудников")).not.toBeInTheDocument();
  });

  it("позволяет выбрать сотрудника группы и вернуть полный список", async () => {
    renderApp();
    const events = userEvent.setup();
    const filter = screen.getByTestId("group-filter");
    const employees = screen.getByRole("combobox", { name: "Сотрудник" });
    expect(filter).toHaveValue("");
    expect(
      within(employees)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Не выбран", "Анна Белова", "Борис Каримов", "Вера Лисицына"]);

    await events.selectOptions(filter, "accounting");
    expect(
      within(employees)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Не выбран", "Анна Белова"]);
    await pick("Анна Белова", "Учёт");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    await events.selectOptions(filter, "");
    expect(within(employees).getAllByRole("option")).toHaveLength(4);
  });

  it("предлагает выбрать сотрудника и сервис до расчёта", () => {
    renderApp();

    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
  });

  it("показывает доступ по прямому разрешению", async () => {
    renderApp();
    await pick("Борис Каримов", "Репозиторий");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
  });

  it("показывает доступ по разрешению группы", async () => {
    renderApp();
    await pick("Вера Лисицына", "Репозиторий");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Разработка»");
  });

  it("показывает прямой и групповой источники вместе", async () => {
    renderApp();
    await pick("Анна Белова", "Учёт");

    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
  });

  it("сообщает об отсутствии доступа", async () => {
    renderApp();
    await pick("Вера Лисицына", "Учёт");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });
});
