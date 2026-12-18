import { config, homepage } from "../../package.json"
import { getString } from "../utils/locale"
import {
  AIProvider,
  createProvider,
  ensureProviders,
  getActiveProvider,
  normalizeBaseURL,
  removeProvider,
  saveProviders,
  setActiveProvider,
  upsertProvider,
} from "../models/providers"
import { listModels, probeAssistants } from "../apis/openai/catalog"

export function registerPrefs() {
  Zotero.PreferencePanes.register({
    pluginID: config.addonID,
    src: rootURI + "chrome/content/preferences.xhtml",
    label: getString("prefs-title"),
    image: `chrome://${config.addonRef}/content/icons/favicon@0.333x.png`,
    helpURL: homepage,
  })
}

export function registerPrefsScripts(_window: Window) {
  // This function is called when the prefs window is opened
  // See addon/chrome/content/preferences.xul onpaneload
  if (!addon.data.prefs) {
    addon.data.prefs = {
      window: _window,
    }
  } else {
    addon.data.prefs.window = _window
  }
  updatePrefsUI()
  bindPrefEvents()
  initProviderUI(_window)
}

async function updatePrefsUI() {
  // You can initialize some UI elements on prefs window
  // with addon.data.prefs.window.document
  // Or bind some events to the elements
  const renderLock = ztoolkit.getGlobal("Zotero").Promise.defer()
  // const tableHelper = new ztoolkit.VirtualizedTable(addon.data.prefs?.window!)
  //   .setContainerId(`${config.addonRef}-table-container`)
  //   .setProp({
  //     id: `${config.addonRef}-prefs-table`,
  //     // Do not use setLocale, as it modifies the Zotero.Intl.strings
  //     // Set locales directly to columns
  //     columns: addon.data.prefs?.columns.map(column =>
  //       Object.assign(column, {
  //         label: getString(column.label) || column.label,
  //       })
  //     ),
  //     showHeader: true,
  //     multiSelect: true,
  //     staticColumns: true,
  //     disableFontSizeScaling: true,
  //   })
  //   .setProp('getRowCount', () => addon.data.prefs?.rows.length || 0)
  //   .setProp(
  //     'getRowData',
  //     index =>
  //       addon.data.prefs?.rows[index] || {
  //         title: 'no data',
  //         detail: 'no data',
  //       }
  //   )
  //   // Show a progress window when selection changes
  //   .setProp('onSelectionChange', selection => {
  //     new ztoolkit.ProgressWindow(config.addonName)
  //       .createLine({
  //         text: `Selected line: ${addon.data.prefs?.rows
  //           .filter((v, i) => selection.isSelected(i))
  //           .map(row => row.title)
  //           .join(',')}`,
  //         progress: 100,
  //       })
  //       .show()
  //   })
  //   // When pressing delete, delete selected line and refresh table.
  //   // Returning false to prevent default event.
  //   .setProp('onKeyDown', (event: KeyboardEvent) => {
  //     if (event.key == 'Delete' || (Zotero.isMac && event.key == 'Backspace')) {
  //       addon.data.prefs!.rows =
  //         addon.data.prefs?.rows.filter((v, i) => !tableHelper.treeInstance.selection.isSelected(i)) || []
  //       tableHelper.render()
  //       return false
  //     }
  //     return true
  //   })
  //   // For find-as-you-type
  //   .setProp('getRowString', index => addon.data.prefs?.rows[index].title || '')
  //   // Render the table.
  //   .render(-1, () => {
  //     renderLock.resolve()
  //   })
  await renderLock.promise
  ztoolkit.log("Preference table rendered!")
}

