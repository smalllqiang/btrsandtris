import { spawn } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const WRANGLER_BIN = join(
  ROOT,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "wrangler.cmd" : "wrangler",
);

const child = spawn(WRANGLER_BIN, process.argv.slice(2), {
  cwd: ROOT,
  env: {
    ...process.env,
    // Wrangler 默认把配置和日志写到 ~/.config。放进仓库内，既方便沙箱环境，
    // 也让登录态与项目一起被 .gitignore 忽略。
    XDG_CONFIG_HOME: join(ROOT, ".wrangler-home"),
  },
  stdio: "inherit",
});

child.on("error", (error) => {
  console.error(`无法启动 Wrangler：${error.message}`);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});
