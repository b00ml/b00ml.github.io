/**
 * Ark v2 interactive workbench — typed face of the state machine.
 *
 * The single implementation lives in `machine.js`: plain JavaScript, because the
 * demo page in `public/projects/ark-workbench/demo/` inlines it verbatim and a
 * static asset cannot import a module at runtime. `mirror.test.ts` fails if the
 * inlined copy ever drifts by a byte, so the two are provably the same code.
 *
 * This file adds the types the rest of `src/` and the tests need. Keeping the
 * types here rather than in `machine.js` is deliberate: the browser copy must
 * stay dependency-free and erasable.
 */

import * as machine from './machine.js'

export type ArkHostId = 'obsidian' | 'claude-code' | 'dsh' | 'astrbot-qq' | 'agentmail'

export type ArkWorkspaceTab = 'note' | 'channels'
export type ArkSidebarTab =
  | 'chat'
  | 'history'
  | 'memory'
  | 'annotations'
  | 'collect'
  | 'gardener'
  | 'tasks'
  | 'settings'

export type ArkScenarioId =
  | 'annotate-and-revise'
  | 'gardener-plan-and-prune'
  | 'cross-channel-collect-mail'
  | 'vault-write-and-undo'
  | 'memory-and-concurrency'

export type ArkAnnotationTag = 'rewrite' | 'verify' | 'expand' | 'delete' | 'idea'

export type ArkReviewPeriod = 'week' | 'month' | 'year'

export type ArkNoteFile = {
  path: string
  title: string
  folder: string
  content: string
  rev: string
}

export type ArkAnnotation = {
  id: string
  notePath: string
  scope: 'selection' | 'page'
  tag: ArkAnnotationTag
  status: 'open' | 'resolved'
  section: string
  excerpt: string
  comment: string
  at: number
}

export type ArkGardenerCandidate = {
  path: string
  checked: boolean
}

export type ArkGardenerCluster = {
  id: string
  title: string
  description: string
  candidates: ArkGardenerCandidate[]
  status: 'pending' | 'confirmed' | 'discarded'
}

export type ArkGardenerDeletion = {
  id: string
  path: string
  absorbedBy: string
  reason: string
  checked: boolean
  deleted: boolean
}

export type ArkGardenerJob = {
  id: string
  kind: 'plan' | 'synthesize'
  title: string
  status: 'succeeded'
  tokens: string
  at: string
  createdNotes?: string[]
  deletions?: ArkGardenerDeletion[]
}

export type ArkGardenerState = {
  folder: string
  selectedJobId: string
  clusters: ArkGardenerCluster[]
  jobs: ArkGardenerJob[]
}

export type ArkPendingAction = {
  id: string
  channel: 'agentmail'
  tool: string
  summary: string
  payloadPreview: Record<string, string>
  status: 'pending' | 'approved' | 'rejected'
}

export type ArkCollectItem = {
  id: string
  kind: 'video' | 'web'
  title: string
  url: string
  origin: string
  sourceHost: ArkHostId
  status: 'processing' | 'done' | 'failed'
  category: string
  tags: string[]
  addedAt: string
  summary?: string
  points?: string[]
  progress?: string
  error?: string
  notePath?: string
}

export type ArkTask = {
  id: string
  title: string
  tags: string[]
  status: 'todo' | 'doing' | 'done'
  due: string | null
  dueToday: boolean
  completed?: string
  desc?: string
  parent?: string
  progress?: string
  source: string
}

export type ArkTaskReview = {
  id: string
  period: ArkReviewPeriod
  label: string
  path: string
  filterTag: string
  filterQuery: string
  completedCount: number
  content: string
  at: number
}

export type ArkTaskFilter = {
  tag?: string
  query?: string
}

export type ArkTaskFlowRow = {
  tag: string
  count: number
  pct: number
}

export type ArkTaskFlow = {
  mode: 'distribution' | 'cooccurrence'
  pivotTag: string | null
  totalDone: number
  rows: ArkTaskFlowRow[]
}

export type ArkTaskYearSummary = {
  totalTracked: number
  yearDone: ArkTask[]
  overdueCount: number
  completionRate: number
  byMonth: number[]
  flow: ArkTaskFlow
}

