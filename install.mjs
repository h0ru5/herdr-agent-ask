#!/usr/bin/env node
// Installs the Asks mods into the Herdr desktop app, clones the shown layout as `asks` with
// the Asks panel and tab-bar button, and binds cmd-shift-a. Idempotent; --uninstall reverses it.
// Works on Herdr's main layout (built on sheet-tabs and sheet-side, 0.1.19 on), on its Terminals
// layout (terminals-bar, no sidebar and no panel: one is added) and on layouts of the earlier
// look (tabs and spaces). To keep more than one, run it once for each:
//   node install.mjs --layout main --as asks
//   node install.mjs --layout terminals --as asks-terminals
//   node install.mjs --layout asks-classic --as asks-classic   (the earlier look, from this repo)
//   node install.mjs [--layout <source>] [--as asks] [--no-switch] [--uninstall]
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const HOME = process.env.HERDR_APP_HOME || path.join(os.homedir(), ".config", "herdr-app");
const MODS = ["asks", "tabs-asks", "spaces-asks", "sheet-side-asks"];
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const AS = opt("--as", "asks");
const KEY = "cmd-shift-a", ACTION = "tabs-asks.toggle";

const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return d; } };
const writeJson = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2) + "\n");
const app = (...a) => { try { return execFileSync("herdr-app", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { return e.stdout || e.stderr || String(e); } };
const run = (cmd, params) => { const out = app("do", cmd, ...Object.entries(params).flatMap(([k, v]) => [`--${k}`, String(v)])); if (out.includes('"error"')) throw new Error(`${cmd}: ${out.trim()}`); return out; };
const find = (node, pred) => { if (!node) return null; if (pred(node)) return node; for (const c of node.children ?? []) { const f = find(c, pred); if (f) return f; } return null; };
// Our folders: the panel and tab bar carry state.js + asks.svg; the spaces clone says so in its header.
const ours = (dir) => (fs.existsSync(path.join(dir, "state.js")) && fs.existsSync(path.join(dir, "asks.svg")))
  || (() => { try { return /asks\.state|herdr-agent-ask|herdr-openqn/.test(fs.readFileSync(path.join(dir, "main.js"), "utf8").slice(0, 800)); } catch { return false; } })();

if (!fs.existsSync(HOME)) { console.error(`No Herdr app home at ${HOME}. Open the Herdr app once first.`); process.exit(1); }
const shared = readJson(path.join(HOME, "shared.json"), {});
const layoutFile = path.join(HOME, "layouts", `${AS}.json`);
const keysFile = path.join(HOME, "keys.json");

if (flag("--uninstall")) {
  const existing = readJson(layoutFile, null);
  const back = existing?.cloned_from?.name ?? "main";
  if (shared.layout === AS) run("layout.switch", { name: back });
  if (existing) fs.rmSync(layoutFile);
  // The mods are shared: they stay while another layout still has the Asks bar.
  const users = fs.readdirSync(path.join(HOME, "layouts")).filter((f) => f.endsWith(".json"))
    .filter((f) => find(readJson(path.join(HOME, "layouts", f), null), (n) => n.content?.mod === "tabs-asks")).map((f) => f.slice(0, -5));
  if (!users.length) for (const m of MODS) { const d = path.join(HOME, "mods", m); if (fs.existsSync(d) && ours(d)) fs.rmSync(d, { recursive: true }); }
  const keys = readJson(keysFile, {});
  delete keys[`layout:${AS}`];
  writeJson(keysFile, keys);
  console.log(users.length
    ? `Removed the ${AS} layout and its keys. Kept the Asks mods: ${users.join(", ")} still ${users.length > 1 ? "use" : "uses"} them. Shown layout: ${back}.`
    : `Removed the ${AS} layout, the Asks mods and their keys. Shown layout: ${back}.`);
  process.exit(0);
}

// 1. Mods. Only ever replace folders that are ours.
for (const m of MODS) {
  const src = path.join(here, "mods", m), dst = path.join(HOME, "mods", m);
  if (fs.existsSync(dst) && !ours(dst)) { console.error(`mods/${m} exists and is not Asks. Move it aside first.`); process.exit(1); }
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true, filter: (p) => !/gpui-kit\.d\.ts$|jsconfig\.json$/.test(p) });
}
console.log(`Copied mods: ${MODS.join(", ")}`);

// 2. Layout: clone the shown one (or --layout) unless our clone is already there.
let source = opt("--layout", null);
let layout = readJson(layoutFile, null);
if (!layout) {
  source ??= shared.layout && shared.layout !== AS ? shared.layout : "main";
  // A layout this repo ships and Herdr does not (asks-classic): take the file from here.
  const shipped = path.join(here, "layouts", `${source}.json`);
  const installed = fs.existsSync(path.join(HOME, "layouts", `${source}.json`));
  if (!installed && !fs.existsSync(shipped)) { console.error(`No layout named ${source}.`); process.exit(1); }
  if (!installed) { fs.mkdirSync(path.dirname(layoutFile), { recursive: true }); fs.copyFileSync(shipped, layoutFile); }
  else try { run("layout.clone", { name: source, as: AS }); }
  catch (e) {
    // The window is closed: copy the file ourselves.
    const copy = readJson(path.join(HOME, "layouts", `${source}.json`), null);
    copy.cloned_from = { name: source, version: readJson(path.join(HOME, "installed.json"), {}).version ?? "unknown" };
    writeJson(layoutFile, copy);
  }
  layout = readJson(layoutFile, null);
  if (!layout) { console.error("Could not clone the layout."); process.exit(1); }
  console.log(installed ? `Cloned layout ${source} as ${AS}` : `Copied this repo's layout ${source} as ${AS}`);
} else source ??= layout.cloned_from?.name ?? "main";

