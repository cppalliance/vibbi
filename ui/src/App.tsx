import { createSignal, onMount } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import "./App.css";

interface AppInfo {
  name: string;
  version: string;
}

function App() {
  const [info, setInfo] = createSignal<AppInfo | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  const load = async () => {
    setError(null);
    try {
      setInfo(await invoke<AppInfo>("app_version"));
    } catch (err) {
      setError(String(err));
    }
  };

  onMount(load);

  return (
    <main class="container">
      <h1>vibbi</h1>
      <p>Rust + Tauri v2 editor substrate.</p>
      <button type="button" onClick={load}>
        Call app_version command
      </button>
      <p class="result">
        {error()
          ? `error: ${error()}`
          : info()
            ? `${info()!.name} v${info()!.version}`
            : "calling backend..."}
      </p>
    </main>
  );
}

export default App;