export type ArkMemory = {
  id: string
  text: string
  status: 'inferred' | 'confirmed'
  via: ArkHostId
  quote: string
  kind: '偏好' | '事实' | '推断'
  at: string
}

export type ArkPendingConflict = {
  id: string
  host: ArkHostId
  baseRev: string
  incomingSummary: string
  incomingAt: number
}

export type ArkSnapshot = {
  commit: string
  kind: 'note' | 'revise' | 'gardener' | 'tasks' | 'collect'
  source: string
  message: string
  diff: string
  reverted: boolean
  at: number
  previousNotePath?: string
  previousNoteContent?: string
  previousNoteRev?: string
  previousNotes?: ArkNoteFile[]
  previousAnnotations?: ArkAnnotation[]
  previousGardener?: ArkGardenerState
  previousTasks?: ArkTask[]
  previousTaskReviews?: ArkTaskReview[]
  reviewPath?: string
  previousCollectItems?: ArkCollectItem[]
}

export type ArkTraceStep = { tool: string; arg?: string; result: string; ms: number }

export type ArkChatMessage = {
  id: string
  role: 'user' | 'agent' | 'system'
  text: string
  at: number
  trace?: ArkTraceStep[]
  reviseCommit?: string
  reviseDiff?: string
}

export type ArkChatAttachment = {
  kind: string
  label: string
}

export type ArkThread = {
  slug: string
  rev: string
  summary: string
  updatedBy: ArkHostId
  pendingConflicts: ArkPendingConflict[]
}

export type ArkDemoState = {
  scenario: ArkScenarioId | null
  workspaceTab: ArkWorkspaceTab
  sidebarTab: ArkSidebarTab
  notes: ArkNoteFile[]
  note: ArkNoteFile
  annotations: ArkAnnotation[]
  gardener: ArkGardenerState
  collectItems: ArkCollectItem[]
  tasks: ArkTask[]
  taskReviews: ArkTaskReview[]
  memories: ArkMemory[]
  thread: ArkThread
  snapshots: ArkSnapshot[]
  pendingAction: ArkPendingAction | null
  chat: ArkChatMessage[]
  chatAttachments: ArkChatAttachment[]
  mail: { sentCount: number; refusal: string | null }
  /** Monotonic tick: the only clock in the machine, so replays are identical. */
  clock: number
}

export type ArkAction =
  | { type: 'set-workspace-tab'; tab: ArkWorkspaceTab }
  | { type: 'set-sidebar-tab'; tab: ArkSidebarTab }
  | { type: 'open-note'; path: string }
  | { type: 'organize-note' }
  | {
      type: 'add-annotation'
      notePath?: string
      scope?: 'selection' | 'page'
      tag?: ArkAnnotationTag
      section?: string
      excerpt?: string
      comment: string
    }
  | { type: 'toggle-annotation-status'; id: string }
  | { type: 'delete-annotation'; id: string }
  | { type: 'revise-annotations'; notePath?: string }
  | { type: 'undo-latest' }
  | { type: 'undo-snapshot'; commit: string }
  | { type: 'collect-submit'; url: string; host: ArkHostId }
  | { type: 'collect-finish'; id: string }
  | { type: 'collect-retry'; id: string }
  | { type: 'gardener-plan'; topic?: string }
  | { type: 'gardener-toggle-candidate'; clusterId: string; path: string }
  | { type: 'gardener-discard-cluster'; clusterId: string }
  | { type: 'gardener-synthesize'; clusterId?: string; material?: string }
  | { type: 'gardener-toggle-deletion'; jobId: string; id: string }
  | { type: 'gardener-execute-delete'; jobId: string }
  | {
      type: 'create-task'
      title: string
      tags?: string[]
      dueToday?: boolean
      due?: string | null
      desc?: string
    }
  | { type: 'move-task'; id: string; status: ArkTask['status'] }
  | {
      type: 'generate-task-review'
      period: ArkReviewPeriod
      tag?: string
      query?: string
      month?: string
    }
  | { type: 'attach-chat-context'; kind?: string; label: string }
  | { type: 'send-chat-message'; text: string }
  | { type: 'run-channel-action'; host: ArkHostId; action: string }
  | { type: 'request-agentmail-send' }
  | { type: 'resolve-pending-action'; decision: 'approve' | 'reject' }
  | { type: 'confirm-memory'; id: string; host?: ArkHostId }
  | { type: 'downgrade-by-channel'; host: ArkHostId }
  | { type: 'save-thread'; host: ArkHostId; baseRev: string; summary: string }
  | { type: 'run-scenario'; scenario: ArkScenarioId }
  | { type: 'reset' }