function bindPrefEvents() {
  // addon.data
  //   .prefs!.window.document.querySelector(`#zotero-prefpane-${config.addonRef}-enable`)
  //   ?.addEventListener('command', e => {
  //     ztoolkit.log(e)
  //     addon.data.prefs!.window.alert(`Successfully changed to ${(e.target as XUL.Checkbox).checked}!`)
  //   })
  // addon.data
  //   .prefs!!.window.document.querySelector(`#zotero-prefpane-${config.addonRef}-input`)
  //   ?.addEventListener('change', e => {
  //     ztoolkit.log(e)
  //     addon.data.prefs!.window.alert(`Successfully changed to ${(e.target as HTMLInputElement).value}!`)
  //   })
  addon.data
    .prefs!!.window.document.querySelector(
      `#zotero-prefpane-${config.addonRef}-OPENAI_MODEL-0`,
    )
    ?.addEventListener("command", (e) => {
      addon.data.prefs!.window.alert(
        `Please restart Zotero for your new OPENAI Model to take effect.`,
      )
    })
  addon.data
    .prefs!!.window.document.querySelector(
      `#zotero-prefpane-${config.addonRef}-OPENAI_MODEL-1`,
    )
    ?.addEventListener("command", (e) => {
      addon.data.prefs!.window.alert(
        `Please restart Zotero for your new OPENAI Model to take effect.`,
      )
    })
  addon.data
    .prefs!!.window.document.querySelector(
      `#zotero-prefpane-${config.addonRef}-OPENAI_MODEL-2`,
    )
    ?.addEventListener("command", (e) => {
      addon.data.prefs!.window.alert(
        `Please restart Zotero for your new OPENAI Model to take effect.`,
      )
    })
  addon.data
    .prefs!!.window.document.querySelector(
      `#zotero-prefpane-${config.addonRef}-OPENAI_MODEL-3`,
    )
    ?.addEventListener("command", (e) => {
      addon.data.prefs!.window.alert(
        `Please restart Zotero for your new OPENAI Model to take effect.`,
      )
    })
  addon.data
    .prefs!!.window.document.querySelector(
      `#zotero-prefpane-${config.addonRef}-OPENAI_BASE_URL`,
    )
    ?.addEventListener("change", (e) => {
      addon.data.prefs!.window.alert(
        `Please restart Zotero for your new OPENAI Base URL to take effect.`,
      )
    })
  addon.data
    .prefs!!.window.document.querySelector(
      `#zotero-prefpane-${config.addonRef}-SHORTCUT_MODIFIER-shift`,
    )
    ?.addEventListener("command", (e) => {
      addon.data.prefs!.window.alert(
        `Please restart Zotero for your new shortcut combo to take effect.`,
      )
    })
  addon.data
    .prefs!!.window.document.querySelector(
      `#zotero-prefpane-${config.addonRef}-SHORTCUT_MODIFIER-ctrl-shift`,
    )
    ?.addEventListener("command", (e) => {
      addon.data.prefs!.window.alert(
        `Please restart Zotero for your new shortcut combo to take effect.`,
      )
    })
  addon.data
    .prefs!!.window.document.querySelector(
      `#zotero-prefpane-${config.addonRef}-SHORTCUT_MODIFIER-alt-shift`,
    )
    ?.addEventListener("command", (e) => {
      addon.data.prefs!.window.alert(
        `Please restart Zotero for your new shortcut combo to take effect.`,
      )
    })
  addon.data
    .prefs!!.window.document.querySelector(
      `#zotero-prefpane-${config.addonRef}-SHORTCUT_KEY`,
    )
    ?.addEventListener("change", (e) => {
      addon.data.prefs!.window.alert(
        `Please restart Zotero for your new shortcut combo to take effect.`,
      )
    })
  // addon.data
  //   .prefs!!.window.document.querySelector(`#zotero-prefpane-${config.addonRef}-OPENAI_MODEL-2`)
  //   ?.addEventListener('command', e => {
  //     addon.data.prefs!.window.alert(`Please restart Zotero for your new OPENAI Model to take effect.`)
  //   })
  addon.data
    .prefs!!.window.document.querySelector(
      `#zotero-prefpane-${config.addonRef}-OPENAI_API_KEY`,
    )
    ?.addEventListener("change", (e) => {
      addon.data.prefs!.window.alert(
        `Please restart Zotero for your new OPENAI API Key to take effect.`,
      )
    })
}


/* ------------------------------------------------------------------ *
 * AI provider configuration UI (multiple OpenAI-compatible endpoints)
 * ------------------------------------------------------------------ */

const PROVIDER_IDS = {
  select: "provider-select",
  add: "provider-add",
  remove: "provider-remove",
  name: "provider-name",
  baseURL: "provider-baseurl",
  apiKey: "provider-apikey",
  model: "provider-model",
  models: "provider-models",
  fetch: "provider-fetch",
  status: "provider-status",
} as const

function providerElement(window: Window, key: keyof typeof PROVIDER_IDS): any {
  const id = `#zotero-prefpane-${config.addonRef}-${PROVIDER_IDS[key]}`
  return window.document.querySelector(id) as any
}

function setProviderStatus(window: Window, text: string, isError = false) {
  const el = providerElement(window, "status")
  if (!el) {
    return
  }
  el.textContent = text
  el.style.color = isError ? "#c0392b" : ""
}

function refreshProviderSelect(window: Window) {
  const select = providerElement(window, "select")
  if (!select) {
    return
  }
  const providers = ensureProviders()
  const active = getActiveProvider()
  select.textContent = ""
  for (const provider of providers) {
    const option = window.document.createElement("option")
    option.value = provider.id
    option.textContent = provider.name || provider.baseURL || provider.id
    if (active && provider.id === active.id) {
      option.selected = true
    }
    select.appendChild(option)
  }
}

