// Runs `next dev` and the worker side by side for local development.
import { spawn } from "node:child_process";

const isWin = process.platform === "win32";
const npm = isWin ? "npm.cmd" : "npm";
const procs = [
  // The separate worker below does the processing, so the dev server skips its embedded one.
  spawn(npm, ["run", "dev"], { stdio: "inherit", shell: isWin, env: { ...process.env, DOWNIT_EMBEDDED_WORKER: "0" } }),
  // Restarts on code changes, so the worker never runs older code than the web server.
  spawn(npm, ["run", "worker:dev"], { stdio: "inherit", shell: isWin }),
];
const stop = () => procs.forEach((p) => p.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
procs.forEach((p) => p.on("exit", (code) => { stop(); process.exitCode = code ?? 0; }));
