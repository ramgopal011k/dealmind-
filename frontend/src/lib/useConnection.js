import { createContext, useContext } from 'react'

export const WorkspaceContext = createContext(null)
export const SessionContext = createContext(null)
export const AgentDrawerContext = createContext(null)

export function useConnection() {
  return useContext(WorkspaceContext)
}

export function useSession() {
  return useContext(SessionContext)
}

export function useAgentDrawer() {
  return useContext(AgentDrawerContext)
}