function refreshModelList(window: Window, provider?: AIProvider) {
  const datalist = providerElement(window, "models")
  if (!datalist) {
    return
  }
  datalist.textContent = ""
  for (const model of provider?.models || []) {
    const option = window.document.createElement("option")
    option.value = model
    datalist.appendChild(option)
  }
}

function loadProviderIntoForm(window: Window, provider?: AIProvider) {
  const p = provider || getActiveProvider()
  const fields: [keyof typeof PROVIDER_IDS, string][] = [
    ["name", p?.name || ""],
    ["baseURL", p?.baseURL || ""],
    ["apiKey", p?.apiKey || ""],
    ["model", p?.model || ""],
  ]
  for (const [key, value] of fields) {
    const el = providerElement(window, key)
    if (el) {
      el.value = value
    }
  }
  refreshModelList(window, p)
  if (p) {
    const assistants =
      p.supportsAssistants === true
        ? "Assistants API: available"
        : p.supportsAssistants === false
          ? "Assistants API: not available (chat-completions only)"
          : "Assistants API: not checked yet"
    const keyState = p.apiKey ? "API key set" : "no API key"
    const modelState = (p.models || []).length
      ? `${(p.models || []).length} cached model(s)`
      : "no cached models"
    setProviderStatus(window, `${keyState} · ${modelState} · ${assistants}`)
  }
}

function saveProviderFromForm(window: Window) {
  const active = getActiveProvider()
  if (!active) {
    return
  }
  const read = (key: keyof typeof PROVIDER_IDS) => {
    const el = providerElement(window, key)
    return el ? String(el.value || "") : ""
  }
  const updated: AIProvider = {
    ...active,
    name: read("name") || active.name,
    baseURL: normalizeBaseURL(read("baseURL")),
    apiKey: read("apiKey"),
    model: read("model").trim(),
  }
  upsertProvider(updated)
  refreshProviderSelect(window)
}

function initProviderUI(window: Window) {
  const select = providerElement(window, "select")
  if (!select) {
    // Preferences pane markup without the provider section
    return
  }
  ensureProviders()
  refreshProviderSelect(window)
  loadProviderIntoForm(window)

  select.addEventListener("change", () => {
    setActiveProvider(String(select.value))
    loadProviderIntoForm(window)
  })

  providerElement(window, "add")?.addEventListener("command", () => {
    const provider = createProvider({
      name: `Provider ${ensureProviders().length + 1}`,
      baseURL: "",
      apiKey: "",
      model: "",
    })
    upsertProvider(provider)
    setActiveProvider(provider.id)
    refreshProviderSelect(window)
    loadProviderIntoForm(window, provider)
    setProviderStatus(
      window,
      "New provider added. Fill in base URL, API key and model, then reload models.",
    )
  })

  providerElement(window, "remove")?.addEventListener("command", () => {
    const providers = ensureProviders()
    if (providers.length <= 1) {
      setProviderStatus(window, "At least one provider must remain.", true)
      return
    }
    const active = getActiveProvider()
    if (!active) {
      return
    }
    removeProvider(active.id)
    refreshProviderSelect(window)
    loadProviderIntoForm(window)
    setProviderStatus(window, `Removed "${active.name}".`)
  })

  for (const key of ["name", "baseURL", "apiKey", "model"] as const) {
    providerElement(window, key)?.addEventListener("change", () => {
      saveProviderFromForm(window)
      loadProviderIntoForm(window)
    })
  }

  providerElement(window, "fetch")?.addEventListener("command", async () => {
    saveProviderFromForm(window)
    const provider = getActiveProvider()
    if (!provider) {
      return
    }
    setProviderStatus(
      window,
      `Fetching models from ${normalizeBaseURL(provider.baseURL)}/models …`,
    )
    try {
      const models = await listModels(provider)
      const supportsAssistants = await probeAssistants(provider)
      upsertProvider({ ...provider, models, supportsAssistants })
      const refreshed = getActiveProvider()
      refreshModelList(window, refreshed)
      const assistantsNote =
        supportsAssistants === true
          ? "Assistants API available."
          : supportsAssistants === false
            ? "Assistants API not available (chat-completions only)."
            : "Assistants API status unknown."
      setProviderStatus(
        window,
        `Loaded ${models.length} model(s). ${assistantsNote} Pick one in the Model field.`,
      )
      if (!provider.model && models.length) {
        const modelInput = providerElement(window, "model")
        if (modelInput) {
          modelInput.value = models[0]
          saveProviderFromForm(window)
        }
      }
    } catch (e: any) {
      setProviderStatus(window, `Model reload failed: ${e?.message || e}`, true)
    }
  })
}
