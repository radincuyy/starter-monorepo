import test from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { createVariant, starterOnly } from "../scripts/create-variant.mjs";

// File symlinks need Windows Developer Mode; skip only that case without it.
function trySymlink(t, target, path) {
  try {
    symlinkSync(target, path);
  } catch (error) {
    if (error.code !== "EPERM") throw error;
    t.diagnostic(
      "Symlinks are not permitted here; the symlink case was skipped.",
    );
  }
}

function fixture(parent) {
  const source = resolve(parent, "base");
  const files = {
    "package.json": JSON.stringify({ name: "base", version: "0.1.0" }),
    "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - packages/*\n",
    "starter.config.json": JSON.stringify({
      id: "base",
      name: "Base",
      baseVersion: "0.1.0",
    }),
    "README.md": "# Base\n\nSetup instructions.\n",
    "docs/architecture.md": "The architecture.",
    "agent.md": "Read AGENTS.md.\n",
    "AGENTS.md": "Project guidance.\n",
    ".agents/skills/dev-database/SKILL.md": "Database workflow.\n",
    "compose.dev.yaml": "services: {}\n",
    "compose.test.yaml": "services: {}\n",
    "apps/web/src/routes/index.tsx": "export const Route = {};",
    "apps/web/.output/server/index.mjs": "build output",
    "apps/api/src/server.ts": "export {};",
    "apps/api/dist/server.js": "build output",
    "apps/api/node_modules/pkg/index.js": "installed",
    "apps/api/.env.local": "PRIVATE=do-not-copy",
    "packages/shared/src/permissions.ts": "export {};",
    ".turbo/cache": "cache",
    ".env.example": "BETTER_AUTH_SECRET=\n",
    ".env.local": "PRIVATE=do-not-copy",
    "apps/web/src/.env.local": "PRIVATE=also-do-not-copy",
    "apps/web/src/nested.db": "private-data",
    ".data/app.db": "private-data",
    ".git/config": "private-remote",
    "uploads/private.txt": "private-upload",
    ".codex/config.toml": "[mcp_servers.context7]\n",
    ".codex/config.local.toml": "private-editor-settings",
  };
  for (const [name, value] of Object.entries(files)) {
    const path = resolve(source, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, value);
  }
  return source;
}

test("a derivative preserves base files and provenance while excluding local state", (t) => {
  const parent = mkdtempSync(resolve(tmpdir(), "starter-variant-"));
  try {
    const source = fixture(parent);
    trySymlink(
      t,
      resolve(source, ".env.local"),
      resolve(source, "apps/web/src/leaked-secret"),
    );
    const target = createVariant(
      "dashboard",
      resolve(parent, "dashboard"),
      source,
    );
    assert.equal(
      JSON.parse(readFileSync(resolve(target, "package.json"))).name,
      "dashboard",
    );
    assert.ok(existsSync(resolve(target, "pnpm-lock.yaml")));
    assert.ok(existsSync(resolve(target, "pnpm-workspace.yaml")));
    assert.equal(
      JSON.parse(readFileSync(resolve(target, "starter.config.json")))
        .baseVersion,
      "0.1.0",
    );
    assert.ok(existsSync(resolve(target, "apps/web/src/routes/index.tsx")));
    assert.ok(existsSync(resolve(target, "apps/api/src/server.ts")));
    assert.ok(
      existsSync(resolve(target, "packages/shared/src/permissions.ts")),
    );
    assert.ok(existsSync(resolve(target, ".env.example")));
    assert.ok(existsSync(resolve(target, "compose.dev.yaml")));
    assert.ok(existsSync(resolve(target, "agent.md")));
    assert.ok(existsSync(resolve(target, "AGENTS.md")));
    assert.ok(
      existsSync(resolve(target, ".agents/skills/dev-database/SKILL.md")),
    );
    assert.ok(existsSync(resolve(target, "compose.test.yaml")));
    for (const name of [
      ".env.local",
      "apps/api/.env.local",
      "apps/api/dist",
      "apps/api/node_modules",
      "apps/web/.output",
      "apps/web/src/.env.local",
      "apps/web/src/nested.db",
      "apps/web/src/leaked-secret",
      ".turbo",
      ".data",
      ".git",
      "uploads",
      ".codex/config.local.toml",
    ])
      assert.ok(!existsSync(resolve(target, name)), name);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("a derivative refuses overwrites, nested destinations, and paths through a symlink", () => {
  const parent = mkdtempSync(resolve(tmpdir(), "starter-variant-"));
  try {
    const source = fixture(parent);
    assert.throws(
      () => createVariant("dashboard", source, source),
      /already exists/,
    );
    assert.throws(
      () => createVariant("dashboard", resolve(source, "child"), source),
      /outside/,
    );
    // A junction is Windows' unprivileged directory link.
    symlinkSync(
      source,
      resolve(parent, "alias"),
      process.platform === "win32" ? "junction" : "dir",
    );
    assert.throws(
      () => createVariant("dashboard", resolve(parent, "alias/child"), source),
      /outside/,
    );
    assert.throws(
      () => createVariant("../invalid", resolve(parent, "new"), source),
      /Usage/,
    );
    assert.ok(!existsSync(resolve(source, "child")));
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("a project made from this repository carries none of the starter's own tooling", () => {
  const parent = mkdtempSync(resolve(tmpdir(), "starter-variant-"));
  try {
    const target = createVariant("sample-app", resolve(parent, "app"));
    for (const path of starterOnly)
      assert.ok(!existsSync(resolve(target, path)), path);
    const { scripts } = JSON.parse(
      readFileSync(resolve(target, "package.json")),
    );
    assert.ok(!("create:variant" in scripts) && !("test:setup" in scripts));
    const leftover =
      /create-variant|create:variant|test:setup|test-setup|variant\.test|derivative/i;
    const found = readdirSync(target, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name !== "pnpm-lock.yaml")
      .map((entry) => resolve(entry.parentPath, entry.name))
      .filter((path) => leftover.test(readFileSync(path, "utf8")));
    assert.deepEqual(found, []);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
