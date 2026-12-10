import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import { pathToFileURL } from "node:url";
import { root } from "./lib.mjs";

// Tooling for maintaining the starter itself. A project made from it is an
// app, not another starter, so these are removed from the copy.
export const starterOnly = [
  "scripts/create-variant.mjs",
  "scripts/test-setup.mjs",
  "tests/variant.test.mjs",
  "docs/derivatives.md",
  "docs/variant.md",
  ".agents/skills/create-variant",
];

// References to that tooling in files the copy keeps: [file, find, replace].
// tests/variant.test.mjs copies this repository and fails if any survive.
const starterOnlyText = [
  [
    "AGENTS.md",
    "| Create a dashboard/chatbot/other derivative            | `.agents/skills/create-variant/SKILL.md` |\n",
    "",
  ],
  ["AGENTS.md", " For setup or Compose changes run `pnpm test:setup`.", ""],
  [
    "AGENTS.md",
    " Keep dashboard-specific, chatbot-specific, billing, and provider-specific features in derivatives unless the user asks to add them to this base.",
    "",
  ],
  [
    "CLAUDE.md",
    "setup, feature-building, or derivative work",
    "setup or feature-building work",
  ],
  [
    ".cursor/rules/starter.mdc",
    " and the base free of derivative-specific product features",
    "",
  ],
  [
    "README.md",
    "| `pnpm test:setup`               | Verify fresh setup, retries, and data persistence in a disposable copy |\n",
    "",
  ],
  [
    "README.md",
    "setup, copier, and migration tests",
    "setup and migration tests",
  ],
  [
    "README.md",
    "- Derivative: `pnpm create:variant dashboard ../my-dashboard` ([derivatives](docs/derivatives.md)).\n",
    "",
  ],
  [
    "docs/local-development.md",
    ", feature-building, and derivative workflows",
    ", and feature-building workflows",
  ],
  ["docs/local-development.md", /\n## Verify a fresh start\n[\s\S]*$/, "\n"],
  [
    "docs/ai-workflow.md",
    "`build-feature`, and `create-variant`",
    "and `build-feature`",
  ],
  ["docs/prompts.md", /## Start a derivative\n\n.*\n\n/, ""],
  [
    ".agents/skills/dev-database/SKILL.md",
    " For changes to the setup flow, run `pnpm test:setup`; it exercises a disposable fresh copy, repeated setup, and persistence across container recreation. Never point this check at the user's database.",
    "",
  ],
  ["scripts/doctor.mjs", '    ".agents/skills/create-variant/SKILL.md",\n', ""],
  [".github/workflows/ci.yml", " tests/variant.test.mjs", ""],
];

function removeStarterTooling(target) {
  for (const path of starterOnly)
    rmSync(resolve(target, path), { recursive: true, force: true });
  const edited = new Set();
  for (const [file, find, replace] of starterOnlyText) {
    const path = resolve(target, file);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, "utf8");
    const next = text.replace(find, replace);
    if (next === text) continue;
    writeFileSync(path, next);
    edited.add(path);
  }
  // Removing a table row can change column widths; re-pad with the copy's own
  // Prettier config so its format check passes.
  const files = [...edited].filter((path) => /\.(md|ya?ml|mjs)$/.test(path));
  if (!files.length) return;
  const prettier = createRequire(import.meta.url).resolve(
    "prettier/bin/prettier.cjs",
  );
  const result = spawnSync(
    process.execPath,
    [prettier, "--write", "--log-level", "warn", ...files],
    { stdio: "inherit" },
  );
  if (result.status !== 0)
    throw new Error("Formatting the new project's files failed.");
}

// Explicit source paths prevent accidental copying of uploads, secrets, or local tools.
const sources = [
  "apps/api",
  "apps/web",
  "packages",
  "scripts",
  "tests",
  "e2e",
  "docs",
  ".agents/skills",
  ".codex/config.toml",
  ".cursor/mcp.json",
  ".cursor/rules",
  ".vscode/mcp.json",
  ".github/workflows",
  ".github/dependabot.yml",
  ".github/copilot-instructions.md",
  ".mcp.json",
  ".env.example",
  ".gitattributes",
  ".gitignore",
  ".nvmrc",
  ".prettierrc.json",
  ".prettierignore",
  ".dockerignore",
  "AGENTS.md",
  "agent.md",
  "CLAUDE.md",
  "README.md",
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "turbo.json",
  "tsconfig.base.json",
  "tsconfig.json",
  "starter.config.json",
  "compose.dev.yaml",
  "compose.test.yaml",
  "eslint.config.mjs",
  "playwright.config.ts",
];

function allowed(path) {
  const name = basename(path);
  if (
    (name.startsWith(".env") && name !== ".env.example") ||
    /\.(db|sqlite)(-(shm|wal))?$/.test(name) ||
    name.endsWith(".log")
  )
    return false;
  return ![
    "node_modules",
    ".git",
    "dist",
    ".output",
    ".nitro",
    ".tanstack",
    ".turbo",
    ".data",
    ".DS_Store",
    "coverage",
    "test-results",
    "playwright-report",
  ].includes(name);
}

function copySource(source, destination) {
  if (!existsSync(source) || !allowed(source)) return;
  const stat = lstatSync(source);
  if (stat.isSymbolicLink()) return;
  if (stat.isDirectory()) {
    mkdirSync(destination, { recursive: true });
    for (const name of readdirSync(source))
      copySource(resolve(source, name), resolve(destination, name));
  } else if (stat.isFile()) {
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(source, destination);
  }
}

export function createVariant(slug, destination, sourceRoot = root) {
  if (
    !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(slug || "") ||
    slug.length > 64 ||
    !destination
  ) {
    throw new Error(
      "Usage: pnpm create:variant dashboard ../my-dashboard (lowercase slug, up to 64 characters).",
    );
  }
  const source = realpathSync(sourceRoot);
  const requestedTarget = resolve(destination);
  if (existsSync(requestedTarget))
    throw new Error(
      "Destination already exists. Choose a new folder; nothing was overwritten.",
    );
  // Resolve the parent to reject paths that enter the source through a symlink.
  if (!existsSync(dirname(requestedTarget)))
    throw new Error("The destination's parent folder must already exist.");
  const target = resolve(
    realpathSync(dirname(requestedTarget)),
    basename(requestedTarget),
  );
  const distance = relative(source, target);
  if (
    !distance ||
    (!distance.startsWith(`..${sep}`) &&
      distance !== ".." &&
      !isAbsolute(distance))
  ) {
    throw new Error("Choose a destination outside this starter folder.");
  }
  mkdirSync(target);
  for (const entry of sources)
    copySource(resolve(source, entry), resolve(target, entry));
  const readJson = (name) =>
    JSON.parse(readFileSync(resolve(target, name), "utf8"));
  const writeJson = (name, value) =>
    writeFileSync(resolve(target, name), `${JSON.stringify(value, null, 2)}\n`);
  const config = readJson("starter.config.json");
  const title = slug
    .split("-")
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(" ");
  writeJson("starter.config.json", {
    ...config,
    id: slug,
    name: title,
    description: `${title}.`,
  });
  const pkg = readJson("package.json");
  pkg.name = slug;
  delete pkg.scripts?.["create:variant"];
  delete pkg.scripts?.["test:setup"];
  writeJson("package.json", pkg);
  const readme = readFileSync(resolve(target, "README.md"), "utf8");
  writeFileSync(
    resolve(target, "README.md"),
    `# ${title}\n\nBuilt on the Express + TanStack Start + PostgreSQL starter ${config.baseVersion}.\n\n${readme.replace(/^# .+\n/, "")}`,
  );
  removeStarterTooling(target);
  return target;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const target = createVariant(process.argv[2], process.argv[3]);
    console.log(
      `\nCreated ${target}\n\nOpen that folder, run pnpm run setup, then pnpm dev.\nIt is your app now: describe your first feature to your AI editor (build-feature skill).`,
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
