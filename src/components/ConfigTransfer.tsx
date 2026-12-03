import { Alert, Button, Group, List, Paper, Stack, Text, Title } from "@mantine/core";
import type { Simulator } from "../app";
import { ImportPreviewPanel } from "./ImportPreviewPanel";

type Props = {
  simulator: Pick<
    Simulator,
    | "config"
    | "exportJson"
    | "importState"
    | "beginImport"
    | "finishImport"
    | "failImport"
    | "confirmImport"
    | "cancelImport"
  >;
};

export const ConfigTransfer = ({ simulator }: Props) => {
  const {
    config,
    exportJson,
    importState,
    beginImport,
    finishImport,
    failImport,
    confirmImport,
    cancelImport,
  } = simulator;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const id = beginImport();
    let text: string;
    try {
      text = await file.text();
    } catch {
      failImport(id);
      return;
    }
    finishImport(id, text);
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Title order={2} size="h3">
          Конфигурация
        </Title>
        <Group>
          <Button
            component="a"
            variant="default"
            data-testid="export-link"
            download="access-policy-config.json"
            href={`data:application/json;charset=utf-8,${encodeURIComponent(exportJson())}`}
          >
            Экспортировать
          </Button>
          <input
            type="file"
            accept=".json,application/json"
            aria-label="Импортировать конфигурацию"
            data-testid="import-input"
            onChange={(event) => {
              void handleFile(event.currentTarget.files?.[0]);
              event.currentTarget.value = "";
            }}
          />
        </Group>
        {importState.status === "reading" && <Text component="output">Читаем файл…</Text>}
        {importState.status === "invalidated" && (
          <Text component="output">Конфигурация изменилась, выберите файл повторно</Text>
        )}
        {importState.status === "preview" && (
          <ImportPreviewPanel
            current={config}
            preview={importState}
            onConfirm={() => confirmImport(importState.id)}
            onCancel={() => cancelImport(importState.id)}
          />
        )}
        {importState.status === "success" && (
          <Text component="output" data-testid="import-status">
            {importState.preservedRevocations > 0
              ? `Конфигурация загружена. Ранее отозванные разрешения не восстановлены: ${importState.preservedRevocations}`
              : "Конфигурация заменена"}
          </Text>
        )}
        {importState.status === "error" && (
          <Alert
            color="red"
            title="Файл не принят, конфигурация осталась прежней"
            data-testid="import-error"
          >
            <List>
              {importState.errors.map((error) => (
                <List.Item key={error}>{error}</List.Item>
              ))}
            </List>
          </Alert>
        )}
      </Stack>
    </Paper>
  );
};
