// The installer and the three shipped layouts, end to end against a throwaway app home.
// `herdr-app` is a stand-in on PATH that records its calls and does what the installer needs
// (layout.clone, layout.switch, check, status), so nothing here touches a real Herdr app.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const LAYOUTS = ["asks", "asks-terminals", "asks-classic"];
const OURS = ["asks", "tabs-asks", "spaces-asks", "sheet-side-asks"];
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const shipped = (name) => readJson(path.join(repo, "layouts", `${name}.json`));
const find = (node, pred) => { if (pred(node)) return node; for (const c of node.children ?? []) { const f = find(c, pred); if (f) return f; } return null; };
const all = (node, out = []) => { out.push(node); for (const c of node.children ?? []) all(c, out); return out; };
const modsOf = (layout) => all(layout).map((n) => n.content?.mod).filter(Boolean);
const sansOrigin = (layout) => { const { cloned_from, ...rest } = layout; return rest; };

const STUB = `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const home = process.env.HERDR_APP_HOME, a = process.argv.slice(2);
fs.appendFileSync(path.join(home, "calls.log"), JSON.stringify(a) + "\\n");
const arg = (n) => a[a.indexOf("--" + n) + 1];
const json = (p, d) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return d; } };
const sharedFile = path.join(home, "shared.json");
if (a[0] === "do" && process.env.STUB_WINDOW === "closed") { console.log('{"error":"no window"}'); process.exit(1); }
if (a[0] === "do" && a[1] === "layout.clone") {
  const copy = json(path.join(home, "layouts", arg("name") + ".json"));
  copy.cloned_from = { name: arg("name"), version: "9.9.9" };
  fs.writeFileSync(path.join(home, "layouts", arg("as") + ".json"), JSON.stringify(copy, null, 2));
  console.log('{"ok":true}');
} else if (a[0] === "do" && a[1] === "layout.switch") {
  fs.writeFileSync(sharedFile, JSON.stringify({ ...json(sharedFile, {}), layout: arg("name") }));
  console.log('{"ok":true}');
} else if (a[0] === "check") console.log("check passed: " + a[1]);
else if (a[0] === "status") console.log(JSON.stringify({ layout: json(sharedFile, {}).layout ?? "main", errors: [] }));
`;

// Herdr's own layouts, made from ours by undoing what the installer does.
const herdrMain = () => {
  const l = shipped("asks");
  find(l, (n) => n.content?.mod === "tabs-asks").content.mod = "sheet-tabs";
  find(l, (n) => n.content?.mod === "sheet-side-asks").content.mod = "sheet-side";
  const body = find(l, (n) => n.id === "panel-body");
  body.children = body.children.filter((c) => c.id !== "asks");
  return l;
};
const herdrTerminals = () => {
  const l = shipped("asks-terminals");
  const bar = find(l, (n) => n.content?.mod === "tabs-asks");
  bar.content = { mod: "terminals-bar" };
  const at = l.children.findIndex((c) => c.id === "work");
  l.children[at] = l.children[at].children.find((c) => c.id === "main");
  return l;
};
const herdrEarlier = () => {
  const l = shipped("asks-classic");
  find(l, (n) => n.content?.mod === "tabs-asks").content.mod = "tabs";
  find(l, (n) => n.content?.mod === "spaces-asks").content.mod = "spaces";
  const body = find(l, (n) => n.id === "panel-body");
  body.children = body.children.filter((c) => c.id !== "asks");
  return l;
};

