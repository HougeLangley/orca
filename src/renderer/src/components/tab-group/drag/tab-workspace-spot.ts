import { resolvePaneColumnEdgeZone } from './tab-drop-zone'
import { resolveGroupTabFromVisibleId } from '../workspace-model/tab-group-visible-id'
import { isBotChatTab } from '@/lib/bots/workspaces/bot-workspace'
import { getResolvedExecutionHostIdForWorktree } from '@/lib/workspace/ownership/resolved-worktree-execution-host'
import { useAppStore } from '@/store/index'
import { parseExactHostId } from '#shared/window-ownership/window-claim-codec'
import type { WindowWorkspaceRef } from '#shared/window-ownership/window-claims'
import type { TabWorkspaceSpot } from '#shared/window-ownership/window-ownership-contracts'
import {
  getExecutionHostIdFromWorktreeHostIdentity,
  getWorktreeIdFromHostIdentity
} from '#shared/worktree/host-qualified-identity'

type Box = { left: number; top: number; width: number; height: number }

export type HoveredTabSpot = {
  readonly kind: 'row' | 'insertion' | 'area'
  readonly rect: Box
  /** Null for a workspace that can't take the tab: it is on another host. */
  readonly spot: TabWorkspaceSpot | null
}

const ROW = '[data-worktree-sidebar] [role="option"][data-worktree-host-identity]'
const STRIP = '[data-tab-group-strip-id][data-worktree-id]'
const SURFACE = '[data-workspace-surface-id]'
const BODY = '[data-tab-group-body-id][data-worktree-id]'

function hostOf(workspaceKey: string, named?: string) {
  return (
    parseExactHostId(named) ??
    getResolvedExecutionHostIdForWorktree(useAppStore.getState(), workspaceKey)
  )
}

/** Null over the tab's own workspace, which its strip and panes handle themselves. */
function hoveredIn(
  workspaceKey: string,
  namedHost: string | undefined,
  from: WindowWorkspaceRef,
  place: (workspace: WindowWorkspaceRef) => HoveredTabSpot
): HoveredTabSpot | null {
  const hostId = hostOf(workspaceKey, namedHost)
  if (!hostId || (workspaceKey === from.workspaceKey && hostId === from.hostId)) {
    return null
  }
  const hovered = place({ hostId, workspaceKey })
  return hostId === from.hostId ? hovered : { ...hovered, spot: null }
}

function insertionIn(strip: HTMLElement, x: number, workspace: WindowWorkspaceRef): HoveredTabSpot {
  const state = useAppStore.getState()
  const groupId = strip.dataset.tabGroupStripId!
  const tabs = (state.unifiedTabsByWorktree[workspace.workspaceKey] ?? []).filter(
    (tab) => tab.groupId === groupId
  )
  const bounds = strip.getBoundingClientRect()
  let after: string | null = null
  let left = bounds.left
  for (const label of strip.querySelectorAll<HTMLElement>('[data-tab-id]')) {
    const rect = label.getBoundingClientRect()
    const tab =
      rect.width > 0 ? resolveGroupTabFromVisibleId(tabs, label.dataset.tabId ?? '') : null
    // Pinned tabs and a bot's Home stay in front.
    if (tab && (x > rect.left + rect.width / 2 || tab.isPinned || isBotChatTab(tab, state))) {
      after = tab.id
      left = rect.right
    }
  }
  return {
    kind: 'insertion',
    rect: {
      left: Math.min(bounds.right - 2, Math.max(bounds.left, left)),
      top: bounds.top,
      width: 2,
      height: bounds.height
    },
    spot: { ...workspace, groupId, afterTabId: after }
  }
}

function areaIn(
  body: HTMLElement,
  point: { x: number; y: number },
  workspace: WindowWorkspaceRef
): HoveredTabSpot {
  const groupId = body.dataset.tabGroupBodyId!
  const bodyRect = body.getBoundingClientRect()
  const panel = body.parentElement?.getBoundingClientRect() ?? bodyRect
  const splitSide = resolvePaneColumnEdgeZone(panel, bodyRect, point, false)
  const { left, top, width, height } = splitSide ? panel : bodyRect
  const wide = splitSide === 'left' || splitSide === 'right'
  return {
    kind: 'area',
    rect: {
      left: splitSide === 'right' ? left + width / 2 : left,
      top: splitSide === 'down' ? top + height / 2 : top,
      width: wide ? width / 2 : width,
      height: splitSide && !wide ? height / 2 : height
    },
    spot: { ...workspace, groupId, ...(splitSide ? { splitSide } : {}) }
  }
}

/** Terminals and pages are drawn over a group's body, not inside it. */
function bodyAt(hit: Element | null, x: number, y: number): HTMLElement | undefined {
  const surface = hit?.closest<HTMLElement>(SURFACE)
  return [...(surface?.querySelectorAll<HTMLElement>(BODY) ?? [])].find((body) => {
    const { left, right, top, bottom } = body.getBoundingClientRect()
    return x >= left && x < right && y >= top && y < bottom
  })
}

/** The other workspace a tab dragged from `from` would land in if let go here. */
export function tabSpotAt(x: number, y: number, from: WindowWorkspaceRef): HoveredTabSpot | null {
  const hit = document.elementFromPoint(x, y)
  const row = hit?.closest<HTMLElement>(ROW)
  if (row) {
    const identity = row.dataset.worktreeHostIdentity!
    return hoveredIn(
      getWorktreeIdFromHostIdentity(identity),
      getExecutionHostIdFromWorktreeHostIdentity(identity),
      from,
      (workspace) => {
        const { left, top, width, height } = row.getBoundingClientRect()
        return { kind: 'row', rect: { left, top, width, height }, spot: workspace }
      }
    )
  }
  const strip = hit?.closest<HTMLElement>(STRIP)
  if (strip) {
    return hoveredIn(strip.dataset.worktreeId!, undefined, from, (workspace) =>
      insertionIn(strip, x, workspace)
    )
  }
  const body = bodyAt(hit, x, y)
  return body
    ? hoveredIn(body.dataset.worktreeId!, undefined, from, (workspace) =>
        areaIn(body, { x, y }, workspace)
      )
    : null
}
