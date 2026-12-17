import { useSyncExternalStore } from 'react'
import { editor } from '../editor/Editor'

/** Re-renders the component whenever the editor emits a change. */
export function useEditor(): number {
  return useSyncExternalStore(editor.subscribe, editor.getVersion)
}
