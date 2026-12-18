#!/usr/bin/env node
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { text as streamText } from "node:stream/consumers";

import { run } from "./cli";

/** Opens a page in the default browser; the login also prints its address. */
function openBrowser(url: string) {
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
        : ["xdg-open", [url]];
  const child = spawn(command, args, { stdio: "ignore", detached: true });
  child.on("error", () => {});
  child.unref();
}

const configDir =
  process.env.VELKRA_CONFIG_DIR ??
  join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "velkra");

process.exitCode = await run(process.argv.slice(2), {
  fetch: (input, init) => fetch(input, init),
  now: () => new Date(),
  openBrowser,
  hostname: hostname().replace(/\.local$/, ""),
  loginTimeoutMs: 10 * 60_000,
  configDir,
  readFile: (path) => readFile(path, "utf8"),
  readStdin: () => streamText(process.stdin),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
});