function appHome(t, { layouts = {}, keys = { global: {} }, shown = "main" } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "asks-install-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const d of ["layouts", "mods", "bin"]) fs.mkdirSync(path.join(home, d));
  for (const [name, layout] of Object.entries(layouts)) fs.writeFileSync(path.join(home, "layouts", `${name}.json`), JSON.stringify(layout, null, 2));
  fs.writeFileSync(path.join(home, "keys.json"), JSON.stringify(keys, null, 2));
  fs.writeFileSync(path.join(home, "shared.json"), JSON.stringify({ layout: shown }));
  fs.writeFileSync(path.join(home, "bin", "herdr-app"), STUB, { mode: 0o755 });
  const install = (args = [], env = {}) => {
    const r = spawnSync(process.execPath, [path.join(repo, "install.mjs"), ...args], {
      encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: home, PATH: `${path.join(home, "bin")}${path.delimiter}${process.env.PATH}`, ...env },
    });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const calls = () => { try { return fs.readFileSync(path.join(home, "calls.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
  return {
    home, install, calls,
    layout: (name) => readJson(path.join(home, "layouts", `${name}.json`)),
    has: (...p) => fs.existsSync(path.join(home, ...p)),
    keys: () => readJson(path.join(home, "keys.json")),
    shown: () => readJson(path.join(home, "shared.json")).layout,
  };
}

test("shipped layouts: each has the Asks bar and panel, and only mods that exist here or in Herdr", () => {
  const files = fs.readdirSync(path.join(repo, "layouts")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
  assert.deepEqual(files, [...LAYOUTS].sort());
  for (const name of LAYOUTS) {
    const l = shipped(name), mods = modsOf(l);
    assert.equal(mods.filter((m) => m === "tabs-asks").length, 1, `${name}: one tabs-asks bar`);
    const panel = find(l, (n) => n.id === "panel"), body = find(panel, (n) => n.id === "panel-body" && n.type === "stack");
    assert.equal(body.children.filter((c) => c.id === "asks" && c.content.mod === "asks").length, 1, `${name}: one asks block in the panel stack`);
    assert.ok(body.children.some((c) => c.id === body.active), `${name}: the stack's active child exists`);
    for (const m of mods.filter((m) => /asks/.test(m))) assert.ok(fs.existsSync(path.join(repo, "mods", m, "main.js")), `${name}: mods/${m} is in this repo`);
  }
  assert.equal(find(shipped("asks"), (n) => n.id === "spaces").content.mod, "sheet-side-asks");
  assert.ok(find(shipped("asks"), (n) => n.id === "sheet"), "asks is the sheet look");
  assert.equal(find(shipped("asks"), (n) => n.id === "asks").content.props.bare, true);
  assert.equal(find(shipped("asks-terminals"), (n) => n.content?.mod === "tabs-asks").content.props.look, "terminals");
  assert.equal(find(shipped("asks-classic"), (n) => n.id === "spaces").content.mod, "spaces-asks");
  assert.equal(find(shipped("asks-classic"), (n) => n.id === "sheet"), null, "classic has no sheet");
});

test("repo: keys.json, the installer and the checker know every layout and mod", () => {
  const keys = readJson(path.join(repo, "keys.json"));
  for (const name of LAYOUTS) assert.equal(keys[`layout:${name}`]?.["cmd-shift-a"], "tabs-asks.toggle", `keys.json has layout:${name}`);
  const mods = fs.readdirSync(path.join(repo, "mods")).filter((d) => fs.existsSync(path.join(repo, "mods", d, "mod.json"))).sort();
  assert.deepEqual(mods, [...OURS].sort());
  const installer = fs.readFileSync(path.join(repo, "install.mjs"), "utf8"), checker = fs.readFileSync(path.join(repo, "scripts", "check-mods.sh"), "utf8");
  for (const m of mods) { assert.ok(installer.includes(`"${m}"`), `install.mjs copies ${m}`); assert.match(checker, new RegExp(`for m in.*\\b${m}\\b`), `check-mods.sh checks ${m}`); }
  const readme = fs.readFileSync(path.join(repo, "README.md"), "utf8");
  for (const name of LAYOUTS) assert.ok(readme.includes(`\`${name}\``), `README names ${name}`);
});

for (const [source, as, make] of [["main", "asks", herdrMain], ["terminals", "asks-terminals", herdrTerminals], ["earlier", "asks-classic", herdrEarlier]]) {
  test(`install --layout ${source} --as ${as}: patching Herdr's layout gives the shipped ${as}`, (t) => {
    const app = appHome(t, { layouts: { [source]: make() }, shown: source });
    const r = app.install(["--layout", source, "--as", as]);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(sansOrigin(app.layout(as)), sansOrigin(shipped(as)));
    assert.equal(app.layout(as).cloned_from.name, source);
    assert.deepEqual(make(), app.layout(source), "the source layout is left alone");
    assert.equal(app.keys()[`layout:${as}`]["cmd-shift-a"], "tabs-asks.toggle");
    assert.equal(app.shown(), as, "switched to the new layout");
    for (const m of OURS) assert.ok(app.has("mods", m, "main.js"), `mods/${m} copied`);
    assert.ok(!app.has("mods", "asks", "gpui-kit.d.ts") && !app.has("mods", "asks", "jsconfig.json"), "editor files are not copied");
  });
}

test("install with no arguments clones the shown layout as asks", (t) => {
  const app = appHome(t, { layouts: { main: herdrMain(), terminals: herdrTerminals() }, shown: "terminals" });
  assert.equal(app.install().code, 0);
  assert.equal(app.layout("asks").cloned_from.name, "terminals");
  assert.deepEqual(sansOrigin(app.layout("asks")), sansOrigin(shipped("asks-terminals")));
});

test("install --layout asks-classic takes the layout from this repo when Herdr has none of that name", (t) => {
  const app = appHome(t, { layouts: { main: herdrMain() } });
  const r = app.install(["--layout", "asks-classic", "--as", "asks-classic", "--no-switch"]);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(app.layout("asks-classic"), shipped("asks-classic"));
  assert.ok(!app.calls().some((c) => c[1] === "layout.clone" || c[1] === "layout.switch"), "no clone and, with --no-switch, no switch");
  assert.equal(app.shown(), "main");
  assert.deepEqual(app.calls().filter((c) => c[0] === "check").map((c) => path.basename(c[1])), ["asks", "tabs-asks", "spaces-asks"], "checks only the mods this layout uses");
});

test("install: all three side by side, and a second run changes nothing", (t) => {
  const app = appHome(t, { layouts: { main: herdrMain(), terminals: herdrTerminals() } });
  const runAll = () => { for (const [src, as] of [["main", "asks"], ["terminals", "asks-terminals"], ["asks-classic", "asks-classic"]]) { const r = app.install(["--layout", src, "--as", as, "--no-switch"]); assert.equal(r.code, 0, r.out); } };
  runAll();
  const snapshot = () => JSON.stringify([LAYOUTS.map((n) => app.layout(n)), app.keys()]);
  const first = snapshot();
  for (const name of LAYOUTS) assert.deepEqual(sansOrigin(app.layout(name)), sansOrigin(shipped(name)));
  runAll();
  assert.equal(snapshot(), first);
});

test("install with the window closed copies the layout file itself", (t) => {
  const app = appHome(t, { layouts: { main: herdrMain() } });
  fs.writeFileSync(path.join(app.home, "installed.json"), JSON.stringify({ version: "0.1.21" }));
  const r = app.install(["--layout", "main", "--as", "asks"], { STUB_WINDOW: "closed" });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(app.layout("asks").cloned_from, { name: "main", version: "0.1.21" });
  assert.deepEqual(sansOrigin(app.layout("asks")), sansOrigin(shipped("asks")));
  assert.match(r.out, /Could not switch layouts/);
});

test("install refuses an unknown layout, a layout without a tab bar, and a mod folder that is not Asks", (t) => {
  const app = appHome(t, { layouts: { main: herdrMain(), bare: { id: "root", type: "row", children: [{ id: "main", type: "block" }] } } });
  let r = app.install(["--layout", "nope", "--as", "x"]);
  assert.equal(r.code, 1); assert.match(r.out, /No layout named nope/);
  r = app.install(["--layout", "bare", "--as", "x"]);
  assert.equal(r.code, 1); assert.match(r.out, /no tab bar block/);

  const other = appHome(t, { layouts: { main: herdrMain() } });
  fs.mkdirSync(path.join(other.home, "mods", "asks"));
  fs.writeFileSync(path.join(other.home, "mods", "asks", "main.js"), "// someone else's mod\n");
  r = other.install();
  assert.equal(r.code, 1); assert.match(r.out, /mods\/asks exists and is not Asks/);
  assert.equal(fs.readFileSync(path.join(other.home, "mods", "asks", "main.js"), "utf8"), "// someone else's mod\n");
  assert.ok(!other.has("layouts", "asks.json"));
});

test("install keys: carries the source layout's keys, and leaves a taken cmd-shift-a alone", (t) => {
  const app = appHome(t, { layouts: { main: herdrMain() }, keys: { global: { "cmd-t": "tab.new" }, "layout:main": { "cmd-shift-m": "agents-marks.toggle" } } });
  assert.equal(app.install().code, 0);
  assert.deepEqual(app.keys()["layout:asks"], { "cmd-shift-m": "agents-marks.toggle", "cmd-shift-a": "tabs-asks.toggle" });
  assert.deepEqual(app.keys().global, { "cmd-t": "tab.new" });
  assert.ok(fs.readdirSync(app.home).some((f) => f.startsWith("keys.json.before-asks-")), "keys.json is backed up first");

  const taken = appHome(t, { layouts: { main: herdrMain() }, keys: { global: { "cmd-shift-a": "something.else" } } });
  const r = taken.install();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Not binding cmd-shift-a/);
  assert.equal(taken.keys()["layout:asks"]["cmd-shift-a"], undefined);
  assert.equal(taken.keys().global["cmd-shift-a"], "something.else");
});

test("install works in a home that has no keys.json yet", (t) => {
  const app = appHome(t, { layouts: { main: herdrMain() } });
  fs.rmSync(path.join(app.home, "keys.json"));
  const r = app.install();
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(app.keys(), { "layout:asks": { "cmd-shift-a": "tabs-asks.toggle" } });
});

test("uninstall of one layout keeps the mods while another Asks layout is installed", (t) => {
  const app = appHome(t, { layouts: { main: herdrMain(), terminals: herdrTerminals() } });
  app.install(["--layout", "main", "--as", "asks", "--no-switch"]);
  app.install(["--layout", "terminals", "--as", "asks-terminals"]);
  assert.equal(app.shown(), "asks-terminals");
  const r = app.install(["--uninstall", "--as", "asks-terminals"]);
  assert.equal(r.code, 0, r.out);
  assert.ok(!app.has("layouts", "asks-terminals.json"));
  assert.equal(app.keys()["layout:asks-terminals"], undefined);
  assert.equal(app.shown(), "terminals", "back on the layout it was cloned from");
  for (const m of OURS) assert.ok(app.has("mods", m, "main.js"), `mods/${m} stays: layout asks still uses the Asks mods`);
  assert.ok(app.has("layouts", "asks.json") && app.keys()["layout:asks"]);
  assert.match(r.out, /kept the Asks mods/i);
});

test("uninstall of the last Asks layout removes the layout, its keys and the mods, and nothing else", (t) => {
  const app = appHome(t, { layouts: { main: herdrMain() }, keys: { global: { "cmd-t": "tab.new" } } });
  fs.mkdirSync(path.join(app.home, "mods", "files"));
  fs.writeFileSync(path.join(app.home, "mods", "files", "main.js"), "// herdr's\n");
  app.install();
  const r = app.install(["--uninstall"]);
  assert.equal(r.code, 0, r.out);
  assert.ok(!app.has("layouts", "asks.json"));
  for (const m of OURS) assert.ok(!app.has("mods", m), `mods/${m} removed`);
  assert.ok(app.has("mods", "files", "main.js") && app.has("layouts", "main.json"));
  assert.deepEqual(app.keys(), { global: { "cmd-t": "tab.new" } });
  assert.equal(app.shown(), "main");
});
