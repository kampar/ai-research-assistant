/**
 * Chat-completions backend for OpenAI-compatible endpoints that do not
 * implement the Assistants API (threads/runs/vector stores).
 *
 * The rest of the plugin consumes an `AssistantStream`-shaped object: it calls
 * `.on(event, handler)` and expects `messageCreated` / `messageDelta` /
 * `messageDone` / `textDone` / `error` / `end`. We synthesise those events from
 * a plain `/chat/completions` response so the existing UI keeps working.
 */
import { AIProvider, normalizeBaseURL } from "../providers"
import { routingFormat } from "../schemas/routing"

type Handler = (...args: any[]) => void

export interface ChatStreamLike {
  on(event: string, handler: Handler): ChatStreamLike
  once(event: string, handler: Handler): ChatStreamLike
  off(event: string, handler: Handler): ChatStreamLike
  abort(): ChatStreamLike
  finalMessage(): Promise<any>
}

/** Minimal event emitter matching the AssistantStream surface used by the UI. */
export class ChatStream implements ChatStreamLike {
  private handlers: Record<string, Handler[]> = {}
  private aborted = false
  private finished: () => void = () => {}
  private finishedPromise: Promise<any>

  constructor() {
    this.finishedPromise = new Promise((resolve) => {
      this.finished = () => resolve(undefined)
    })
  }

  on(event: string, handler: Handler) {
    ;(this.handlers[event] = this.handlers[event] || []).push(handler)
    return this
  }

  once(event: string, handler: Handler) {
    const wrapped = (...args: any[]) => {
      this.off(event, wrapped)
      handler(...args)
    }
    return this.on(event, wrapped)
  }

  off(event: string, handler: Handler) {
    this.handlers[event] = (this.handlers[event] || []).filter(
      (h) => h !== handler,
    )
    return this
  }

  emit(event: string, ...args: any[]) {
    for (const handler of [...(this.handlers[event] || [])]) {
      try {
        handler(...args)
      } catch (e) {
        console.error(`[aria] chat stream handler for "${event}" failed`, e)
      }
    }
  }

  abort() {
    this.aborted = true
    return this
  }

  isAborted() {
    return this.aborted
  }

  finalMessage() {
    return this.finishedPromise
  }

  /**
   * React mounts the bot message asynchronously, so a fast completion could
   * emit before anyone listens and the answer would be dropped. Wait for the
   * UI to subscribe before replaying.
   */
  async waitFor(event: string, timeoutMs = 5000) {
    const start = Date.now()
    while (
      !this.isAborted() &&
      !(this.handlers[event] || []).length &&
      Date.now() - start < timeoutMs
    ) {
      await Zotero.Promise.delay(20)
    }
  }

  finish() {
    this.finished()
  }
}

function textMessage(value: string): any {
  return {
    id: `msg_${Zotero.Utilities.randomString(20)}`,
    object: "thread.message",
    created_at: Math.floor(Date.now() / 1000),
    role: "assistant",
    status: "completed",
    content: [{ type: "text", text: { value, annotations: [] } }],
  }
}

/** Push a finished string through the stream as if it had been generated live. */
async function replayText(stream: ChatStream, text: string) {
  await stream.waitFor("messageCreated")
  if (stream.isAborted()) {
    return
  }
  stream.emit("messageCreated", textMessage(""))
  const chunkSize = 240
  for (let i = chunkSize; i < text.length; i += chunkSize) {
    if (stream.isAborted()) {
      return
    }
    stream.emit("messageDelta", {}, textMessage(text.slice(0, i)))
    await Zotero.Promise.delay(12)
  }
  const final = textMessage(text)
  stream.emit("messageDelta", {}, final)
  stream.emit("textDone", final.content[0].text, final)
  stream.emit("messageDone", final)
}

interface ChatMessage {
  role: "system" | "user" | "assistant"
  content: string
}

