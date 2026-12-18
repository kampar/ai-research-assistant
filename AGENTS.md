# AGENTS.2026-12-18.md

Working notes for coding agents (Claude Code, Codex, Kimi, Cursor, …) on this
repository. Read this before you touch anything; it records what the code
actually does today, which parts are fragile, and how to verify a change on a
real Zotero install instead of guessing.

Repo: `https://github.com/kampar/ai-research-assistant` (fork of
`lifan0127/ai-research-assistant`, AGPL-3.0-or-later, © Fan Li).
Plugin id `aria@apex974.com`, current version **0.11.0**, targets Zotero
**7.0 – 10.0.\*** on the Firefox 140 ESR base.

---

## 1. Ground rules

1. **Never commit `build/`, `node_modules/`, or a `.xpi`.** They are build
   output; the release process attaches the XPI to a GitHub release. Releases
   are made by pushing an annotated `v<version>` tag — CI then publishes the
   release *and* moves the rolling `release` tag that carries `update.json`,
   which is the path the add-on's `update_url` fetches.
2. **Never commit an API key.** `addon/prefs.js` ships placeholders on purpose
   (`YOUR_OPENAI_API_KEY`). Keys belong in the user's Zotero prefs, entered
   through the preferences pane.
3. Keep the AGPL header/attribution in `README.md`. This is a derivative work;
   removing the attribution is a licence violation, not a refactor.
4. `origin` is the *upstream* repo, `kampar` is ours. Do not push to `origin`.
   Default branch is `main` and tracks `kampar/main`.
5. Fix the thing you were asked to fix. No drive-by renames, dependency
   upgrades, or reformatting of files you did not need to touch.

---

## 2. Environment

```bash
node --version          # 24.x is what the project is built and tested with
npm ci
npm run postinstall     # REQUIRED: patch-package + patched react/react-dom copies
npm run build           # -> build/aria.xpi
```

- `npm ci` alone is not enough. Without `postinstall`, `react` and `react-dom`
  are the unpatched upstream renderers and the UI misbehaves in subtle ways.
- `.npmrc` contains `allow-git=all`; `epubjs` is a git dependency
  (`github:zotero/epub.js#a6139d5…`) and npm refuses to fetch it otherwise.

### Type checking is noisy — read this before you "fix" it

```bash
npm run typecheck   # ~280 pre-existing errors, on purpose
```

The upstream project was abandoned mid-refactor. Roughly 280 `tsc` errors live
in dead modules (`langchain/*` imports, `models/agents`, `models/vectorstore`,
unused workflow steps). **They never reach the bundle** — esbuild strips types
and the dead modules are not imported by the entry point.

Correct behaviour: record the count before your change, compare after, and make
sure your own files are clean. Do **not** try to drive it to zero; that refactor
is its own project and will silently change behaviour.

Corollary: **a successful `npm run build` is not evidence your code is correct.**
esbuild will happily package code that would throw at runtime. Test in Zotero.

---

## 3. Architecture map

```
src/index.ts
 └─ src/settings/config.ts        global setup, adds `addon` / `ztoolkit` globals
 └─ src/settings/hooks.ts         onStartup / onMainWindowLoad / onPrefsEvent
     ├─ src/settings/preferences.ts  preferences pane (AI providers UI lives here)
     └─ src/views/root.ts         toolbar button ("Launch Aria") + dialog window
         └─ src/views/Container.tsx  conversation shell, message submit
             ├─ src/hooks/useMessages.ts   reducer over message steps
             ├─ src/db/store.ts            step/action state machine
             └─ src/views/features/**      rendering (messages, actions, widgets)
```

Models and API access:

| Path | Role |
| --- | --- |
| `src/models/providers.ts` | Named provider configs (`PROVIDERS` pref JSON), `ACTIVE_PROVIDER`, legacy migration, base-URL normalisation |
| `src/apis/openai/catalog.ts` | `GET {baseURL}/models` discovery + `GET {baseURL}/assistants` capability probe (via `Zotero.HTTP`) |
| `src/models/assistant.ts` | OpenAI **Assistants** path: threads, runs, vector stores, file upload/index, `streamMessage` / `streamQA` / `streamTools` |
| `src/models/backends/chat.ts` | `/chat/completions` path for endpoints without the Assistants API |
| `src/models/schemas/routing.ts` | zod `RouteSchema` — the JSON the UI expects from routing |
| `src/apis/zotero/**` | Local Zotero search, citations, collections, item helpers |

