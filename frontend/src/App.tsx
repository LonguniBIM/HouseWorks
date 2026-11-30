import { useEffect, useState } from "react";
import { fetchHealth, type WorkerHealthResponse } from "./health";

export function App() {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [health, setHealth] = useState<WorkerHealthResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>("");

  useEffect(() => {
    let active = true;
    fetchHealth()
      .then((data) => {
        if (!active) return;
        setHealth(data);
        setStatus("ready");
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMessage(err instanceof Error ? err.message : "Unknown error");
        setStatus("error");
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <main>
      <h1>HouseWorks</h1>
      <p>Same-origin Worker gateway shell (S0 Part B local baseline).</p>
      {status === "loading" && <p>Checking gateway health...</p>}
      {status === "ready" && health && (
        <pre>{JSON.stringify(health, null, 2)}</pre>
      )}
      {status === "error" && <p role="alert">{errorMessage}</p>}
    </main>
  );
}