async function post(
  provider: AIProvider,
  path: string,
  body: any,
): Promise<any> {
  const url = `${normalizeBaseURL(provider.baseURL)}${path}`
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  }
  if (provider.apiKey) {
    headers.Authorization = `Bearer ${provider.apiKey}`
  }
  let xhr: any
  try {
    xhr = await Zotero.HTTP.request("POST", url, {
      headers,
      body: JSON.stringify(body),
      timeout: 120000,
      responseType: "text",
      successCodes: false,
    } as any)
  } catch (e: any) {
    throw new Error(`cannot reach ${url} (${e?.message || e})`)
  }
  const status: number = xhr.status
  const text: string = xhr.responseText || ""
  if (status < 200 || status >= 300) {
    let detail = text
    try {
      const json = JSON.parse(text)
      detail = json?.error?.message || json?.message || text
    } catch (e) {
      /* keep raw text */
    }
    const err: any = new Error(`HTTP ${status} from ${url}: ${detail}`)
    err.status = status
    throw err
  }
  try {
    return text ? JSON.parse(text) : {}
  } catch (e) {
    throw new Error(`${url} did not return JSON (got ${text.slice(0, 120)}…)`)
  }
}

/**
 * A single completion. Tries a strict JSON-schema response format first and
 * falls back to a plain completion when the endpoint rejects it (most proxies
 * only implement `json_object`, some implement neither).
 */
async function complete(
  provider: AIProvider,
  messages: ChatMessage[],
  options: { responseFormat?: any; model?: string; temperature?: number } = {},
): Promise<string> {
  const base: any = {
    model: options.model || provider.model,
    messages,
    temperature: options.temperature ?? 0.2,
    stream: false,
  }
  if (!base.model) {
    throw new Error(
      "No model selected for this provider. Open Aria settings and pick a model.",
    )
  }
  const attempts: any[] = []
  if (options.responseFormat) {
    attempts.push({ ...base, response_format: options.responseFormat })
    attempts.push({ ...base, response_format: { type: "json_object" } })
  }
  attempts.push(base)

  let lastError: any
  for (const body of attempts) {
    try {
      const json = await post(provider, "/chat/completions", body)
      const content = extractContent(json)
      if (typeof content === "string") {
        return content
      }
      lastError = new Error("completion returned no text content")
    } catch (e: any) {
      lastError = e
      // 400/422 means "unsupported parameter" — try the next shape.
      if (e?.status && e.status >= 400 && e.status < 500 && e.status !== 401) {
        continue
      }
      throw e
    }
  }
  throw lastError || new Error("completion failed")
}

function extractContent(json: any): string | undefined {
  const choice = json?.choices?.[0]
  const message = choice?.message || choice?.delta
  if (!message) {
    return undefined
  }
  if (typeof message.content === "string") {
    return message.content
  }
  if (Array.isArray(message.content)) {
    return message.content
      .map((part: any) => (typeof part === "string" ? part : part?.text || ""))
      .join("")
  }
  return undefined
}

/**
 * Models often wrap JSON in prose or a code fence. Extract the object and, if
 * the result still will not parse, fall back to a valid routing payload so the
 * answer is shown as plain text instead of silently vanishing.
 */
export function coerceRoutingJSON(text: string): string {
  const trimmed = text.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  const body = fenced ? fenced[1].trim() : trimmed
  try {
    JSON.parse(body)
    return body
  } catch (e) {
    /* fall through */
  }
  const start = body.indexOf("{")
  const end = body.lastIndexOf("}")
  if (start >= 0 && end > start) {
    const candidate = body.slice(start, end + 1)
    try {
      JSON.parse(candidate)
      return candidate
    } catch (e) {
      /* fall through */
    }
  }
  return JSON.stringify({ message: body, context: {}, workflows: [] })
}

/**
 * Chat-only endpoints cannot index documents, so a `qa` workflow (which needs
 * the vector-store path) would stall the UI. Keep search workflows, answer in
 * `message`.
 */
export function sanitizeRouting(json: string): string {
  try {
    const parsed = JSON.parse(json)
    if (Array.isArray(parsed.workflows)) {
      parsed.workflows = parsed.workflows.filter(
        (w: any) => w && w.type !== "qa",
      )
    }
    return JSON.stringify(parsed)
  } catch (e) {
    return json
  }
}

