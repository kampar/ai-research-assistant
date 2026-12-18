import React, { useMemo, createContext, useContext } from "react"
import { ResearchAssistant } from "../models/assistant"
import { ConversationInfo } from "./useMessages"
import { getPref } from "../utils/prefs"
import { DEFAULT_MODEL, getActiveProvider } from "../models/providers"

interface AssistantContextType {
  assistant: ResearchAssistant
}

const AssistantContext = createContext<AssistantContextType | undefined>(
  undefined,
)

interface AssistantProviderProps {
  children: React.ReactNode
}

export const AssistantContextProvider: React.FC<AssistantProviderProps> = ({
  children,
}) => {
  const assistant = useMemo(() => {
    const provider = getActiveProvider()
    return new ResearchAssistant({
      provider,
      assistants: {
        routing: provider?.assistants?.routing || (getPref("ASSISTANT_ROUTING") as string),
        file: provider?.assistants?.file || (getPref("ASSISTANT_FILE") as string),
      },
      models: {
        default: provider?.model || DEFAULT_MODEL,
      },
      messageStore: addon.data.popup.messageStore,
    })
  }, [])

  return (
    <AssistantContext.Provider value={{ assistant }}>
      {children}
    </AssistantContext.Provider>
  )
}

export function useAssistant() {
  const context = useContext(AssistantContext)
  if (!context) {
    throw new Error("useAssistant must be used within an AssistantProvider")
  }
  return context
}
