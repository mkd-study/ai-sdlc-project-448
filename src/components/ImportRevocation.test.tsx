import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "./App";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it("сохраняет отзыв временного разрешения после импорта файла, экспортированного до отзыва", async () => {
  vi.stubEnv("TZ", "Europe/Moscow");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-04T08:00:00Z"));
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), "anna");
  await events.selectOptions(screen.getByTestId("service-select"), "repository");
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-12-04T11:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();

  await events.selectOptions(screen.getByTestId("permission-subject-select"), "user:anna");
  await events.selectOptions(screen.getByTestId("permission-service-select"), "repository");
  fireEvent.change(screen.getByTestId("permission-starts-at"), {
    target: { value: "2026-12-04T10:00" },
  });
  fireEvent.change(screen.getByTestId("permission-expires-at"), {
    target: { value: "2026-12-04T18:00" },
  });
  await events.click(screen.getByTestId("permission-add"));
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");

  const href = screen.getByTestId("export-link").getAttribute("href") ?? "";
  const exported = decodeURIComponent(href.slice(href.indexOf(",") + 1));
  const file = new File([exported], "before-revocation.json", { type: "application/json" });
  fireEvent.change(screen.getByTestId("permission-revoked-at"), {
    target: { value: "2026-12-04T14:00" },
  });
  await events.click(screen.getByTestId(/^permission-revoke-/));
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-12-04T15:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();

  await events.upload(screen.getByTestId("import-input"), file);
  expect(await screen.findByTestId("import-status")).toHaveTextContent(
    "Конфигурация загружена. Ранее отозванные разрешения не восстановлены: 1",
  );
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-12-04T15:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
});

it.each([
  ["форма", "удаление"],
  ["форма", "импорт"],
  ["файл", "удаление"],
  ["файл", "импорт"],
])("сохраняет отзыв (%s) после операции %s и перезагрузки", async (origin, removal) => {
  vi.stubEnv("TZ", "Europe/Moscow");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-04T12:00:00Z"));
  const events = userEvent.setup();
  const mount = () =>
    render(
      <MantineProvider>
        <App />
      </MantineProvider>,
    );
  let app = mount();
  const exportText = () => {
    const href = screen.getByTestId("export-link").getAttribute("href")!;
    return decodeURIComponent(href.slice(href.indexOf(",") + 1));
  };
  const uploadText = async (text: string) => {
    await events.upload(
      screen.getByTestId("import-input"),
      new File([text], "config.json", { type: "application/json" }),
    );
    await screen.findByTestId("import-status");
  };
  const candidate = JSON.parse(exportText());
  candidate.permissions = [
    {
      ...candidate.permissions[0],
      serviceId: "repository",
      startsAt: "2026-12-04T07:00:00.000Z",
      expiresAt: "2026-12-04T15:00:00.000Z",
    },
  ];
  const before = JSON.stringify(candidate);
  if (origin === "файл") candidate.permissions[0].revokedAt = "2026-12-04T11:00:00.000Z";
  await uploadText(JSON.stringify(candidate));
  if (origin === "форма") {
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-12-04T14:00" },
    });
    await events.click(screen.getByTestId("permission-revoke-p1"));
  }
  const effective = JSON.parse(exportText());
  expect(effective.version).toBe(4);
  expect(effective.permissions[0].revokedAt).toBe("2026-12-04T11:00:00.000Z");
  if (removal === "удаление") await events.click(screen.getByTestId("permission-remove-p1"));
  else await uploadText(JSON.stringify({ ...candidate, permissions: [] }));
  const withoutPermission = JSON.parse(exportText());
  expect(withoutPermission.permissions).toEqual([]);
  expect(withoutPermission).not.toHaveProperty("revocations");
  expect(withoutPermission).not.toHaveProperty("storageVersion");
  await uploadText(JSON.stringify(withoutPermission));
  app.unmount();
  app = mount();
  await uploadText(before);
  await events.selectOptions(screen.getByTestId("user-select"), "anna");
  await events.selectOptions(screen.getByTestId("service-select"), "repository");
  fireEvent.change(screen.getByTestId("evaluation-time"), {
    target: { value: "2026-12-04T15:00" },
  });
  expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  expect(JSON.parse(exportText()).permissions[0].revokedAt).toBe("2026-12-04T11:00:00.000Z");
  app.unmount();
});

it("объясняет усиление отзыва, обычный успех и конфликт без диалога", async () => {
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );
  const events = userEvent.setup();
  const exported = () => {
    const href = screen.getByTestId("export-link").getAttribute("href")!;
    return JSON.parse(decodeURIComponent(href.slice(href.indexOf(",") + 1)));
  };
  const initial = exported();
  const timed = {
    ...initial,
    permissions: [
      {
        ...initial.permissions[0],
        startsAt: "2026-12-04T07:00:00.000Z",
        expiresAt: "2026-12-04T15:00:00.000Z",
        revokedAt: "2026-12-04T09:00:00.000Z",
      },
    ],
  };
  const upload = async (file: unknown) =>
    events.upload(
      screen.getByTestId("import-input"),
      new File([JSON.stringify(file)], "config.json", { type: "application/json" }),
    );
  await upload(timed);
  expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
  await upload({
    ...timed,
    permissions: [{ ...timed.permissions[0], revokedAt: "2026-12-04T12:00:00.000Z" }],
  });
  expect(await screen.findByTestId("import-status")).toHaveTextContent(
    "Ранее отозванные разрешения не восстановлены: 1",
  );
  const effective = exported();
  await upload(effective);
  expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
  await upload(initial);
  expect(await screen.findByTestId("import-error")).toHaveTextContent("p1");
  expect(screen.getByTestId("import-error")).toHaveTextContent(
    "бессрочный снимок конфликтует с известным отзывом",
  );
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(exported()).toEqual(effective);
});