const ROUTING_INSTRUCTIONS = `You are Aria, a research assistant embedded in Zotero (a reference manager).
You receive the user's message together with a JSON snapshot of the library items, annotations and collections they referenced.

Always answer with a single JSON object that conforms to this JSON Schema:
%SCHEMA%

Rules:
- "message" is what the user sees. Answer their question directly when the provided metadata is enough. Use Markdown, and mention items by title and first author instead of inventing citation markers.
- "workflows" may be empty. Use {"type":"search"} when the user asks to find items.
- Never emit a "qa" workflow and never request full text: this endpoint cannot index documents. Answer in "message" instead.
- "context.query" mirrors any search conditions you prescribed; omit it otherwise.
- Never invent items. If the snapshot does not contain what is needed, say so in "message".
- Reply in the language of the user's message.`

export function routingSystemPrompt(): string {
  const schema = (routingFormat as any)?.json_schema?.schema
  let rendered = "{}"
  try {
    rendered = JSON.stringify(schema || {}, null, 0)
  } catch (e) {
    /* ignore */
  }
  return ROUTING_INSTRUCTIONS.replace("%SCHEMA%", rendered)
}

/** Routing answer as a stream of the JSON the UI parses. */
export function streamRouting(
  provider: AIProvider,
  userContent: string,
  statesSnapshot: string,
): ChatStream {
  const stream = new ChatStream()
  ;(async () => {
    try {
      const content = await complete(
        provider,
        [
          { role: "system", content: routingSystemPrompt() },
          { role: "user", content: `${statesSnapshot}Message: ${userContent}` },
        ],
        {
          responseFormat: (routingFormat as any)?.json_schema
            ? { type: "json_schema", json_schema: (routingFormat as any).json_schema }
            : undefined,
        },
      )
      await replayText(stream, sanitizeRouting(coerceRoutingJSON(content)))
    } catch (e: any) {
      stream.emit("error", e)
    } finally {
      stream.emit("end")
      stream.finish()
    }
  })()
  return stream
}

const QA_INSTRUCTIONS = `You are Aria, a research assistant embedded in Zotero.
Answer the question using only the supplied library excerpts. Cite the items you used by
their title and first author. If the excerpts do not contain the answer, say so plainly.
Answer in the language of the question, in Markdown, without inventing references.`

/** Collect a small, cheap context window from the user's library. */
async function gatherContext(question: string, limit = 6): Promise<string> {
  const snippets: string[] = []
  try {
    const search = new Zotero.Search()
    if (typeof (search as any).setLibraryID === "function") {
      ;(search as any).setLibraryID(Zotero.Libraries.userLibraryID)
    }
    search.addCondition("quicksearch-everything", "contains", question)
    const ids = await search.search()
    for (const id of ids.slice(0, limit)) {
      const item = Zotero.Items.get(id)
      if (!item) {
        continue
      }
      const creators = (item.getCreators() || [])
        .map((c: any) => `${c.firstName || ""} ${c.lastName || ""}`.trim())
        .join(", ")
      const year = item.getField("date")?.slice(0, 4) || ""
      const abstract = item.getField("abstractNote") || ""
      snippets.push(
        `- "${item.getField("title")}" — ${creators} ${year}\n  ${abstract.slice(0, 1200)}`,
      )
    }
  } catch (e) {
    console.error("[aria] context search failed", e)
  }
  return snippets.join("\n")
}

/** Answer a QA request with retrieved context. */
export function streamQA(
  provider: AIProvider,
  question: string,
): ChatStream {
  const stream = new ChatStream()
  ;(async () => {
    try {
      const context = await gatherContext(question)
      const user = context
        ? `Library excerpts:\n${context}\n\nQuestion: ${question}`
        : `No matching library entries were found.\n\nQuestion: ${question}`
      const content = await complete(provider, [
        { role: "system", content: QA_INSTRUCTIONS },
        { role: "user", content: user },
      ])
      await replayText(stream, content)
    } catch (e: any) {
      stream.emit("error", e)
    } finally {
      stream.emit("end")
      stream.finish()
    }
  })()
  return stream
}
