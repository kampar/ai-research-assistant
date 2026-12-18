/**
 * Multi-provider configuration for OpenAI-compatible endpoints.
 *
 * A provider is a named { baseURL, apiKey, model } triple. Several can be
 * stored; exactly one is active at a time and is used for every API call.
 */
import { getPref, setPref } from "../utils/prefs"

export interface AssistantIds {
  routing?: string
  file?: string
}

export interface AIProvider {
  id: string
  name: string
  baseURL: string
  apiKey: string
  model: string
  /** Models returned by `GET {baseURL}/models`, cached for the picker. */
  models?: string[]
  /** OpenAI assistant ids created for this provider (assistants are per account). */
  assistants?: AssistantIds
  /** Cached result of probing `GET {baseURL}/assistants`. */
  supportsAssistants?: boolean
  createdAt?: string
}

export const DEFAULT_BASE_URL = "https://api.openai.com/v1"
export const DEFAULT_MODEL = "gpt-4o"
export const PLACEHOLDER_KEY = "YOUR_OPENAI_API_KEY"

/**
 * Accepts sloppy input such as `https://ai.example.com/v1/`,
 * `https://ai.example.com/v1/models` or `https://ai.example.com`.
 */
export function normalizeBaseURL(raw: string | undefined | null): string {
  let url = (raw || "").trim().replace(/\/+$/, "")
  if (!url) {
    return DEFAULT_BASE_URL
  }
  url = url.replace(/\/models$/i, "")
  url = url.replace(/\/+$/, "")
  // Host without a version segment: most proxies expect /v1
  if (/^https?:\/\/[^/]+$/i.test(url)) {
    url += "/v1"
  }
  return url
}

export function generateProviderId(): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `provider-${Date.now().toString(36)}-${rand}`
}

export function createProvider(partial: Partial<AIProvider> = {}): AIProvider {
  return {
    id: partial.id || generateProviderId(),
    name: partial.name || "New provider",
    baseURL: normalizeBaseURL(partial.baseURL),
    apiKey: partial.apiKey || "",
    model: partial.model || "",
    models: partial.models || [],
    assistants: partial.assistants || {},
    supportsAssistants: partial.supportsAssistants,
    createdAt: partial.createdAt || new Date().toISOString(),
  }
}

function readJSON<T>(raw: string | false | undefined | null): T | undefined {
  if (!raw || typeof raw !== "string") {
    return undefined
  }
  try {
    return JSON.parse(raw) as T
  } catch (e) {
    return undefined
  }
}

export function loadProviders(): AIProvider[] {
  const raw = readJSON<AIProvider[]>(getPref("PROVIDERS") as string)
  if (!Array.isArray(raw)) {
    return []
  }
  return raw
    .filter((p) => p && typeof p === "object")
    .map((p) => createProvider(p))
}

export function saveProviders(providers: AIProvider[]): void {
  setPref("PROVIDERS", JSON.stringify(providers))
}

/** Seed the list from the legacy single-provider prefs on first run. */
export function ensureProviders(): AIProvider[] {
  let providers = loadProviders()
  if (providers.length === 0) {
    const apiKey = (getPref("OPENAI_API_KEY") as string) || ""
    const legacy: AIProvider = createProvider({
      name: "OpenAI",
      baseURL: normalizeBaseURL((getPref("OPENAI_BASE_URL") as string) || DEFAULT_BASE_URL),
      apiKey: apiKey === PLACEHOLDER_KEY ? "" : apiKey,
      model: (getPref("OPENAI_MODEL") as string) || DEFAULT_MODEL,
      assistants: {
        routing: (getPref("ASSISTANT_ROUTING") as string) || undefined,
        file: (getPref("ASSISTANT_FILE") as string) || undefined,
      },
      supportsAssistants: true,
    })
    providers = [legacy]
    saveProviders(providers)
    setPref("ACTIVE_PROVIDER", legacy.id)
  }
  const activeId = getPref("ACTIVE_PROVIDER") as string
  if (!activeId || !providers.some((p) => p.id === activeId)) {
    setPref("ACTIVE_PROVIDER", providers[0].id)
  }
  return providers
}

export function getActiveProvider(): AIProvider | undefined {
  const providers = ensureProviders()
  const activeId = getPref("ACTIVE_PROVIDER") as string
  return providers.find((p) => p.id === activeId) || providers[0]
}

export function setActiveProvider(id: string): void {
  setPref("ACTIVE_PROVIDER", id)
}

export function upsertProvider(provider: AIProvider): AIProvider[] {
  const providers = ensureProviders()
  const normalized = createProvider(provider)
  const index = providers.findIndex((p) => p.id === normalized.id)
  if (index >= 0) {
    providers[index] = { ...providers[index], ...normalized }
  } else {
    providers.push(normalized)
  }
  saveProviders(providers)
  if (!getPref("ACTIVE_PROVIDER")) {
    setActiveProvider(normalized.id)
  }
  return providers
}

export function removeProvider(id: string): AIProvider[] {
  const providers = ensureProviders().filter((p) => p.id !== id)
  saveProviders(providers)
  if ((getPref("ACTIVE_PROVIDER") as string) === id) {
    setPref("ACTIVE_PROVIDER", providers[0]?.id || "")
  }
  return providers
}

/** Model id to use for runs; falls back to the legacy pref. */
export function activeModel(provider?: AIProvider): string {
  const p = provider || getActiveProvider()
  return (
    (p && p.model) ||
    ((getPref("OPENAI_MODEL") as string) as string) ||
    DEFAULT_MODEL
  )
}
