import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadSettingsMock, saveSettingsMock, setZoomMock } = vi.hoisted(() => ({
  loadSettingsMock: vi.fn<() => Promise<string | null>>(),
  saveSettingsMock: vi.fn<(settings: string) => Promise<null>>(),
  setZoomMock: vi.fn<(factor: number) => Promise<void>>(),
}));

vi.mock("../bindings", () => ({
  commands: {
    loadSettings: loadSettingsMock,
    saveSettings: saveSettingsMock,
  },
}));

vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ setZoom: setZoomMock }),
}));

function lastSaved(): unknown {
  const call = saveSettingsMock.mock.calls.at(-1);
  return call ? JSON.parse(call[0]) : undefined;
}

beforeEach(() => {
  vi.resetModules();
  loadSettingsMock.mockReset();
  saveSettingsMock.mockReset().mockResolvedValue(null);
  setZoomMock.mockReset().mockResolvedValue(undefined);
});

describe("mergeSettings", () => {
  it("merges onto the loaded object instead of an empty one", async () => {
    const { mergeSettings } = await import("./settings");
    expect(mergeSettings({ theme: "light" }, { zoom: 1.5 })).toEqual({
      theme: "light",
      zoom: 1.5,
    });
  });

  it("lets the patch win per field without dropping others", async () => {
    const { mergeSettings } = await import("./settings");
    expect(mergeSettings({ theme: "dark", zoom: 1.0 }, { theme: "light" })).toEqual({
      theme: "light",
      zoom: 1.0,
    });
  });
});

describe("loadSettings validation", () => {
  it("keeps a well-shaped theme, zoom, and wordWrap", async () => {
    loadSettingsMock.mockResolvedValue(
      JSON.stringify({ theme: "light", zoom: 1.4, wordWrap: false }),
    );
    const { loadSettings } = await import("./settings");
    expect(await loadSettings()).toEqual({ theme: "light", zoom: 1.4, wordWrap: false });
  });

  it("drops a non-boolean wordWrap and a non-numeric font size", async () => {
    loadSettingsMock.mockResolvedValue(
      JSON.stringify({ wordWrap: "yes", editorFontSize: "big" }),
    );
    const { loadSettings } = await import("./settings");
    expect(await loadSettings()).toEqual({});
  });

  it("keeps a numeric editor font size", async () => {
    loadSettingsMock.mockResolvedValue(JSON.stringify({ editorFontSize: 16 }));
    const { loadSettings } = await import("./settings");
    expect(await loadSettings()).toEqual({ editorFontSize: 16 });
  });

  it("keeps a boolean inlineAiAuto and drops a non-boolean one", async () => {
    loadSettingsMock.mockResolvedValue(JSON.stringify({ inlineAiAuto: true }));
    const { loadSettings } = await import("./settings");
    expect(await loadSettings()).toEqual({ inlineAiAuto: true });

    loadSettingsMock.mockResolvedValue(JSON.stringify({ inlineAiAuto: "on" }));
    const settings = await import("./settings");
    expect(await settings.loadSettings()).toEqual({});
  });

  it("drops an unknown theme and a non-numeric zoom", async () => {
    loadSettingsMock.mockResolvedValue(
      JSON.stringify({ theme: "solarized", zoom: "big", extra: 1 }),
    );
    const { loadSettings } = await import("./settings");
    expect(await loadSettings()).toEqual({});
  });

  it("degrades to defaults when the JSON is not an object", async () => {
    loadSettingsMock.mockResolvedValue("42");
    const { loadSettings } = await import("./settings");
    expect(await loadSettings()).toEqual({});
  });

  it("degrades to defaults on malformed JSON", async () => {
    loadSettingsMock.mockResolvedValue("{ not json");
    const { loadSettings } = await import("./settings");
    expect(await loadSettings()).toEqual({});
  });
});

describe("initSettings", () => {
  it("loads the settings file exactly once even when initTheme and initZoom both run", async () => {
    loadSettingsMock.mockResolvedValue(JSON.stringify({ theme: "light", zoom: 1.2 }));

    const { initTheme } = await import("./theme");
    const { initZoom } = await import("./zoom");

    await Promise.all([initTheme(), initZoom()]);

    expect(loadSettingsMock).toHaveBeenCalledTimes(1);
  });

  it("memoizes the load so repeat callers share one IPC call", async () => {
    loadSettingsMock.mockResolvedValue(JSON.stringify({ theme: "dark" }));

    const { initSettings } = await import("./settings");
    const first = await initSettings();
    const second = await initSettings();

    expect(loadSettingsMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual({ theme: "dark" });
    expect(second).toEqual({ theme: "dark" });
  });
});

describe("updateSettings", () => {
  it("persists a patch merged onto the loaded settings", async () => {
    loadSettingsMock.mockResolvedValue(JSON.stringify({ theme: "light" }));

    const { initSettings, updateSettings } = await import("./settings");
    await initSettings();
    await updateSettings({ zoom: 1.5 });

    expect(lastSaved()).toEqual({ theme: "light", zoom: 1.5 });
  });

  it("does not clobber unloaded fields when a write races the initial load", async () => {
    let resolveLoad: (value: string) => void = () => {};
    loadSettingsMock.mockReturnValue(
      new Promise<string>((resolve) => {
        resolveLoad = resolve;
      }),
    );

    const { initSettings, updateSettings } = await import("./settings");

    const initPromise = initSettings();
    const updatePromise = updateSettings({ zoom: 1.5 });

    resolveLoad(JSON.stringify({ theme: "light" }));
    await Promise.all([initPromise, updatePromise]);

    expect(lastSaved()).toEqual({ theme: "light", zoom: 1.5 });
  });

  it("triggers the one-time load even if it is the first settings reader", async () => {
    loadSettingsMock.mockResolvedValue(JSON.stringify({ theme: "dark" }));

    const { updateSettings } = await import("./settings");
    await updateSettings({ zoom: 0.8 });

    expect(loadSettingsMock).toHaveBeenCalledTimes(1);
    expect(lastSaved()).toEqual({ theme: "dark", zoom: 0.8 });
  });
});
