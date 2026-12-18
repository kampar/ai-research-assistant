import React from 'react'
import { version, config } from '../../../package.json'
import { getActiveProvider } from '../../../models/providers'

export function Version() {
  const provider = getActiveProvider()
  const model = provider?.model || (Zotero.Prefs.get(`${config.addonRef}.OPENAI_MODEL`) as string) || 'gpt-4o'
  const label = provider?.name ? `${provider.name} · ${model}` : model

  return (
    <div className="text-center w-full text-gray-400 text-sm py-0.5">
      <span>Version: {version}</span> <span>(Model: {label})</span>
    </div>
  )
}
