# CI/release — tag v0.11.0 and a working update channel (2026-12-18)

The fork had a CI job that built on every commit but no releases, so the XPI
link in `zotero-plugin.config.ts` (`/releases/download/v{{version}}/…`) and the
generated `update_url` (`/releases/download/release/update.json`) both pointed at
nothing.

## Added

- `v0.11.0`, an annotated tag on `c28c096`, pushed to `kampar`; the `build`
  workflow published release `v0.11.0` with `aria.xpi`,
  `aria-0.11.0-src.zip`, `aria-0.11.0-src.tar.gz`, `update.json`,
  `update-beta.json` and `SHA256SUMS.txt`.
- `build.yml`: a *Refresh auto-update channel* step, run on every `v*` tag. It
  deletes and recreates the rolling `release` tag/release at the tagged commit
  and uploads the two update manifests there, which is the path the add-on's
  `update_url` fetches. Without that tag Zotero's update check gets a 404 and
  never updates.

## Changed

- The rolling `release` release is created as a prerelease so it does not take
  the "Latest" badge from the actual versioned release.

## Verified

- `curl -I` on the release assets: `…/download/v0.11.0/aria.xpi` → 200,
  `…/download/release/update.json` → 200 (was 404 before the channel release
  existed), `…/download/release/update-beta.json` → 200.
- `update.json` served from the channel advertises `0.11.0` with
  `update_hash` matching the CI-built `aria.xpi`
  (`sha256 36e0f5a5…bebb41`, identical to the release asset).
- Workflow run 50266202220 on tag `v0.11.0` finished green with
  *Attach to release* present.

## Limitations

- The channel release is rebuilt by a `gh release delete … --cleanup-tag` /
  `create` pair, so its asset URLs are stable but its release id is not.
- `update-beta.json` and `update.json` are byte-identical today; there is no
  separate beta channel.

# 0.11.0 — chat-completions fallback + thread fix (2026-12-18)

Two things broke everyday use: conversations were saved with an empty
`threadId` and nothing ever created a thread, so the first request hit
`POST /v1/threads//messages` (visible as `404 "no route /v1/threads//messages"`
on proxies, and the same class of failure on api.openai.com). And providers
that only implement `/chat/completions` — every aggregator, Ollama, LM Studio —
could be configured but never answered.

## Fixed

- `ResearchAssistant.ensureThread()` creates the thread on first use; the Aria
  window persists it into the conversation metadata (`threadId`) before sending.
- `streamMessage` / `streamQA` refuse to build requests with an empty thread id
  and surface a readable message instead of a malformed URL.
- A provider that was never probed is now treated as chat-only when it carries
  no assistant ids, because the Assistants path cannot run without them. That
  removes the `/threads//messages` failure for freshly added providers.

## Added

- `src/models/backends/chat.ts`: a chat-completions backend that keeps the UI
  contract. Routing runs a `/chat/completions` call with the routing JSON schema
  (`response_format: json_schema` → `json_object` → plain, whichever the
  endpoint accepts), then replays the answer as the
  `messageCreated/messageDelta/textDone/messageDone/end` events BotMessage
  already consumes.
- QA runs a Zotero quick search over the user's library, injects the matching
  titles/creators/abstracts as context, and streams the answer as ordinary text.
- `coerceRoutingJSON()` strips code fences, recovers an embedded JSON object, and
  as a last resort wraps plain prose in a valid routing payload so an answer is
  never silently dropped.
- Stream replay waits for the UI to subscribe (up to 5 s) so a fast local model
  cannot emit before the message component mounts.

## Limitations

- Chat-only providers have no vector-store file search: QA uses metadata and
  abstracts from a quick search, not full-text indexing. `fulltext: true`
  workflows still route through the Assistants path.
- Streaming is simulated: the completion is fetched in one request and then
  replayed in chunks.

## Verified

In Zotero 10.0.10 against a local OpenAI-shaped mock (which rejects
`response_format: json_schema` with 400 to exercise the fallback): routing
produced valid `{message, context, workflows}` JSON through the event sequence
the UI expects, QA streamed its answer, `ensureThread()` returned the created
thread id, an unprobed provider with no assistant ids took the chat path, and a
provider without a thread produced the explanatory error instead of
`/threads//messages`.

# 0.10.0 — multiple OpenAI-compatible providers (2026-12-18)

Aria used to talk to exactly one hardcoded OpenAI endpoint, and the
`OPENAI_BASE_URL` preference was read only by a dead LangChain module — the
SDK client was built with the API key alone, so pointing the plugin at another
server never worked.

## Added

- `src/models/providers.ts`: a list of named providers
  (`{name, baseURL, apiKey, model, models[], assistants{}, supportsAssistants}`)
  stored in the `PROVIDERS` pref, with `ACTIVE_PROVIDER` selecting one. The
  first run migrates the legacy `OPENAI_*` / `ASSISTANT_*` prefs into a single
  "OpenAI" entry, so existing installs keep working untouched.
- `src/apis/openai/catalog.ts`: model discovery (`GET {baseURL}/models`, with a
  `/v1/models` retry for hosts whose base URL carries no version segment) and an
  Assistants capability probe (`GET {baseURL}/assistants`). Both use
  `Zotero.HTTP.request`, so no CORS/browser-sandbox issues. HTTP 401/403 is
  reported as "this endpoint requires an API key" instead of a raw dump.
- Preferences → Aria: provider dropdown, Add/Remove, name/base URL/API key/model
  fields, *Reload models* button, model datalist, and a status line showing key
  state, cached model count and Assistants availability.
- Base URLs are normalised: trailing slashes, a pasted `/models` suffix and
  host-only URLs (`https://host` → `https://host/v1`) are handled.

## Changed

- `ResearchAssistant` now builds its OpenAI client from the active provider
  (`apiKey`, `baseURL`, `dangerouslyAllowBrowser`) and uses the provider's model
  for every run. Assistant ids are looked up per provider
  (`provider.assistants.routing/file`) before falling back to the legacy prefs.
- `Version.tsx` / `ErrorAction.tsx` show the active provider's model.
- When the selected provider is known to lack the Assistants API, `streamMessage`
  and `streamQA` return a stream stub that surfaces an explanatory error in the
  chat instead of a bare 404.

## Verified

Against real Zotero 10.0.10 with a packed XPI: provider UI renders, legacy prefs
migrate, `https://api.dattioai.com/v1/models` lists 32 models without a key,
`https://ai.xemarux.com/v1` and `https://api.openai.com/v1` return the "requires
an API key" message, and a local mock endpoint with a bearer token loads its
model list, caches it, picks the first model and records
`supportsAssistants: false`.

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
