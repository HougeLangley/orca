import { getWorktreeSidebarDragAutoscroll } from '@/components/sidebar/worktree-list/drag/worktree-sidebar-drag-autoscroll'
import {
  requestVirtualizedScrollAnchorRecord,
  supersedeVirtualizedScrollAnchorRestore
} from '@/lib/list-interaction/virtualized-scrolling/requestVirtualizedScrollAnchorRecord'
import type { WindowWorkspaceRef } from '#shared/window-ownership/window-claims'
import { tabSpotAt, type HoveredTabSpot } from './tab-workspace-spot'

let shown: HoveredTabSpot | null = null
const listeners = new Set<() => void>()

export const readShownTabSpot = (): HoveredTabSpot | null => shown

export function subscribeShownTabSpot(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function show(next: HoveredTabSpot | null): void {
  if (next !== shown) {
    shown = next
    listeners.forEach((listener) => listener())
  }
}

let at: { x: number; y: number; from: WindowWorkspaceRef } | null = null
let frame: number | null = null
let lastFrameAt = 0

function scrollList(now: number): void {
  const elapsedMs = now - lastFrameAt
  lastFrameAt = now
  frame = null
  if (!at) {
    return
  }
  const { x, y, from } = at
  const list = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-worktree-sidebar]')
  if (!list) {
    return
  }
  const scrolled = getWorktreeSidebarDragAutoscroll({
    point: { clientX: x, clientY: y },
    containerRect: list.getBoundingClientRect(),
    scrollTop: list.scrollTop,
    scrollHeight: list.scrollHeight,
    clientHeight: list.clientHeight,
    elapsedMs
  })
  if (scrolled) {
    supersedeVirtualizedScrollAnchorRestore(list, scrolled.scrollTop)
    list.scrollTop = scrolled.scrollTop
    requestVirtualizedScrollAnchorRecord(list)
    // The rows moved under a resting pointer.
    show(tabSpotAt(x, y, from))
  }
  frame = window.requestAnimationFrame(scrollList)
}

/** Outlines where the tab would land here, and scrolls the workspace list under it near its edges. */
export function followTabSpot(
  x: number,
  y: number,
  from: WindowWorkspaceRef
): HoveredTabSpot | null {
  at = { x, y, from }
  show(tabSpotAt(x, y, from))
  if (frame === null) {
    lastFrameAt = performance.now()
    frame = window.requestAnimationFrame(scrollList)
  }
  return shown
}

export function endTabSpot(): void {
  at = null
  if (frame !== null) {
    window.cancelAnimationFrame(frame)
    frame = null
  }
  show(null)
}
