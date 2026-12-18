/**
 * Model catalog + capability probes for OpenAI-compatible endpoints.
 *
 * Listing models is a plain `GET {baseURL}/models`. Some providers answer it
 * without credentials, most require a bearer token, so callers get a typed
 * error telling the user which one happened.
 */
import { AIProvider, normalizeBaseURL } from "../../models/providers"

export class ProviderHTTPError extends Error {
  status: number
  url: string

  constructor(status: number, url: string, body: string) {
    super(
      status === 401 || status === 403
        ? `HTTP ${status}: this endpoint requires an API key.`
        : `HTTP ${status} from ${url}${body ? `: ${body.slice(0, 200)}` : ""}`,
    )
    this.name = "ProviderHTTPError"
    this.status = status
    this.url = url
  }
}

export interface RequestOptions {
  method?: "GET" | "POST"
  body?: string
  timeout?: number
}

async function request(
  provider: AIProvider,
  url: string,
  { method = "GET", body, timeout = 20000 }: RequestOptions = {},
): Promise<any> {
  const headers: Record<string, string> = { Accept: "application/json" }
  if (provider.apiKey) {
    headers.Authorization = `Bearer ${provider.apiKey}`
  }
  if (body) {
    headers["Content-Type"] = "application/json"
  }
  let xhr: any
  try {
    xhr = await Zotero.HTTP.request(method, url, {
      headers,
      body,
      timeout,
      responseType: "text",
      successCodes: false,
    } as any)
  } catch (e: any) {
    const msg = (e && e.message) || String(e)
    throw new Error(`cannot reach ${url} (${msg})`)
  }
  const status: number = xhr.status
  const text: string = xhr.responseText || ""
  if (status < 200 || status >= 300) {
    throw new ProviderHTTPError(status, url, text)
  }
  try {
    return text ? JSON.parse(text) : {}
  } catch (e) {
    throw new Error(`${url} did not return JSON (got ${text.slice(0, 80)}…)`)
  }
}

function baseURL(provider: AIProvider): string {
  return normalizeBaseURL(provider.baseURL)
}

/** Candidate URLs for the model catalog, in priority order. */
function modelUrls(provider: AIProvider): string[] {
  const base = baseURL(provider)
  const urls = [`${base}/models`]
  // Proxy that only documents /v1/models even when base has no version segment
  if (!/\/v\d+$/i.test(base)) {
    urls.push(`${base}/v1/models`)
  }
  return urls
}

export async function listModels(provider: AIProvider): Promise<string[]> {
  const errors: string[] = []
  for (const url of modelUrls(provider)) {
    try {
      const json = await request(provider, url)
      const entries: any[] = Array.isArray(json?.data)
        ? json.data
        : Array.isArray(json?.models)
          ? json.models
          : []
      const ids = entries
        .map((entry) => (typeof entry === "string" ? entry : entry?.id || entry?.name))
        .filter((id): id is string => typeof id === "string" && id.length > 0)
      if (ids.length === 0) {
        errors.push(`${url}: no models returned`)
        continue
      }
      return Array.from(new Set(ids)).sort((a, b) => a.localeCompare(b))
    } catch (e: any) {
      errors.push(e?.message || String(e))
      // A 401/403 will not be fixed by another URL
      if (e instanceof ProviderHTTPError && (e.status === 401 || e.status === 403)) {
        break
      }
    }
  }
  throw new Error(errors.join("; ") || "unable to list models")
}

/**
 * Whether the endpoint exposes the Assistants API Aria needs.
 * `undefined` = could not tell (network error / unexpected status).
 */
export async function probeAssistants(
  provider: AIProvider,
): Promise<boolean | undefined> {
  const url = `${baseURL(provider)}/assistants?limit=1`
  try {
    await request(provider, url, { timeout: 15000 })
    return true
  } catch (e: any) {
    if (e instanceof ProviderHTTPError) {
      if (e.status === 404 || e.status === 405 || e.status === 400) {
        return false
      }
      return undefined
    }
    return undefined
  }
}

/** Small non-destructive round-trip used by the "Test" button. */
export async function testProvider(provider: AIProvider): Promise<string> {
  const models = await listModels(provider)
  const assistants = await probeAssistants(provider)
  const suffix =
    assistants === true
      ? "Assistants API available."
      : assistants === false
        ? "Assistants API NOT available (chat-completions only)."
        : "Assistants API status unknown."
  return `${models.length} model(s) listed. ${suffix}`
}

export { request as providerRequest }