export type ArkChannel = {
  host: ArkHostId
  name: string
  grade: 'verified' | 'mcp-extension'
  gradeLabel: string
  detail: string
  actions: Array<{ id: string; label: string }>
}

export type ArkScenarioMeta = {
  id: ArkScenarioId
  label: string
  summary: string
  steps: number
}

export type ResidentPreview = {
  ids: string[]
  tokens: number
  limit: number
  parts: Array<{ label: string; tokens: number }>
}

export const MEMORY_INFERRED_PREFIX: string = machine.MEMORY_INFERRED_PREFIX
export const STALE_BASE_REV: string = machine.STALE_BASE_REV
export const CURRENT_REV: string = machine.CURRENT_REV
export const ARK_BUDGET: { resident: number; onDemand: number } = machine.ARK_BUDGET
export const ARK_TASKS_NOW: string = machine.ARK_TASKS_NOW
export const ARK_TASKS_WEEK_DATES = machine.ARK_TASKS_WEEK_DATES as string[]
export const ARK_HOSTS = machine.ARK_HOSTS as ArkHostId[]
export const ARK_WORKSPACE_TABS = machine.ARK_WORKSPACE_TABS as ArkWorkspaceTab[]
export const ARK_SIDEBAR_TABS = machine.ARK_SIDEBAR_TABS as ArkSidebarTab[]
export const ARK_ANNOTATION_TAGS = machine.ARK_ANNOTATION_TAGS as ArkAnnotationTag[]
export const ARK_ACTION_TYPES = machine.ARK_ACTION_TYPES as string[]
export const ARK_CHANNELS = machine.ARK_CHANNELS as ArkChannel[]
export const ARK_SCENARIO_META = machine.ARK_SCENARIO_META as ArkScenarioMeta[]

export const createInitialState = machine.createInitialState as () => ArkDemoState
export const dispatch = machine.dispatch as (state: ArkDemoState, action: ArkAction) => ArkDemoState
export const undoSnapshot = machine.undoSnapshot as (
  state: ArkDemoState,
  commit: string
) => ArkDemoState
export const runScenario = machine.runScenario as (scenario: ArkScenarioId) => ArkDemoState
export const scenarioActions = machine.scenarioActions as (scenario: ArkScenarioId) => ArkAction[]
export const memoryDisplay = machine.memoryDisplay as (memory: ArkMemory) => string
export const residentPreview = machine.residentPreview as (state: ArkDemoState) => ResidentPreview
export const taskContextPreview = machine.taskContextPreview as (state: ArkDemoState) => string
export const collectCategories = machine.collectCategories as (
  state: ArkDemoState
) => Array<{ name: string; count: number }>
export const channelOf = machine.channelOf as (host: ArkHostId) => ArkChannel | undefined
export const estimatedTokens = machine.estimatedTokens as (text: string) => number
export const messageTime = machine.messageTime as (at: number) => string
export const diffLines = machine.diffLines as (before: string, after: string) => string

export const isTaskOverdue = machine.isTaskOverdue as (task: ArkTask, nowIso?: string) => boolean
export const isTaskDueToday = machine.isTaskDueToday as (task: ArkTask, nowIso?: string) => boolean
export const isSameTaskWeek = machine.isSameTaskWeek as (iso?: string | null) => boolean
export const taskTagCounts = machine.taskTagCounts as (
  tasks: ArkTask[]
) => Array<{ tag: string; count: number }>
export const taskMatchesFilter = machine.taskMatchesFilter as (
  task: ArkTask,
  filter?: ArkTaskFilter
) => boolean
export const taskCooccurrence = machine.taskCooccurrence as (
  tasks: ArkTask[],
  filter?: ArkTaskFilter
) => ArkTaskFlow
export const taskYearSummary = machine.taskYearSummary as (
  tasks: ArkTask[],
  filter?: ArkTaskFilter
) => ArkTaskYearSummary