### Two backends, one UI contract

Aria's UI does not call the network. It subscribes to an `AssistantStream`-like
object and reacts to events:

```
messageCreated -> messageDelta(delta, snapshot) -> textDone -> messageDone -> end
                                                (error on failure)
```

`BotMessage.tsx`, `QAAction.tsx` and friends rely on those exact event names and
on `snapshot.content[i].text.value` holding the accumulated text. **If you touch
streaming, keep this contract.**

Selection is in `ResearchAssistant.isChatOnly`:

- `provider.supportsAssistants === true` → Assistants path.
- `=== false` → chat-completions path.
- `undefined` (never probed) → chat path **unless** the provider carries
  assistant ids (`assistants.routing` / `assistants.file`).

That third rule exists because without assistant ids the Assistants path cannot
work, and guessing produced requests to `POST /v1/threads//messages`.

Consequences you must respect:

- Chat path has **no vector store**: no file indexing, no `file_search`, no
  `fulltext: true` QA. Routing prompts forbid `qa` workflows and
  `sanitizeRouting()` strips them if a model emits one anyway.
- Chat path QA uses `Zotero.Search` (`quicksearch-everything`) plus
  title/creators/abstract as context. Do not pretend it is retrieval over full
  text.
- Streaming on the chat path is **simulated**: one non-streaming completion,
  then replayed in chunks. `ChatStream.waitFor("messageCreated")` exists so a
  fast local model cannot emit before React subscribes — keep that wait.

### Preferences

- Pref prefix: `extensions.zotero.aria.` (`config.prefsPrefix`).
- `PROVIDERS` = JSON array of `{id, name, baseURL, apiKey, model, models[],
  assistants{}, supportsAssistants}`. `ACTIVE_PROVIDER` = id.
- Legacy `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL` /
  `ASSISTANT_*` are migrated on first run by `ensureProviders()` and kept as a
  fallback. Do not delete them without a migration.
- Historical bug worth remembering: `OPENAI_BASE_URL` was read only by a dead
  LangChain module, so the SDK client always talked to api.openai.com. The
  client is now built from the active provider in `ResearchAssistant`.

---

## 4. Verifying on a real Zotero

Zotero 10 is a Firefox 140 ESR app; the XPIs are ordinary WebExtensions with a
bootstrap. Two ways to test.

### 4.1 Throwaway profile (safe, repeatable)

```bash
SC=/tmp/aria-test
rm -rf "$SC/zp" "$SC/zdata"; mkdir -p "$SC/zp/extensions"
cp build/aria.xpi "$SC/zp/extensions/aria@apex974.com.xpi"
zotero -profile "$SC/zp" -no-remote
```

- The addon is imported as a *foreign install* and may land with
  `userDisabled: true` in `extensions.json`; fix and restart:
  `python3 -c "import json;p='$SC/zp/extensions.json';d=json.load(open(p));[…]"`,
  or just flip it by hand.
- Process names: the launcher is `zotero`, the actual process is
  **`zotero-bin`**. `pgrep -f "zotero"` will match your own shell — kill by
  `ps -eo pid,args | grep "[z]otero-bin" | awk '{print $1}'`.
- A killed instance leaves `zp/lock` and `zp/.parentlock` behind; the next
  launch silently exits because the profile looks in use. Delete both.
- Zotero's `extensions.json` version field lags behind a replaced XPI. Verify
  the artifact instead: `unzip -p build/aria.xpi manifest.json`.

### 4.2 Reading behaviour from the log

`zotero -profile … -no-remote 2>&1 | tee run.log` prints plugin console output.
Useful greps: `Calling bootstrap method 'startup'`, `TypeError`,
`ReferenceError`, `Bot message`, `stream`.

### 4.3 Instrumented copy of the tree (for backend work)

UI automation is unreliable (see traps). To exercise model code deterministically:

1. `tar -c --exclude=node_modules --exclude=.git --exclude=build . | tar -x -C $SCRATCH/probe`
   and symlink `node_modules`.
