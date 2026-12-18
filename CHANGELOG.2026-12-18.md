# 0.9.0 — Zotero 10 port (2026-12-18)

Upstream Aria was last touched in April 2025 (Zotero 7.1 era) and its `main`
branch was left mid-refactor: the tip does not type-check and had never been
released. This update ports the last coherent state of the code to the current
Zotero release and makes the build reproducible.

Verified against **Zotero 10.0.10** (Firefox 140.17.0 ESR) on Linux, installed
as a packed `.xpi` from `build/aria.xpi`.

## Compatibility

- `addon/manifest.json`: `strict_min_version` `6.999` → `7.0`,
  `strict_max_version` `7.1.*` → `10.0.*`. The generated `update.json` /
  `update-beta.json` now advertise the same bounds.
- `zotero-plugin.config.ts`: esbuild target `firefox115` → `firefox140`
  (Zotero 8 moved to the Firefox 140 ESR base).
- `addon/bootstrap.js`: load the plugin script with
  `Services.scriptloader.loadSubScriptWithOptions(..., { allowUnsafeURL: true })`
  when available. Firefox 140 rejects `jar:file:` script URLs otherwise, and
  packed XPIs (e.g. one dropped into `profile/extensions/`) are loaded from
  `jar:file:`. `Cu.unload()` in `shutdown()` is now wrapped in try/catch so a
  failing unload cannot skip the rest of the teardown.

## Dependencies

- `zotero-types` `3.1.1` → `4.1.3` (Zotero 10 API typings).
- `zotero-plugin-toolkit` `4.1.1` → `7.0.0`. Toolkit 7 dropped `PromptManager`;
  it was instantiated but never used, so it is removed from `CustomToolkit`.
- `eslint` / `@eslint/js` → `9.39.5`, `typescript-eslint` → `8.76.0`. The old
  combination crashed ESLint 9 with
  `Cannot read properties of undefined (reading 'allowShortCircuit')`.
- `react` / `react-dom` `18.3.1` are now declared as dependencies. They were
  only present because `postinstall` copies `patches/react` and
  `patches/react-dom` into `node_modules`, so any install that skipped scripts
  produced a bundle that could not resolve `react`.
- `.npmrc` sets `allow-git=all`: `zotero-types@4` depends on `epubjs` from
  Zotero's GitHub fork, which npm >= 11 refuses to fetch by default.
- `zotero-plugin-scaffold` stays at `0.1.7`; it still builds correctly and the
  upgrade to `1.0.0-beta` changes the config API without fixing anything that
  affects this plugin.

## Bug fixes

- **Blank Aria window on a fresh install.** `Container` initialised its state
  with `JSON.parse(getPref("CURRENT_CONVERSATION"))`, but nothing ever writes
  that pref, so on a new profile the parse threw inside render and the dialog
  opened empty. `loadOrCreateConversation()` now falls back to a stored-or-new
  conversation (`generateConversationId()` added to `utils/identifiers.ts`).

## Build

- `npm run build` is now `zotero-plugin build`; the `tsc --noEmit` gate moved to
  `npm run typecheck`.
  Rationale: the upstream tip contains ~280 type-only errors left over from the
  abandoned 2025 refactor (dangling `langchain/*` type imports, half-renamed
  message/step types, dead `models/agents`, `models/vectorstore`,
  `typings/legacyMessages111.ts`). None of that code reaches the bundle —
  esbuild strips type-only imports and the dead modules are unreachable — so
  the build was never actually blocked by them; only the gate was.
  Making `typecheck` green means finishing upstream's refactor and is tracked
  as follow-up work.

## Verified

- `npm ci` → `npm run postinstall` → `npm run build` from a clean tree produces
  `build/aria.xpi` (2.9 MB) with `strict_max_version: 10.0.*`.
- In Zotero 10.0.10 with a fresh profile and the packed XPI installed:
  bootstrap `startup` runs, the plugin registers its preference pane and its
  toolbar button ("Launch Aria"), and the dialog renders the full UI (logo,
  prompt library, input box) with no `console.error` or uncaught exception in
  `-ZoteroDebugText` output.

## Known gaps

- The LLM features still call the OpenAI **Assistants** API
  (`openai.beta.threads.*`) with the legacy `gpt-4-0613` default. That is a
  product/API decision, not a Zotero compatibility issue, and was left as is.
- `npm run typecheck` still reports the pre-existing type errors described
  above.