// 3. Patch: tab bar → tabs-asks (it draws either look); spaces list → the clone with a count
//    pill per space (spaces-asks, or sheet-side-asks in the new look); panel-body stack gets
//    an asks block, bare like its neighbours when they are.
const modOf = (n) => n.content?.mod;
const tabs = find(layout, (n) => ["tabs", "sheet-tabs", "terminals-bar", "tabs-asks"].includes(modOf(n)));
if (!tabs) { console.error("This layout has no tab bar block (content.mod = tabs, sheet-tabs or terminals-bar); Asks needs one for its button."); process.exit(1); }
const sheet = modOf(tabs) === "sheet-tabs" || Boolean(find(layout, (n) => n.id === "sheet"));
const terminals = modOf(tabs) === "terminals-bar" || tabs.content.props?.look === "terminals";
tabs.content.mod = "tabs-asks";
if (terminals) {
  tabs.content.props = { ...tabs.content.props, look: "terminals" };
  // Terminals has no side panel: put the terminals and a hidden one in a row.
  if (!find(layout, (n) => n.id === "panel")) {
    const at = layout.children.findIndex((c) => c.id === "main"), pane = layout.children[at]?.content?.pane ?? {};
    if (at < 0) { console.error("This Terminals layout has no `main` block at its root; cannot add the panel."); process.exit(1); }
    const card = { radius: pane.radius ?? 12, background: pane.background ?? "#17191c", border: pane.border?.color ?? "#24272b" };
    layout.children[at] = { id: "work", type: "row", gap: layout.gap ?? 8, children: [layout.children[at], {
      id: "panel", type: "column", hidden: true, size: { px: 368 }, min: 280, max: 900,
      children: [{ id: "panel-body", type: "stack", active: "asks", children: [{ id: "asks", type: "block", content: { mod: "asks", props: { card } } }] }],
    }] };
  }
}
const spacesBlock = sheet
  ? find(layout, (n) => ["sheet-side", "sheet-side-asks"].includes(modOf(n)) && n.content.props?.part === "spaces")
  : find(layout, (n) => ["spaces", "spaces-asks"].includes(modOf(n)));
const spacesMod = sheet ? "sheet-side-asks" : "spaces-asks";
if (spacesBlock) spacesBlock.content.mod = spacesMod;
else if (!terminals) console.warn("This layout has no spaces list; skipping the per-space count.");
const body = find(layout, (n) => n.id === "panel-body" && n.type === "stack");
const panel = find(layout, (n) => n.id === "panel");
if (!body || !panel) { console.error("This layout has no right-hand panel stack (ids panel / panel-body); Asks needs one."); process.exit(1); }
const bare = body.children.some((c) => c.content?.props?.bare === true);
if (!body.children.some((c) => c.id === "asks")) body.children.push({ id: "asks", type: "block", content: bare ? { mod: "asks", props: { bare: true } } : { mod: "asks" } });
writeJson(layoutFile, layout);
console.log(`Patched layouts/${AS}.json (${sheet ? "main look" : terminals ? "Terminals" : "earlier look"}): tab bar uses tabs-asks${spacesBlock ? `, spaces list uses ${spacesMod}` : ""}, panel stack has asks (width ${panel.size?.px ?? "?"}px, max ${panel.max ?? "?"}px, same as Files)`);

// 4. Keys: our section, carrying the source layout's keys along (e.g. herdr-marks' cmd-shift-m).
const keys = readJson(keysFile, {});
if (fs.existsSync(keysFile)) fs.copyFileSync(keysFile, `${keysFile}.before-asks-${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}`);
const section = { ...(keys[`layout:${source}`] ?? {}), ...(keys[`layout:${AS}`] ?? {}) };
const taken = Object.entries(keys.global ?? {}).concat(Object.entries(section)).find(([k, v]) => k === KEY && v !== ACTION);
if (taken) console.warn(`Not binding ${KEY}: it already runs ${taken[1]}. Add "${KEY}": "${ACTION}" under "layout:${AS}" yourself.`);
else section[KEY] = ACTION;
keys[`layout:${AS}`] = section;
writeJson(keysFile, keys);
console.log(`Keys: layout:${AS} → ${JSON.stringify(section)}`);

// 5. Check the mods, then show the layout.
let bad = false;
for (const m of MODS.filter((m) => m === "asks" || m === "tabs-asks" || (spacesBlock && m === spacesMod))) {
  const out = app("check", path.join(HOME, "mods", m));
  const ok = !/error/i.test(out) || /"errors":\s*\[\]/.test(out);
  console.log(`check ${m}: ${ok ? "ok" : out.trim()}`);
  bad ||= !ok;
}
if (bad) process.exit(1);
if (!flag("--no-switch")) { try { run("layout.switch", { name: AS }); console.log(`Switched to layout ${AS}`); } catch (e) { console.warn(`Could not switch layouts (is the window open?): ${e.message}`); } }
const status = readJson(null, null) ?? (() => { try { return JSON.parse(app("status")); } catch { return null; } })();
if (status) console.log(`Status: layout=${status.layout} errors=${JSON.stringify(status.errors)}`);
console.log("Done. Click Asks in the tab bar, or press cmd-shift-a.");