2. Inject a probe at the end of `onStartup()` in `src/settings/hooks.ts` of the
   **copy**: call the function under test, collect results, then
   `await Zotero.File.putContentsAsync("/tmp/result.json", JSON.stringify(out))`.
3. `npm run build`, install, launch, read the JSON.
4. Throw the copy away. Never leave probe code in the real tree.

For network code, run a local OpenAI-shaped mock on `127.0.0.1:PORT` and point a
provider at it. Recommended mock behaviour: return `400` for
`response_format: json_schema` (proves the `json_object` → plain fallback), list
two models on `GET /models`, `404` on `/assistants`, and echo whether the
request carried a bearer token.

---

## 5. Traps that have already cost someone a day

1. **`jar:file:` script loading.** Packed XPIs load scripts from `jar:file:`,
   which Firefox 140 rejects unless loaded with
   `Services.scriptloader.loadSubScriptWithOptions(uri, { target, allowUnsafeURL: true })`.
   See `addon/bootstrap.js`.
2. **Empty thread ids.** Conversations persist `metadata.threadId`; nothing used
   to create one. Always go through `ResearchAssistant.ensureThread()`.
3. **`compatibility` bounds.** Bump `strict_max_version` in `addon/manifest.json`
   when Zotero moves; the generated `update.json` follows automatically.
4. **`PromptManager` does not exist** in `zotero-plugin-toolkit@7`; it was
   removed from `CustomToolkit`. Do not re-add it.
5. **react-mentions composer ignores synthetic input.** Setting
   `textarea.value` + dispatching `input`/`keydown` does not submit a message.
   Test the backend directly and ask a human to click Send.
6. **Assistant ids are per account.** A provider with ids from another account
   will 404. Probe `/assistants` and store ids per provider.
7. **`Zotero.HTTP.request` uses `successCodes: false`** in our code so we can
   read 4xx bodies. If you drop that, error messages become useless.
8. **Don't run `npm update`.** `package-lock.json` is curated; the toolkit/types
   versions are pinned to work with Zotero 10 typings.

---

## 6. Conventions

- Formatting: `npm run lint` (`prettier --write .` + `eslint --fix`). Run it on
  the files you touched; do not reformat the world.
- Waits in plugin code: `await Zotero.Promise.delay(ms)`, not `setTimeout` in
  UI-critical paths (it survives window close badly).
- Logging: `log()` helpers from `src/utils/loggers.ts` with a namespace
  (`assistant`, `action`, `workflow`); raw `console.log` only in probes.
- Changelog: one file per working day, `CHANGELOG.YYYY-MM-DD.md`, newest entry
  on top, sections `Fixed` / `Added` / `Changed` / `Verified` / `Limitations`.
  Say what was actually executed, not what "should" work.
- Version bump: `npm version <x.y.z> --no-git-tag-version`, then rebuild so
  `manifest.json` and `update.json` agree.

---

## 7. Definition of done

- [ ] `npm run build` succeeds and `build/aria.xpi` contains the expected
      `manifest.json` version/bounds (`unzip -p build/aria.xpi manifest.json`).
- [ ] `npm run typecheck` error count did **not** go up; your own files are clean.
- [ ] The plugin loads in a throwaway Zotero profile: startup line in the log,
      no `TypeError` / `ReferenceError`.
- [ ] The behaviour you changed was exercised for real — a probe, a mock server,
      or a described manual click path. State which in the changelog.
- [ ] No secrets, no `build/`, no `node_modules/` in the diff.
- [ ] Changelog entry written, with limitations spelled out.

---

## 8. Prompts that work well on this repo

> Map only, don't edit: trace how a user message travels from
> `Container.tsx` to the provider, listing each function and pref involved.

> Add X. First read `src/models/providers.ts`, `src/models/assistant.ts` and
> `src/models/backends/chat.ts`, then state which backend your change touches
> and why. Do not modify the `AssistantStream` event contract.

> Before changing anything: run `npm run typecheck`, save the count, and tell me
> which of the errors are in files you intend to edit.

> Verify with a probe build in a copied tree (see AGENTS §4.3) and paste the
> JSON output. If you cannot verify it, say so instead of describing intent.
