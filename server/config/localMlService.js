import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const LOOPBACK_HOSTS = new Map([
  ["127.0.0.1", "127.0.0.1"],
  ["localhost", "127.0.0.1"],
  ["[::1]", "::1"],
]);
const STARTUP_TIMEOUT_MS = 10000;

async function isReady(healthUrl) {
  try {
    const response = await fetch(healthUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(500),
    });
    return response.ok && (await response.json()).ready === true;
  } catch {
    return false;
  }
}

export async function startLocalMlService() {
  const { ML_SERVICE_URL, ML_SERVICE_TOKEN } = process.env;
  if (!ML_SERVICE_TOKEN || !URL.canParse(ML_SERVICE_URL)) return;

  const url = new URL(ML_SERVICE_URL);
  const host = LOOPBACK_HOSTS.get(url.hostname);
  if (!host || url.protocol !== "http:" || url.username || url.password) return;

  const healthUrl = new URL("/health", url);
  if (await isReady(healthUrl)) {
    console.log("[spending-analysis] Using the running local ML service.");
    return;
  }

  const directory = new URL("../../ml-service/", import.meta.url);
  const windows = process.platform === "win32";
  const venvPython = fileURLToPath(new URL(windows ? ".venv/Scripts/python.exe" : ".venv/bin/python", directory));
  const python = existsSync(venvPython) ? venvPython : windows ? "python" : "python3";
  const worker = spawn(python, [
    "-m", "uvicorn", "main:app", "--host", host, "--port", url.port || "80",
  ], {
    cwd: directory,
    stdio: "inherit",
    windowsHide: true,
  });

  let stopped = false;
  const stop = () => worker.kill();
  process.once("exit", stop);
  worker.once("error", (error) => {
    stopped = true;
    console.warn("[spending-analysis] Could not launch Python.", error.code);
  });
  worker.once("close", () => {
    stopped = true;
    process.removeListener("exit", stop);
  });

  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (!stopped && Date.now() < deadline) {
    if (await isReady(healthUrl)) {
      console.log("[spending-analysis] Local ML service is ready.");
      return;
    }
    await delay(200);
  }

  if (!stopped) stop();
  console.warn("[spending-analysis] Local ML service did not start. Check the Python dependencies in ml-service/requirements.txt.");
}
