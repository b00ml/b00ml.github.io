/**
 * Ark v2 interactive workbench — the one implementation of the state machine.
 *
 * This file is plain JavaScript on purpose: the demo page at
 * `public/projects/ark-workbench/demo/index.html` inlines it verbatim (it is a
 * static asset and cannot import a module at runtime), and
 * `src/lib/demo/ark/mirror.test.ts` fails if the two copies ever differ by a
 * single byte. `src/lib/demo/ark/state.ts` adds the TypeScript types on top.
 *
 * Design rules encoded here (Ark `docs/design.md` v0.8 & Spec 1–4):
 *
 * 1. Anything Git can undo is written without a dialog. Vault writes (organise a
 *    note, revise by annotations, Collect intake, Gardener synthesis / checked
 *    deletion, task board edits, manual task review generation) apply
 *    immediately and append exactly one snapshot carrying its source tag.
 *    `undoSnapshot` puts the exact previous bytes (and coupled annotation state)
 *    back and marks that snapshot reverted; the history list itself is never rewritten.
 * 2. External, irreversible writes stop at a confirmation. Mail via Tencent
 *    AgentMail always becomes a `pendingAction` with `status: 'pending'`; only an
 *    explicit approve sends it, and a reject backfills the refusal with no
 *    external effect.
 * 3. Knowledge Gardener can synthesize mature notes and propose deletions, but
 *    never executes `delete` autonomously — deletions run only on user-checked
 *    items and commit as one `ark(plugin:gardener): POST /delete` snapshot.
 * 4. Inferred memory never enters the 2k resident layer and always renders with
 *    `[推测，未确认]`. Confirming records the `via` channel; downgrading by
 *    channel bulk-reverts only that host's confirmed entries.
 * 5. A cross-host Live State save checks `baseRev === thread.rev`. A stale
 *    `baseRev` never overwrites: it lands in `thread.pendingConflicts`.
 *
 * Everything is pure and deterministic (no Date.now, no Math.random — a
 * monotonic `clock` plus fixed `ARK_TASKS_NOW` anchor), so a scenario replays to
 * an identical state across any timezone.
 */

export const MEMORY_INFERRED_PREFIX = '[推测，未确认]'

/** A rev read in an earlier session: it can no longer match `thread.rev`. */
export const STALE_BASE_REV = 'rev-4b1d7c02'

/** Symbol for "the rev this host just read", resolved when the action applies. */
export const CURRENT_REV = '@current'

export const ARK_BUDGET = { resident: 2000, onDemand: 4000 }

/** Deterministic reference instant (2026-W47 Saturday) for V7 Tasks board & review views. */
export const ARK_TASKS_NOW = '2026-11-21T15:30:00+08:00'

export const ARK_TASKS_WEEK_DATES = [
  '2026-11-16',
  '2026-11-17',
  '2026-11-18',
  '2026-11-19',
  '2026-11-20',
  '2026-11-21',
  '2026-11-22'
]

export const ARK_HOSTS = ['obsidian', 'claude-code', 'dsh', 'astrbot-qq', 'agentmail']

/** Left workspace = Obsidian Vault notes + Multi-host topology. */
export const ARK_WORKSPACE_TABS = ['note', 'channels']

/** Right sidebar = real Ark Obsidian plugin tabs (Spec 1–4). */
export const ARK_SIDEBAR_TABS = [
  'chat',
  'history',
  'memory',
  'annotations',
  'collect',
  'gardener',
  'tasks',
  'settings'
]

export const ARK_ANNOTATION_TAGS = ['rewrite', 'verify', 'expand', 'delete', 'idea']

/** The action names the reducer understands; the tests pin this list. */
export const ARK_ACTION_TYPES = [
  'set-workspace-tab',
  'set-sidebar-tab',
  'open-note',
  'organize-note',
  'add-annotation',
  'toggle-annotation-status',
  'delete-annotation',
  'revise-annotations',
  'undo-latest',
  'undo-snapshot',
  'collect-submit',
  'collect-finish',
  'collect-retry',
  'gardener-plan',
  'gardener-toggle-candidate',
  'gardener-discard-cluster',
  'gardener-synthesize',
  'gardener-toggle-deletion',
  'gardener-execute-delete',
  'create-task',
  'move-task',
  'generate-task-review',
  'attach-chat-context',
  'send-chat-message',
  'run-channel-action',
  'request-agentmail-send',
  'resolve-pending-action',
  'confirm-memory',
  'downgrade-by-channel',
  'save-thread',
  'run-scenario',
  'reset'
]

/**
 * The five channels with the evidence grade each one actually has. Four hosts
 * (Obsidian, Claude Code, DSH, and real-machine QQ via AstrBot) have passed
 * hardware acceptance; Tencent AgentMail remains an unverified standard MCP
 * extension and never reads as accepted on real hardware.
 */
export const ARK_CHANNELS = [
  {
    host: 'obsidian',
    name: 'Obsidian 面板',
    grade: 'verified',
    gradeLabel: '已完成实机验收',
    detail:
      '2026-12-02 · Spec 1–4 实机验收：划词批注共笔、词级双栏 Diff 同步撤销、知识园丁勾选删除、采集/任务侧栏。',
    actions: [
      { id: 'organize-note', label: '整理当前笔记' },
      { id: 'inspect-history', label: '查看快照' },
      { id: 'save-thread', label: '保存 Live State' }
    ]
  },
  {
    host: 'claude-code',
    name: 'Claude Code',
    grade: 'verified',
    gradeLabel: '已完成实机验收',
    detail:
      '2.1.304 + Opus 5.5 · 经 mcp-remote 桥接 stdio 连 /mcp，2026-11-01 四步通过：提问、引用、写笔记、撤销。',
    actions: [
      { id: 'resume-thread', label: '恢复线程' },
      { id: 'list-tasks', label: '查任务' },
      { id: 'save-thread', label: '保存 Live State' }
    ]
  },
  {
    host: 'dsh',
    name: 'DSH',
    grade: 'verified',
    gradeLabel: '已完成实机验收',
    detail: 'DSH 0.1.0-rc.7 · 同一个 /mcp，2026-11-01 同样四步通过；模型 mx/deepseek-flash。',
    actions: [
      { id: 'resume-thread', label: '恢复线程' },
      { id: 'list-tasks', label: '查任务' },
      { id: 'recall-memory', label: '召回记忆' }
    ]
  },
  {
    host: 'astrbot-qq',
    name: '手机 QQ（经 AstrBot）',
    grade: 'verified',
    gradeLabel: '已完成实机验收',
    detail:
      '真机 QQ 已完成实机验收：AstrBot 经 streamable_http 直连 Core 的 /mcp（Authorization: Bearer），与桌面端共享同一套 Collect 采集入库与 Tasks 任务工具。',
    actions: [
      { id: 'collect-submit', label: '投递链接' },
      { id: 'list-tasks', label: '查任务' },
      { id: 'resume-thread', label: '恢复线程' }
    ]
  },
  {
    host: 'agentmail',
    name: '邮件（经腾讯 AgentMail MCP）',
    grade: 'mcp-extension',
    gradeLabel: '标准 MCP 协议扩展接入',
    detail:
      '邮件只有一条原则：优先用现成的 IMAP/SMTP MCP server。腾讯 AgentMail 属这条路径，仓库内没有专门接入记录。收信只返回素材；发信是外部写动作，执行前必须确认，拒绝也回填给模型。',
    actions: [
      { id: 'request-agentmail-send', label: '外发邮件' },
      { id: 'collect-submit', label: '收信入库' }
    ]
  }
]

export const ARK_SCENARIO_META = [
  {
    id: 'annotate-and-revise',
    label: '划词批注共笔与同步撤销',
    summary: '在笔记划词打批注 → 一键交给 Agent 改稿 → 词级 Diff 核对 → 连正文带批注一键撤销',
    steps: 2
  },
  {
    id: 'gardener-plan-and-prune',
    label: '知识园丁整理与勾选删重',
    summary: '全库规划主题簇 → 确认生成成熟笔记 → 人工勾选重复件后单快照删除',
    steps: 3
  },
  {
    id: 'cross-channel-collect-mail',
    label: '跨端采集到外发拦截',
    summary: '手机 QQ 投递链接进右侧采集栏 → 入库摘要 → 外发停在确认卡',
    steps: 3
  },
  {
    id: 'memory-and-concurrency',
    label: '记忆确认与并发保护',
    summary: '确认推断记忆升入 2k 常驻层 → 过期 base_rev 落入 .pending 待合并',
    steps: 5
  }
]

/* ── deterministic helpers ─────────────────────────────────────────────── */

function fnv1a(input) {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** `rev` is a content hash, exactly like Ark's Live State rev. */
function revOf(content) {
  return `rev-${fnv1a(content)}`
}

/** CJK counts 1 token per character, everything else 1 token per 4 characters. */
export function estimatedTokens(text) {
  let tokens = 0
  for (const char of text) tokens += /[\u3000-\u9fff\uff00-\uffef]/.test(char) ? 1 : 0.25
  return Math.ceil(tokens)
}

export function messageTime(at) {
  const minutes = 9 * 60 + at * 3
  const hh = String(Math.floor(minutes / 60) % 24).padStart(2, '0')
  const mm = String(minutes % 60).padStart(2, '0')
  return `${hh}:${mm}`
}

/** LCS line diff: unchanged lines stay aligned as context across insertions/deletions. */
export function diffLines(before, after) {
  const left = before ? before.split('\n') : []
  const right = after ? after.split('\n') : []
  const m = left.length
  const n = right.length
  if (m * n > 20000) {
    return [...left.map((l) => `- ${l}`), ...right.map((r) => `+ ${r}`)].join('\n')
  }
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1))
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = left[i] === right[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const out = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (left[i] === right[j]) {
      out.push(` ${left[i]}`)
      i += 1
      j += 1
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push(`- ${left[i]}`)
      i += 1
    } else {
      out.push(`+ ${right[j]}`)
      j += 1
    }
  }
  while (i < m) { out.push(`- ${left[i]}`); i += 1 }
  while (j < n) { out.push(`+ ${right[j]}`); j += 1 }
  return out.join('\n')
}

function cloneNote(note) {
  return { ...note }
}

function cloneNotes(notes) {
  return notes.map(cloneNote)
}

function cloneAnnotation(ann) {
  return { ...ann }
}

function cloneAnnotations(annotations) {
  return annotations.map(cloneAnnotation)
}

function cloneGardener(gardener) {
  return {
    ...gardener,
    clusters: gardener.clusters.map((cluster) => ({
      ...cluster,
      candidates: cluster.candidates.map((cand) => ({ ...cand }))
    })),
    jobs: gardener.jobs.map((job) => ({
      ...job,
      createdNotes: job.createdNotes ? [...job.createdNotes] : undefined,
      deletions: job.deletions ? job.deletions.map((del) => ({ ...del })) : undefined
    }))
  }
}

function cloneTask(task) {
  return { ...task, tags: [...task.tags] }
}

function cloneTasks(tasks) {
  return tasks.map(cloneTask)
}

function cloneReview(review) {
  return { ...review }
}

function taskLines(tasks) {
  const mark = { todo: '[ ]', doing: '[-]', done: '[x]' }
  return tasks
    .map(
      (task) => `${mark[task.status] || '[ ]'} ${task.id} ${task.title} [${task.tags.join(', ')}]`
    )
    .join('\n')
}

function collectLines(items) {
  return items.map((item) => `${item.status} ${item.category || '未分类'} ${item.title}`).join('\n')
}

function commitId(clock, kind) {
  return fnv1a(`${kind}:${clock}:${kind}`)
}

function syncActiveNote(state, notes, path = state.note.path) {
  const hit = notes.find((n) => n.path === path) || notes[0]
  return hit ? cloneNote(hit) : state.note
}

/* ── V7 Tasks pure domain helpers ──────────────────────────────────────── */

export function isTaskOverdue(task, nowIso = ARK_TASKS_NOW) {
  return Boolean(task.due && task.status !== 'done' && task.due < nowIso)
}

export function isTaskDueToday(task, nowIso = ARK_TASKS_NOW) {
  if (task.status === 'done') return false
  return Boolean(task.dueToday || (task.due && task.due.slice(0, 10) === nowIso.slice(0, 10)))
}

export function isSameTaskWeek(iso) {
  if (!iso) return false
  const day = iso.slice(0, 10)
  return day >= ARK_TASKS_WEEK_DATES[0] && day <= ARK_TASKS_WEEK_DATES[6]
}

/** Frequency-sorted tag list across all tasks on the board. */
export function taskTagCounts(tasks) {
  const counts = new Map()
  for (const task of tasks) {
    for (const tag of task.tags) {
      counts.set(tag, (counts.get(tag) || 0) + 1)
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([tag, count]) => ({ tag, count }))
}

export function taskMatchesFilter(task, filter = {}) {
  const tag = filter.tag || 'all'
  const q = (filter.query || '').trim().toLowerCase()
  if (tag !== 'all' && !task.tags.includes(tag)) return false
  if (!q) return true
  const haystack = [task.title, task.desc || '', task.parent || '', task.id, ...task.tags]
    .join(' ')
    .toLowerCase()
  return haystack.includes(q)
}

/**
 * V7 tag distribution & co-occurrence breakdown over completed tasks in 2026:
 * - `tag === 'all'`: overall tag frequency across completed tasks.
 * - `tag !== 'all'`: co-occurring tags on completed tasks carrying `tag`.
 */
export function taskCooccurrence(tasks, filter = {}) {
  const tag = filter.tag || 'all'
  const yearDone = tasks.filter(
    (task) =>
      taskMatchesFilter(task, filter) &&
      task.status === 'done' &&
      task.completed &&
      task.completed.slice(0, 4) === '2026'
  )
  const counts = new Map()
  for (const task of yearDone) {
    for (const itemTag of task.tags) {
      if (tag !== 'all' && itemTag === tag) continue
      counts.set(itemTag, (counts.get(itemTag) || 0) + 1)
    }
  }
  const rows = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([rowTag, count]) => ({
      tag: rowTag,
      count,
      pct: yearDone.length ? Math.round((count / yearDone.length) * 100) : 0
    }))
  return {
    mode: tag === 'all' ? 'distribution' : 'cooccurrence',
    pivotTag: tag === 'all' ? null : tag,
    totalDone: yearDone.length,
    rows
  }
}

export function taskYearSummary(tasks, filter = {}) {
  const visible = tasks.filter((task) => taskMatchesFilter(task, filter))
  const yearDone = visible
    .filter(
      (task) => task.status === 'done' && task.completed && task.completed.slice(0, 4) === '2026'
    )
    .sort((a, b) => (b.completed < a.completed ? -1 : 1))
  const open = visible.filter((task) => task.status !== 'done')
  const overdueCount = open.filter((task) => isTaskOverdue(task)).length
  const byMonth = Array.from({ length: 12 }, () => 0)
  for (const task of yearDone) {
    const monthIndex = Number(task.completed.slice(5, 7)) - 1
    if (monthIndex >= 0 && monthIndex < 12) byMonth[monthIndex] += 1
  }
  const totalTracked = yearDone.length + open.length
  const completionRate = totalTracked ? Math.round((yearDone.length / totalTracked) * 100) : 0
  return {
    totalTracked,
    yearDone,
    overdueCount,
    completionRate,
    byMonth,
    flow: taskCooccurrence(tasks, filter)
  }
}

/* ── seed data ─────────────────────────────────────────────────────────── */

const GPT_NOTE_PATH = '笔记/GPT-6.2官方提示词里值得塞进AGENTS.md的4条规则.md'
const GPT_NOTE_INITIAL = `---
title: GPT-6.2 官方提示词里值得塞进 AGENTS.md 的 4 条规则
type: article
author: 方知录
tags: [提示词, AGENTS.md, Coding Agent]
updated: 2026-11-23
---

# GPT-6.2 官方提示词里最值得塞进 AGENTS.md 的 4 条规则

## 1. 想让模型说人话

模型的输出常「端着」：要么过度简化丢了专业度，要么铺垫太长找不到重点。

> Use the following prompt if you want to use the model as a collaborator and thought partner for day to day work. Keep technical details and use domain-specific language when they make the explanation more precise.

## 2. 专治「AI 味」和内部黑话泄露

长推理模型或多 Agent 工作流常见尴尬：最终回复里顺手带出思考过程的缩写、工具调用的字段名、跟子 Agent 沟通的内部简写。这条要求把最终回复当成「用户第一次看到这份工作」来写——完全自包含，重新为人类读者组织语言。

## 怎么用

- **Coding Agent / 本地 CLI**：把四段英文提示词合并成一块，放进项目根目录的 \`AGENTS.md\`。
- **网页版**：塞进 Custom Instructions 或 Project Instructions。
`

const THREE_BODY_PATH = '笔记/三体.md'
const THREE_BODY_INITIAL = `---
title: 三体
tags: [知识管理]
updated: 2026-11-23
---

刘慈欣的长篇科幻。黑暗森林法则：宇宙就是一座黑暗森林，每个文明都是带枪的猎人。

## 相关阅读

- [[方舟计划]]
`

const THREE_BODY_ORGANISED = `---
title: 三体
tags: [知识管理, 工作流]
updated: 2026-11-23
---

刘慈欣的长篇科幻。黑暗森林法则：宇宙就是一座黑暗森林，每个文明都是带枪的猎人。

## 相关阅读

- [[方舟计划]]
- [[黑暗森林与最小暴露面]]
`

const CACHE_NOTE_PATH = '验收样例-园丁/缓存失效.md'
const CACHE_NOTE_CONTENT = `---
title: 缓存失效策略草稿
tags: [检索, 缓存]
---

# 缓存失效

## 内容哈希方案

当源文件字节发生变化时直接按 SHA-256 使旧索引失效，整篇重算分块与向量，避免增量修补漂移。
`

const CACHE_DUP_PATH = '验收样例-园丁/缓存失效-重复.md'
const CACHE_DUP_CONTENT = `---
title: 缓存失效策略草稿（副本）
tags: [检索]
---

# 缓存失效

## 内容哈希方案

当源文件字节发生变化时直接按 SHA-256 使旧索引失效，整篇重算分块与向量，避免增量修补漂移。
`

const MATURE_CACHE_PATH = '整理/缓存按内容哈希失效：整篇重算的取舍.md'
const MATURE_CACHE_CONTENT = `---
title: 缓存按内容哈希失效：整篇重算的取舍
tags: [成熟笔记, 检索, 知识园丁]
updated: 2026-12-02
---

# 缓存按内容哈希失效：整篇重算的取舍

## 核心结论

对千篇级个人知识库，按文件内容 SHA-256 触发整篇重算比局部增量修补更稳：零状态漂移、实现简单、单篇重建耗时在毫秒级。

## 来源清单

- [[验收样例-园丁/缓存失效#内容哈希方案]]
- [[验收样例-园丁/缓存失效-重复]]
`

const COLLECT_NOTE_PATH = '收件箱/collect/个人知识库.md'
const COLLECT_NOTE_CONTENT = `---
title: 如何构建一个真正可靠的个人知识库
source: https://www.bilibili.com/video/BV1Axxxxxxx?p=1
tags: [知识管理, 工作流]
---

# 如何构建一个真正可靠的个人知识库

## 摘要

作者从长期使用经验出发，讨论知识库如何从「堆积资料」转向支持检索、复用和行动的个人系统。

## 内容要点

- 先明确知识库服务的具体工作流，再决定目录和标签结构。
- 捕获成本越低越好，但需要定期回顾来防止信息沉没。
- 让原始来源、个人判断和后续行动保持可追溯的联系。
`

const SEED_NOTES = [
  {
    path: GPT_NOTE_PATH,
    title: 'GPT-6.2官方提示词里值得塞进AGENTS.md的4条规则',
    folder: '笔记',
    content: GPT_NOTE_INITIAL,
    rev: revOf(GPT_NOTE_INITIAL)
  },
  {
    path: THREE_BODY_PATH,
    title: '三体',
    folder: '笔记',
    content: THREE_BODY_INITIAL,
    rev: revOf(THREE_BODY_INITIAL)
  },
  {
    path: CACHE_NOTE_PATH,
    title: '缓存失效',
    folder: '验收样例-园丁',
    content: CACHE_NOTE_CONTENT,
    rev: revOf(CACHE_NOTE_CONTENT)
  },
  {
    path: CACHE_DUP_PATH,
    title: '缓存失效-重复',
    folder: '验收样例-园丁',
    content: CACHE_DUP_CONTENT,
    rev: revOf(CACHE_DUP_CONTENT)
  },
  {
    path: COLLECT_NOTE_PATH,
    title: '个人知识库',
    folder: '收件箱/collect',
    content: COLLECT_NOTE_CONTENT,
    rev: revOf(COLLECT_NOTE_CONTENT)
  }
]

const SEED_ANNOTATIONS = [
  {
    id: 'a-20261202-1',
    notePath: GPT_NOTE_PATH,
    scope: 'selection',
    tag: 'rewrite',
    status: 'open',
    section: '1. 想让模型说人话',
    excerpt:
      'Use the following prompt if you want to use the model as a collaborator and thought partner for day to day work. Keep technical details and use domain-specific language when they make the explanation more precise.',
    comment: '在英文提示词底部补充一段中文翻译',
    at: 1
  },
  {
    id: 'a-20261202-2',
    notePath: GPT_NOTE_PATH,
    scope: 'selection',
    tag: 'delete',
    status: 'open',
    section: '2. 专治「AI 味」和内部黑话泄露',
    excerpt:
      '长推理模型或多 Agent 工作流常见尴尬：最终回复里顺手带出思考过程的缩写、工具调用的字段名、跟子 Agent 沟通的内部简写。',
    comment: '删掉这段重复铺垫，保留核心原则更利落',
    at: 1
  },
  {
    id: 'a-20261202-3',
    notePath: GPT_NOTE_PATH,
    scope: 'selection',
    tag: 'expand',
    status: 'open',
    section: '怎么用',
    excerpt: 'Coding Agent / 本地 CLI：把四段英文提示词合并成一块，放进项目根目录的 `AGENTS.md`。',
    comment: '写得详细一点：讲清项目级与全局 AGENTS.md 的分工与叠加',
    at: 1
  },
  {
    id: 'a-20261202-4',
    notePath: GPT_NOTE_PATH,
    scope: 'page',
    tag: 'idea',
    status: 'resolved',
    section: '整页批注',
    excerpt: '第 1、2 条本质是同一件事的两面：输出层要「像同事写的」。',
    comment: '减少说教语气，改成第一人称经验说法',
    at: 0
  }
]

const SEED_GARDENER = {
  folder: '整理/',
  selectedJobId: 'job-plan-05d3',
  clusters: [
    {
      id: 'cl-cache',
      title: '01 缓存失效与内容哈希重算取舍',
      description: '将两份缓存策略草稿合成为一篇带来源引用的成熟笔记，并检测完全重复件。',
      candidates: [
        { path: CACHE_NOTE_PATH, checked: true },
        { path: CACHE_DUP_PATH, checked: true }
      ],
      status: 'pending'
    },
    {
      id: 'cl-methodology',
      title: '02 AI 应用工程方法论与八阶段执行手册',
      description: '归档两份总纲、三卷归纳版与八阶段决策手册，合并重复表述。',
      candidates: [
        { path: '笔记/Agent应用/ai-application-methodology.md', checked: true },
        { path: '笔记/Agent应用/ai-application-architecture.md', checked: true },
        { path: '笔记/Agent应用/01-llm-foundation-engineering.md', checked: true }
      ],
      status: 'pending'
    }
  ],
  jobs: [
    {
      id: 'job-plan-05d3',
      kind: 'plan',
      title: '全库规划',
      status: 'succeeded',
      tokens: '512k 入 / 50.3k 出',
      at: '今天 00:26'
    }
  ]
}

const THREAD_SUMMARY = '先把笔记真源放左栏、八个 Ark 面板放右栏且支持拖拽拉伸；写入免弹窗直落单快照。'

const SEED_COLLECT = [
  {
    id: 'c1',
    kind: 'video',
    title: '如何构建一个真正可靠的个人知识库',
    url: 'https://www.bilibili.com/video/BV1Axxxxxxx?p=1',
    origin: 'bilibili.com · 林间实验室',
    sourceHost: 'obsidian',
    status: 'done',
    category: '技术',
    tags: ['知识管理', '工作流'],
    addedAt: '今天 10:24',
    summary:
      '作者从长期使用经验出发，讨论知识库如何从「堆积资料」转向支持检索、复用和行动的个人系统。',
    points: [
      '先明确知识库服务的具体工作流，再决定目录和标签结构。',
      '捕获成本越低越好，但需要定期回顾来防止信息沉没。',
      '让原始来源、个人判断和后续行动保持可追溯的联系。'
    ],
    notePath: COLLECT_NOTE_PATH
  },
  {
    id: 'c2',
    kind: 'web',
    title: '理解长文阅读中的信息筛选与记忆',
    url: 'https://mp.weixin.qq.com/s/reading-notes',
    origin: 'mp.weixin.qq.com · 少数派',
    sourceHost: 'obsidian',
    status: 'failed',
    category: '阅读',
    tags: ['阅读方法', '记忆'],
    addedAt: '今天 09:12',
    error: '页面要求登录，当前无法提取正文。原链接已保留，可以稍后重试。'
  },
  {
    id: 'c3',
    kind: 'video',
    title: '从用户研究到产品决策：一套轻量方法',
    url: 'https://www.bilibili.com/video/BV1Bxxxxxxx?p=2',
    origin: 'bilibili.com · 产品沉思录',
    sourceHost: 'astrbot-qq',
    status: 'processing',
    category: '产品',
    tags: ['用户研究'],
    addedAt: '昨天 21:08',
    progress: '内容已提取，正在生成摘要。'
  },
  {
    id: 'c4',
    kind: 'web',
    title: 'A practical guide to local-first software',
    url: 'https://martin.kleppmann.com/2020/10/07/local-first.html',
    origin: 'martin.kleppmann.com',
    sourceHost: 'obsidian',
    status: 'processing',
    category: '技术',
    tags: ['Local-first', '软件设计'],
    addedAt: '昨天 18:07',
    progress: '已取到正文，等待抽取要点。'
  }
]

const SEED_TASKS = [
  {
    id: 't-8c1f',
    title: '回复审稿人 2 的实验补充意见',
    tags: ['工作', '写作'],
    status: 'todo',
    due: '2026-11-18T09:00:00+08:00',
    dueToday: false,
    desc: '补齐消融实验表格与 related work 边界说明。',
    source: 'ark(obsidian)'
  },
  {
    id: 't-2183',
    title: '整理本周采集的三条视频',
    tags: ['工作', '阅读'],
    status: 'todo',
    due: '2026-11-21T19:30:00+08:00',
    dueToday: true,
    desc: '抽完要点后双链回 [[方舟计划]] 与本周复盘草稿。',
    source: 'plugin:collect'
  },
  {
    id: 't-a3e6',
    title: '清洗旧笔记目录与孤立标签',
    tags: ['工作'],
    status: 'todo',
    due: null,
    dueToday: false,
    parent: '重组知识库',
    progress: '2/5',
    source: 'ark(plugin:tasks)'
  },
  {
    id: 't-c4a9',
    title: '读完《卡片笔记写作法》后半册',
    tags: ['阅读'],
    status: 'todo',
    due: null,
    dueToday: false,
    source: 'ark(obsidian)'
  },
  {
    id: 't-5e20',
    title: '采购周日晚餐食材与手冲豆',
    tags: ['生活'],
    status: 'todo',
    due: '2026-11-22T17:00:00+08:00',
    dueToday: false,
    desc: '顺路取干洗外套。',
    source: 'ark(astrbot)'
  },
  {
    id: 't-1d94',
    title: '整理 M2B 多端实机验收记录',
    tags: ['工作', '报告'],
    status: 'doing',
    due: '2026-11-21T18:00:00+08:00',
    dueToday: true,
    desc: '汇总 Obsidian、Claude Code、DSH 与手机 QQ（AstrBot）四端实测证据。',
    source: 'ark(plugin:tasks)'
  },
  {
    id: 't-6f08',
    title: '核对 AgentMail 外发确认卡回归用例',
    tags: ['工作'],
    status: 'doing',
    due: null,
    dueToday: false,
    parent: '外发门禁收敛',
    progress: '3/4',
    source: 'ark(ark-agent)'
  },
  {
    id: 't-x001',
    title: '时间戳合同与偏移校验设计',
    tags: ['工作'],
    status: 'done',
    due: '2026-11-16T18:00:00+08:00',
    dueToday: false,
    completed: '2026-11-16T17:20:00+08:00',
    source: 'ark(plugin:tasks)'
  },
  {
    id: 't-x002',
    title: '跑通 evals/gate.py 全测分块门禁',
    tags: ['工作', '报告'],
    status: 'done',
    due: '2026-11-17T12:00:00+08:00',
    dueToday: false,
    completed: '2026-11-17T11:00:00+08:00',
    source: 'ark(ark-agent)'
  },
  {
    id: 't-x003',
    title: '修复 Collect 长文抓取超时重试',
    tags: ['工作'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-11-18T15:40:00+08:00',
    source: 'plugin:collect'
  },
  {
    id: 't-x004',
    title: '手机 QQ 经 AstrBot 连 /mcp 实机验收',
    tags: ['工作', '报告', '写作'],
    status: 'done',
    due: '2026-11-19T23:30:00+08:00',
    dueToday: false,
    completed: '2026-11-19T22:30:00+08:00',
    source: 'ark(astrbot)'
  },
  {
    id: 't-x005',
    title: '预约周末洗牙与年度体检',
    tags: ['生活'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-11-20T12:15:00+08:00',
    source: 'ark(obsidian)'
  },
  {
    id: 't-y001',
    title: '十月个人知识库月度盘点',
    tags: ['生活', '写作'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-11-02T20:00:00+08:00',
    source: 'ark(obsidian)'
  },
  {
    id: 't-y002',
    title: '《Local-first 软件设计》阅读批注',
    tags: ['阅读', '写作'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-11-04T21:00:00+08:00',
    source: 'ark(obsidian)'
  },
  {
    id: 't-y003',
    title: '杭州架构交流出差与访谈纪要',
    tags: ['工作', '出差', '报告'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-11-06T18:00:00+08:00',
    source: 'ark(plugin:tasks)'
  },
  {
    id: 't-y004',
    title: 'Core 索引分片与增量扫描重构',
    tags: ['工作'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-11-09T16:00:00+08:00',
    source: 'ark(ark-agent)'
  },
  {
    id: 't-m001',
    title: '双周研发进展同步简报',
    tags: ['工作', '报告'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-10-28T16:00:00+08:00',
    source: 'ark(plugin:tasks)'
  },
  {
    id: 't-m002',
    title: '深圳客户现场联调出差',
    tags: ['工作', '出差'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-10-22T18:30:00+08:00',
    source: 'ark(plugin:tasks)'
  },
  {
    id: 't-z002',
    title: '双链检索与按需上下文召回梳理',
    tags: ['阅读', '写作'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-10-12T14:00:00+08:00',
    source: 'ark(obsidian)'
  },
  {
    id: 't-z001',
    title: '国庆出行路线与住宿安排',
    tags: ['生活', '出差'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-10-03T09:30:00+08:00',
    source: 'ark(obsidian)'
  },
  {
    id: 't-z004',
    title: 'Q3 知识工作台阶段复盘报告',
    tags: ['工作', '报告', '写作'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-09-26T17:00:00+08:00',
    source: 'ark(plugin:tasks)'
  },
  {
    id: 't-z005',
    title: '扩充一致性协议与 CRDT 阅读书单',
    tags: ['阅读'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-09-15T10:00:00+08:00',
    source: 'ark(obsidian)'
  },
  {
    id: 't-z006',
    title: '上海技术峰会出差分享讲稿',
    tags: ['工作', '出差', '写作'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-09-06T19:00:00+08:00',
    source: 'ark(plugin:tasks)'
  },
  {
    id: 't-z007',
    title: 'MCP 权限分级与确认门禁设计稿',
    tags: ['工作', '写作'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-08-19T23:10:00+08:00',
    source: 'ark(obsidian)'
  },
  {
    id: 't-z008',
    title: '暑期有氧训练计划阶段打卡',
    tags: ['生活'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-08-08T20:00:00+08:00',
    source: 'ark(obsidian)'
  },
  {
    id: 't-z009',
    title: '年中研发效能与门禁覆盖率报告',
    tags: ['工作', '报告'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-07-14T15:00:00+08:00',
    source: 'ark(plugin:tasks)'
  },
  {
    id: 't-z010',
    title: '北京合作团队需求调研出差',
    tags: ['工作', '出差'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-06-21T18:00:00+08:00',
    source: 'ark(plugin:tasks)'
  },
  {
    id: 't-z011',
    title: '重读《设计数据密集型应用》读书笔记',
    tags: ['阅读'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-06-07T21:30:00+08:00',
    source: 'ark(obsidian)'
  },
  {
    id: 't-z012',
    title: 'Ark v1 原型问题清单与迁移报告',
    tags: ['工作', '报告'],
    status: 'done',
    due: null,
    dueToday: false,
    completed: '2026-05-18T17:30:00+08:00',
    source: 'ark(plugin:tasks)'
  }
]

const SEED_MEMORIES = [
  {
    id: 'm1',
    text: '写文档时偏好先给结论，再展开细节。',
    status: 'inferred',
    via: 'claude-code',
    quote: '「以后写文档都先给结论，再展开细节。」',
    kind: '偏好',
    at: '2026-11-16'
  },
  {
    id: 'm2',
    text: '笔记一律用中文书写，术语保留英文原词，不做中英混排。',
    status: 'confirmed',
    via: 'obsidian',
    quote: '「笔记就用中文写，别中英混排。」',
    kind: '事实',
    at: '2026-11-16'
  },
  {
    id: 'm3',
    text: '长文多写在深夜。',
    status: 'confirmed',
    via: 'dsh',
    quote: '「夜里两点那篇是我写的，白天写不动。」',
    kind: '推断',
    at: '2026-11-12'
  }
]

const SEED_CHAT = [
  {
    id: 'msg-0',
    role: 'user',
    text: '我已经在这篇笔记上划词打了 3 条批注（加中文翻译 / 删掉铺垫 / 写详细点），点右边「批注」里的「一键交给 Agent 改稿」试试？',
    at: 0
  },
  {
    id: 'msg-1',
    role: 'agent',
    text: '已看到当前笔记上的 3 条未解决批注。点击右侧「批注」Tab 的「一键交给 Agent 改稿」，或直接在左栏划选段落体验共笔改稿与词级 Diff 撤销。',
    at: 1,
    trace: [
      { tool: 'annotations_list', arg: GPT_NOTE_PATH, result: '3 条未解决（改文案 / 删减 / 扩写）', ms: 6 },
      { tool: 'outline', arg: GPT_NOTE_PATH, result: '读到 3 个章节大纲', ms: 8 }
    ]
  }
]

export function createInitialState() {
  const notes = cloneNotes(SEED_NOTES)
  return {
    scenario: null,
    workspaceTab: 'note',
    sidebarTab: 'chat',
    notes,
    note: cloneNote(notes[0]),
    annotations: cloneAnnotations(SEED_ANNOTATIONS),
    gardener: cloneGardener(SEED_GARDENER),
    collectItems: SEED_COLLECT.map((item) => ({ ...item, tags: [...item.tags] })),
    tasks: cloneTasks(SEED_TASKS),
    taskReviews: [],
    memories: SEED_MEMORIES.map((memory) => ({ ...memory })),
    thread: {
      slug: 'ark-v2-demo',
      rev: revOf(THREAD_SUMMARY),
      summary: THREAD_SUMMARY,
      updatedBy: 'obsidian',
      pendingConflicts: []
    },
    snapshots: [],
    pendingAction: null,
    chat: SEED_CHAT.map((message) => ({ ...message })),
    chatAttachments: [],
    mail: { sentCount: 0, refusal: null },
    clock: 2
  }
}

/* ── derived views (pure; shared by the tests and the page) ────────────── */

export function memoryDisplay(memory) {
  return memory.status === 'inferred' ? `${MEMORY_INFERRED_PREFIX}${memory.text}` : memory.text
}

/**
 * The 2k resident layer: confirmed preferences + the Live State summary + the
 * enabled plugin's `context.md`. Inferred entries are structurally excluded —
 * not filtered out by a budget check that might later pass.
 */
export function residentPreview(state) {
  const confirmed = state.memories.filter((memory) => memory.status === 'confirmed')
  const parts = [
    { label: '已确认偏好', tokens: confirmed.reduce((sum, m) => sum + estimatedTokens(m.text), 0) },
    { label: 'Live State 摘要', tokens: estimatedTokens(state.thread.summary) },
    { label: '插件 context.md（今日到期）', tokens: estimatedTokens(taskContextPreview(state)) }
  ]
  return {
    ids: confirmed.map((memory) => memory.id),
    tokens: parts.reduce((sum, part) => sum + part.tokens, 0),
    limit: ARK_BUDGET.resident,
    parts
  }
}

/** What the tasks plugin injects: only unfinished work that is due today. */
export function taskContextPreview(state) {
  const due = state.tasks.filter((task) => isTaskDueToday(task))
  const lines = due.length
    ? due.map(
        (task) =>
          `- [ ] ${task.title}（${task.id} · 今日到期 · ${task.status} · ${task.tags.map((g) => `#${g}`).join(' ')}）`
      )
    : ['- 今天没有未完成且到期的任务']
  return [`# context.md · ${state.thread.slug}`, '## 今日到期', ...lines].join('\n')
}

/** Category counts for the Collect sidebar. */
export function collectCategories(state) {
  const counts = new Map()
  for (const item of state.collectItems) {
    const key = item.category || '未分类'
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return [...counts.entries()].map(([name, count]) => ({ name, count }))
}

export function channelOf(host) {
  return ARK_CHANNELS.find((channel) => channel.host === host)
}

/* ── reducer internals ─────────────────────────────────────────────────── */

function withSnapshot(state, input, patch) {
  const clock = state.clock + 1
  const snapshot = {
    commit: commitId(clock, input.kind),
    kind: input.kind,
    source: input.source,
    message: input.message,
    diff: input.diff,
    reverted: false,
    at: clock,
    previousNotePath: input.previousNotePath,
    previousNoteContent: input.previousNoteContent,
    previousNoteRev: input.previousNoteRev,
    previousNotes: input.previousNotes,
    previousAnnotations: input.previousAnnotations,
    previousGardener: input.previousGardener,
    previousTasks: input.previousTasks,
    previousTaskReviews: input.previousTaskReviews,
    reviewPath: input.reviewPath,
    previousCollectItems: input.previousCollectItems
  }
  return { ...state, ...patch, clock, snapshots: [...state.snapshots, snapshot] }
}

function say(state, role, text, trace, extra = {}) {
  const clock = state.clock + 1
  return {
    ...state,
    clock,
    chat: [...state.chat, { id: `msg-${clock}`, role, text, at: clock, trace, ...extra }]
  }
}

function sourceOfCollect(item) {
  return item.sourceHost === 'astrbot-qq' ? 'ark(astrbot)' : 'plugin:collect'
}

function collectSummary(item) {
  return item.kind === 'video'
    ? `这条视频把「${item.category || '未分类'}」的实操拆成三步，重点在把捕获成本压到一次粘贴。`
    : `这篇文章从「${item.category || '未分类'}」角度给出可操作的清单，结论先于论据。`
}

function collectPoints(item) {
  return item.kind === 'video'
    ? [
        '先把入口做窄，只留一个粘贴框。',
        '入库必须带来源锚点，否则三个月后没人敢引用。',
        '摘要只写能行动的部分。'
      ]
    : [
        '先判断这条资料服务于哪个工作流。',
        '把结论和引用证据分开记。',
        '失败时要保留原链接，不能编摘要。'
      ]
}

function applyOrganizeToNote(note) {
  if (note.path === THREE_BODY_PATH) {
    return note.content === THREE_BODY_ORGANISED ? null : THREE_BODY_ORGANISED
  }
  if (note.content.includes('工作流') && note.content.includes('[[方舟计划]]')) return null
  let next = note.content
  if (/^tags:\s*\[([^\]]*)\]/m.test(next)) {
    next = next.replace(/^tags:\s*\[([^\]]*)\]/m, (full, inner) => {
      if (inner.includes('工作流')) return full
      return `tags: [${inner.trim() ? `${inner.trim()}, 工作流` : '工作流'}]`
    })
  }
  if (!next.includes('[[方舟计划]]')) {
    next = `${next.trimEnd()}\n\n## 相关双链\n\n- [[方舟计划]]\n`
  }
  return next === note.content ? null : next
}

function applyAnnotationsToContent(content, openAnns) {
  let next = content
  for (const ann of openAnns) {
    if (ann.tag === 'rewrite' && ann.excerpt.includes('Use the following prompt')) {
      const zhBlock =
        '> 中文翻译：如果你想把模型当作日常工作的协作者与思考伙伴，请使用这段提示词；当技术细节与领域术语能让解释更精准时，请完整保留。'
      if (!next.includes(zhBlock)) {
        next = next.replace(ann.excerpt, `${ann.excerpt}\n\n${zhBlock}`)
      }
    } else if (ann.tag === 'delete') {
      const target =
        '长推理模型或多 Agent 工作流常见尴尬：最终回复里顺手带出思考过程的缩写、工具调用的字段名、跟子 Agent 沟通的内部简写。'
      if (next.includes(target)) {
        next = next.replace(target, '')
      } else if (ann.excerpt && next.includes(ann.excerpt)) {
        next = next.replace(ann.excerpt, '')
      }
    } else if (ann.tag === 'expand' && ann.excerpt.includes('Coding Agent')) {
      const expanded =
        '**Coding Agent / 本地 CLI**：将四段英文提示词合并放入项目根目录 `AGENTS.md`（仅对当前仓库生效），通用偏好再放入用户全局 `AGENTS.md`；两者叠加时避免重复拷贝。'
      if (!next.includes('全局 `AGENTS.md`')) {
        next = next.replace(
          '- **Coding Agent / 本地 CLI**：把四段英文提示词合并成一块，放进项目根目录的 `AGENTS.md`。',
          `- ${expanded}`
        )
      }
    } else if (ann.comment && !next.includes(ann.comment)) {
      next = `${next.trimEnd()}\n\n> 已按批注「${ann.comment}」修订。\n`
    }
  }
  next = next.replace(/\n{3,}/g, '\n\n')
  return next
}

/** Undo one snapshot by commit. Only the newest un-reverted snapshot can go. */
export function undoSnapshot(state, commit) {
  const newest = [...state.snapshots].reverse().find((snapshot) => !snapshot.reverted)
  if (!newest || newest.commit !== commit) return state

  const snapshots = state.snapshots.map((snapshot) =>
    snapshot.commit === commit ? { ...snapshot, reverted: true } : snapshot
  )

  if (newest.kind === 'revise') {
    const notes = newest.previousNotes ? cloneNotes(newest.previousNotes) : cloneNotes(state.notes)
    const annotations = newest.previousAnnotations
      ? cloneAnnotations(newest.previousAnnotations)
      : cloneAnnotations(state.annotations)
    const note = syncActiveNote(state, notes, newest.previousNotePath || state.note.path)
    return say(
      { ...state, snapshots, notes, note, annotations },
      'agent',
      `已撤销 ${commit}：笔记正文与对应批注状态已同步恢复到改稿前。`
    )
  }

  if (newest.kind === 'gardener') {
    const notes = newest.previousNotes ? cloneNotes(newest.previousNotes) : cloneNotes(state.notes)
    const gardener = newest.previousGardener
      ? cloneGardener(newest.previousGardener)
      : cloneGardener(state.gardener)
    const note = syncActiveNote(state, notes, newest.previousNotePath || state.note.path)
    return say(
      { ...state, snapshots, notes, note, gardener },
      'agent',
      `已撤销 ${commit}：知识园丁本次落盘（含文件删除与双链改写）已整体还原。`
    )
  }

  if (newest.kind === 'note' && newest.previousNoteContent !== undefined) {
    const targetPath = newest.previousNotePath || state.note.path
    const restoredNote = {
      ...(state.notes.find((n) => n.path === targetPath) || state.note),
      path: targetPath,
      content: newest.previousNoteContent,
      rev: newest.previousNoteRev || revOf(newest.previousNoteContent)
    }
    const notes = state.notes.some((n) => n.path === targetPath)
      ? state.notes.map((n) => (n.path === targetPath ? restoredNote : cloneNote(n)))
      : [restoredNote, ...cloneNotes(state.notes)]
    const note = targetPath === state.note.path ? restoredNote : state.note
    return say(
      { ...state, snapshots, notes, note },
      'agent',
      `已撤销 ${commit}，笔记精确恢复到写入前的字节。`
    )
  }

  if (newest.kind === 'tasks') {
    const nextState = {
      ...state,
      snapshots,
      tasks: newest.previousTasks ? cloneTasks(newest.previousTasks) : state.tasks,
      taskReviews: newest.previousTaskReviews
        ? newest.previousTaskReviews.map(cloneReview)
        : state.taskReviews
    }
    const text = newest.previousTaskReviews
      ? `已撤销 ${commit}，回顾记录 ${newest.reviewPath || 'reviews/'} 已从 Vault 撤回。`
      : `已撤销 ${commit}，任务看板回到写入前的状态。`
    return say(nextState, 'agent', text)
  }

  if (newest.kind === 'collect' && newest.previousCollectItems) {
    return say(
      {
        ...state,
        snapshots,
        collectItems: newest.previousCollectItems.map((item) => ({ ...item, tags: [...item.tags] }))
      },
      'agent',
      `已撤销 ${commit}，入库记录与摘要笔记一并撤回，来源链接保留。`
    )
  }

  return { ...state, snapshots }
}

/* ── dispatch ──────────────────────────────────────────────────────────── */

export function dispatch(state, action) {
  switch (action.type) {
    case 'set-workspace-tab':
      return state.workspaceTab === action.tab ? state : { ...state, workspaceTab: action.tab }

    case 'set-sidebar-tab':
      return state.sidebarTab === action.tab ? state : { ...state, sidebarTab: action.tab }

    case 'open-note': {
      const target = state.notes.find((n) => n.path === action.path)
      if (!target) return state
      return {
        ...state,
        workspaceTab: 'note',
        note: cloneNote(target)
      }
    }

    case 'organize-note': {
      const current = state.notes.find((n) => n.path === state.note.path) || state.note
      const nextContent = applyOrganizeToNote(current)
      if (!nextContent) return state
      const updated = { ...cloneNote(current), content: nextContent, rev: revOf(nextContent) }
      const notes = state.notes.map((n) => (n.path === updated.path ? updated : cloneNote(n)))
      return say(
        withSnapshot(
          state,
          {
            kind: 'note',
            source: 'ark(ark-agent)',
            message: `ark(ark-agent): patch ${updated.path}`,
            diff: diffLines(current.content, nextContent),
            previousNotePath: current.path,
            previousNoteContent: current.content,
            previousNoteRev: current.rev
          },
          { notes, note: updated }
        ),
        'agent',
        `已直接更新 ${updated.path}（免确认直写，已生成一条 Git 快照）。`
      )
    }

    case 'add-annotation': {
      const notePath = action.notePath || state.note.path
      const excerpt = (action.excerpt || '').trim()
      const comment = (action.comment || '').trim()
      if (!comment) return state
      const clock = state.clock + 1
      const created = {
        id: `a-20261202-${clock}`,
        notePath,
        scope: action.scope === 'page' ? 'page' : 'selection',
        tag: ARK_ANNOTATION_TAGS.includes(action.tag) ? action.tag : 'rewrite',
        status: 'open',
        section: action.section || (action.scope === 'page' ? '整页批注' : '当前选区'),
        excerpt: excerpt || comment,
        comment,
        at: clock
      }
      return {
        ...state,
        clock,
        sidebarTab: 'annotations',
        annotations: [created, ...cloneAnnotations(state.annotations)]
      }
    }

    case 'toggle-annotation-status': {
      const target = state.annotations.find((a) => a.id === action.id)
      if (!target) return state
      const annotations = state.annotations.map((a) =>
        a.id === action.id
          ? { ...a, status: a.status === 'open' ? 'resolved' : 'open' }
          : cloneAnnotation(a)
      )
      return { ...state, annotations }
    }

    case 'delete-annotation': {
      if (!state.annotations.some((a) => a.id === action.id)) return state
      return {
        ...state,
        annotations: state.annotations.filter((a) => a.id !== action.id).map(cloneAnnotation)
      }
    }

    case 'revise-annotations': {
      const notePath = action.notePath || state.note.path
      const current = state.notes.find((n) => n.path === notePath)
      if (!current) return state
      const openAnns = state.annotations.filter(
        (a) => a.notePath === notePath && a.status === 'open'
      )
      if (!openAnns.length) return state
      const nextContent = applyAnnotationsToContent(current.content, openAnns)
      const diff = diffLines(current.content, nextContent)
      const updatedNote = { ...cloneNote(current), content: nextContent, rev: revOf(nextContent) }
      const notes = state.notes.map((n) => (n.path === notePath ? updatedNote : cloneNote(n)))
      const openIds = new Set(openAnns.map((a) => a.id))
      const annotations = state.annotations.map((a) =>
        openIds.has(a.id) ? { ...a, status: 'resolved' } : cloneAnnotation(a)
      )
      const snapshotState = withSnapshot(
        state,
        {
          kind: 'revise',
          source: 'ark(ark-agent)',
          message: `ark(ark-agent): 按批注改稿 ${notePath}`,
          diff,
          previousNotePath: notePath,
          previousNotes: cloneNotes(state.notes),
          previousAnnotations: cloneAnnotations(state.annotations)
        },
        {
          notes,
          note: notePath === state.note.path ? updatedNote : state.note,
          annotations,
          sidebarTab: 'chat'
        }
      )
      const latestCommit = snapshotState.snapshots[snapshotState.snapshots.length - 1].commit
      return say(
        snapshotState,
        'agent',
        `改好了：${openAnns.length} 条批注已全部标为已解决，正文修改与批注状态落入同一快照（${latestCommit}）。可点下方「查看双栏 Diff」核对改动，或点「撤销本轮」整体还原。`,
        [
          { tool: 'annotations_list', arg: notePath, result: `读取 ${openAnns.length} 条未解决批注`, ms: 9 },
          { tool: 'outline', arg: notePath, result: '定位对应章节与上下文', ms: 11 },
          { tool: 'patch', arg: notePath, result: `按批注完成 ${openAnns.length} 处修订`, ms: 24 },
          { tool: 'annotations_resolve', arg: `${openAnns.length} 条`, result: '同一快照内同步标为已解决', ms: 7 }
        ],
        { reviseCommit: latestCommit, reviseDiff: diff }
      )
    }

    case 'undo-latest': {
      const newest = [...state.snapshots].reverse().find((snapshot) => !snapshot.reverted)
      return newest ? undoSnapshot(state, newest.commit) : state
    }

    case 'undo-snapshot':
      return undoSnapshot(state, action.commit)

    case 'collect-submit': {
      const url = (action.url || '').trim()
      if (!url) return state
      const clock = state.clock + 1
      const id = `c${state.collectItems.length + 1}`
      const isBili = /bilibili\.com|b23\.tv/i.test(url)
      const item = {
        id,
        kind: isBili ? 'video' : 'web',
        title: isBili ? 'B 站采集任务 · 等待提取分 P 与字幕' : url.replace(/^https?:\/\//, ''),
        url,
        origin: url.replace(/^https?:\/\//, '').split('/')[0] || url,
        sourceHost: action.host,
        status: 'processing',
        category: '',
        tags: ['待处理'],
        addedAt: '刚刚',
        progress: '链接已进 queue，采集扩展正在取素材。'
      }
      return say(
        {
          ...state,
          clock,
          sidebarTab: 'collect',
          collectItems: [...state.collectItems, item]
        },
        'user',
        action.host === 'astrbot-qq'
          ? `手机 QQ（AstrBot）投递了一个链接：${url}`
          : `投递了一个链接：${url}`
      )
    }

    case 'collect-finish': {
      const target = state.collectItems.find((item) => item.id === action.id)
      if (!target || target.status === 'done') return state
      const notePath = `笔记/collect/${target.id}-${target.kind === 'video' ? '视频摘要' : '文章摘要'}.md`
      const finished = {
        ...target,
        status: 'done',
        summary: collectSummary(target),
        points: collectPoints(target),
        progress: undefined,
        error: undefined,
        notePath
      }
      const items = state.collectItems.map((item) => (item.id === action.id ? finished : item))
      const noteBody = `---\ntitle: ${finished.title}\nsource: ${finished.url}\ntags: [${finished.tags.join(', ')}]\n---\n\n# ${finished.title}\n\n## 摘要\n\n${finished.summary}\n\n## 要点\n\n${finished.points.map((p) => `- ${p}`).join('\n')}\n`
      const notes = state.notes.some((n) => n.path === notePath)
        ? state.notes.map((n) =>
            n.path === notePath ? { ...n, content: noteBody, rev: revOf(noteBody) } : cloneNote(n)
          )
        : [
            ...cloneNotes(state.notes),
            { path: notePath, title: finished.title, folder: '笔记/collect', content: noteBody, rev: revOf(noteBody) }
          ]
      return say(
        withSnapshot(
          state,
          {
            kind: 'collect',
            source: sourceOfCollect(target),
            message: `${sourceOfCollect(target)}: collect ${finished.notePath}`,
            diff: diffLines(collectLines(state.collectItems), collectLines(items)),
            previousCollectItems: state.collectItems.map((item) => ({
              ...item,
              tags: [...item.tags]
            })),
            previousNotes: cloneNotes(state.notes)
          },
          { collectItems: items, notes }
        ),
        'agent',
        `入库完成：${finished.notePath}。摘要、要点、来源锚点都在，随时可检索。`,
        [
          { tool: 'collect_fetch', arg: finished.origin, result: '取到正文与元数据', ms: 640 },
          {
            tool: 'collect_extract',
            arg: '摘要 + 要点',
            result: '生成 1 段摘要、3 条要点',
            ms: 1180
          },
          { tool: 'write', arg: finished.notePath, result: '写入 Vault，附带来源锚点', ms: 14 }
        ]
      )
    }

    case 'collect-retry': {
      const target = state.collectItems.find((item) => item.id === action.id)
      if (!target || target.status === 'processing') return state
      const items = state.collectItems.map((item) =>
        item.id === action.id
          ? {
              ...item,
              status: 'processing',
              error: undefined,
              progress: '重试任务已入队，等待采集扩展。'
            }
          : item
      )
      return say(
        { ...state, collectItems: items },
        'agent',
        `已重试 ${action.id}：任务入队，没有生成任何摘要。`
      )
    }

    case 'gardener-plan': {
      const topic = (action.topic || '').trim()
      const clock = state.clock + 1
      const id = `job-plan-${fnv1a(`plan:${clock}:${topic}`).slice(0, 4)}`
      const job = {
        id,
        kind: 'plan',
        title: topic ? `主题规划：${topic}` : '全库规划（刷新）',
        status: 'succeeded',
        tokens: topic ? '114k 入 / 5.0k 出' : '512k 入 / 50.3k 出',
        at: messageTime(clock)
      }
      const gardener = {
        ...cloneGardener(state.gardener),
        selectedJobId: id,
        jobs: [job, ...cloneGardener(state.gardener).jobs]
      }
      return say(
        { ...state, clock, sidebarTab: 'gardener', gardener },
        'agent',
        `知识园丁规划完成（只读元数据，未改任何笔记）：已生成主题簇，等你逐簇勾选确认。`
      )
    }

    case 'gardener-toggle-candidate': {
      const gardener = cloneGardener(state.gardener)
      const cluster = gardener.clusters.find((c) => c.id === action.clusterId)
      if (!cluster) return state
      const cand = cluster.candidates.find((item) => item.path === action.path)
      if (!cand) return state
      cand.checked = !cand.checked
      return { ...state, gardener }
    }

    case 'gardener-discard-cluster': {
      const gardener = cloneGardener(state.gardener)
      const cluster = gardener.clusters.find((c) => c.id === action.clusterId)
      if (!cluster) return state
      cluster.status = 'discarded'
      return { ...state, gardener }
    }

    case 'gardener-synthesize': {
      const gardener = cloneGardener(state.gardener)
      const cluster = action.clusterId
        ? gardener.clusters.find((c) => c.id === action.clusterId)
        : gardener.clusters.find((c) => c.status === 'pending')
      const materialLabel = (action.material || '').trim()
      const isCacheJob = !cluster || cluster.id === 'cl-cache'
      const targetPath = isCacheJob
        ? MATURE_CACHE_PATH
        : `整理/${cluster.title.replace(/^\d+\s*/, '')}.md`
      const targetContent = isCacheJob
        ? MATURE_CACHE_CONTENT
        : `---\ntitle: ${cluster.title.replace(/^\d+\s*/, '')}\ntags: [成熟笔记, 知识园丁]\nupdated: 2026-12-02\n---\n\n# ${cluster.title.replace(/^\d+\s*/, '')}\n\n${cluster.description}\n\n## 来源清单\n\n${cluster.candidates
            .filter((c) => c.checked)
            .map((c) => `- [[${c.path.replace(/\.md$/, '')}]]`)
            .join('\n')}\n`

      const existing = state.notes.find((n) => n.path === targetPath)
      const nextNotes = existing
        ? state.notes.map((n) =>
            n.path === targetPath ? { ...n, content: targetContent, rev: revOf(targetContent) } : cloneNote(n)
          )
        : [
            ...cloneNotes(state.notes),
            {
              path: targetPath,
              title: targetPath.split('/').pop().replace(/\.md$/, ''),
              folder: '整理',
              content: targetContent,
              rev: revOf(targetContent)
            }
          ]
      if (cluster) cluster.status = 'confirmed'
      const jobId = `job-syn-${fnv1a(`syn:${state.clock + 1}:${targetPath}`).slice(0, 4)}`
      const hasDupNote = state.notes.some((n) => n.path === CACHE_DUP_PATH)
      const job = {
        id: jobId,
        kind: 'synthesize',
        title: materialLabel ? `目录 ${materialLabel}` : targetPath,
        status: 'succeeded',
        tokens: '30.5k 入 / 1.1k 出',
        at: messageTime(state.clock + 1),
        createdNotes: [targetPath],
        deletions:
          isCacheJob && hasDupNote
            ? [
                {
                  id: 'del-1',
                  path: CACHE_DUP_PATH,
                  absorbedBy: targetPath,
                  reason: `与 ${CACHE_NOTE_PATH} 逐字相同的重复件，无独有信息。`,
                  checked: false,
                  deleted: false
                }
              ]
            : []
      }
      gardener.jobs = [job, ...gardener.jobs]
      gardener.selectedJobId = jobId

      const diff = diffLines(existing ? existing.content : '', targetContent)
      return say(
        withSnapshot(
          state,
          {
            kind: 'gardener',
            source: 'plugin:gardener',
            message: `ark(plugin:gardener): synthesize ${targetPath}`,
            diff,
            previousNotePath: state.note.path,
            previousNotes: cloneNotes(state.notes),
            previousGardener: cloneGardener(state.gardener)
          },
          { notes: nextNotes, gardener, sidebarTab: 'gardener' }
        ),
        'agent',
        `知识园丁已产出成熟笔记 ${targetPath}（带来源清单）。潜在重复件仅作删除建议，须人工勾选后才会执行删除。`
      )
    }

    case 'gardener-toggle-deletion': {
      const gardener = cloneGardener(state.gardener)
      const job = gardener.jobs.find((j) => j.id === action.jobId)
      if (!job || !job.deletions) return state
      const item = job.deletions.find((d) => d.id === action.id && !d.deleted)
      if (!item) return state
      item.checked = !item.checked
      return { ...state, gardener }
    }

    case 'gardener-execute-delete': {
      const gardener = cloneGardener(state.gardener)
      const job = gardener.jobs.find((j) => j.id === action.jobId)
      if (!job || !job.deletions) return state
      const targets = job.deletions.filter((d) => d.checked && !d.deleted)
      if (!targets.length) return state
      const targetPaths = new Set(targets.map((d) => d.path))
      let nextNotes = state.notes.filter((n) => !targetPaths.has(n.path)).map(cloneNote)

      const matureBefore = nextNotes.find((n) => n.path === MATURE_CACHE_PATH)
      const beforeText = matureBefore ? matureBefore.content : ''
      if (matureBefore) {
        matureBefore.content = matureBefore.content.replace(/\n- \[\[验收样例-园丁\/缓存失效-重复\]\]/g, '')
        matureBefore.rev = revOf(matureBefore.content)
      }
      const removedSample = state.notes.find((n) => targetPaths.has(n.path))
      const diff = diffLines(
        `${beforeText}\n${removedSample ? removedSample.content : ''}`,
        matureBefore ? matureBefore.content : ''
      )
      for (const item of targets) {
        item.deleted = true
        item.checked = false
      }
      const nextActiveNote = targetPaths.has(state.note.path)
        ? syncActiveNote(state, nextNotes, MATURE_CACHE_PATH)
        : syncActiveNote(state, nextNotes, state.note.path)

      return say(
        withSnapshot(
          state,
          {
            kind: 'gardener',
            source: 'plugin:gardener',
            message: `ark(plugin:gardener): POST /delete (${targets.map((t) => t.path).join(', ')})`,
            diff,
            previousNotePath: state.note.path,
            previousNotes: cloneNotes(state.notes),
            previousGardener: cloneGardener(state.gardener)
          },
          { notes: nextNotes, note: nextActiveNote, gardener }
        ),
        'agent',
        `已按勾选删除 ${targets.map((t) => t.path).join('、')} 并自动修好反向链接（单快照落盘，可在「历史」一键还原）。`
      )
    }

    case 'create-task': {
      const title = (action.title || '').trim()
      if (!title) return state
      const rawTags = Array.isArray(action.tags) ? action.tags : []
      const cleanTags = [...new Set(rawTags.map((tag) => String(tag).trim()).filter(Boolean))]
      const tags = cleanTags.length ? cleanTags : ['工作']
      const due = action.dueToday ? '2026-11-21T20:00:00+08:00' : action.due || null
      const hashId = `t-${fnv1a(`${title}:${state.clock + 1}`).slice(0, 4)}`
      const id = state.tasks.some((task) => task.id === hashId) ? `t-n${state.clock + 1}` : hashId
      const created = {
        id,
        title,
        tags,
        status: 'todo',
        due,
        dueToday: Boolean(due && due.slice(0, 10) === ARK_TASKS_NOW.slice(0, 10)),
        desc: action.desc ? String(action.desc).trim() || undefined : undefined,
        source: 'ark(plugin:tasks)'
      }
      const tasks = [created, ...cloneTasks(state.tasks)]
      return say(
        withSnapshot(
          state,
          {
            kind: 'tasks',
            source: 'ark(plugin:tasks)',
            message: `ark(plugin:tasks): create ${created.id} ${created.title}`,
            diff: diffLines(taskLines(state.tasks), taskLines(tasks)),
            previousTasks: cloneTasks(state.tasks)
          },
          { sidebarTab: 'tasks', tasks }
        ),
        'agent',
        `已新建任务「${created.title}」（${created.id} · ${created.tags.map((g) => `#${g}`).join(' ')}），直接落盘并生成快照。`
      )
    }

    case 'move-task': {
      const target = state.tasks.find((task) => task.id === action.id)
      if (!target || target.status === action.status) return state
      const tasks = state.tasks.map((task) => {
        if (task.id !== action.id) return cloneTask(task)
        return {
          ...cloneTask(task),
          status: action.status,
          completed: action.status === 'done' ? task.completed || ARK_TASKS_NOW : undefined
        }
      })
      const label = { todo: '待办', doing: '进行中', done: '已完成' }[action.status]
      return say(
        withSnapshot(
          state,
          {
            kind: 'tasks',
            source: 'ark(plugin:tasks)',
            message: `ark(plugin:tasks): 将 ${target.id} 移到 ${action.status}`,
            diff: diffLines(taskLines(state.tasks), taskLines(tasks)),
            previousTasks: cloneTasks(state.tasks)
          },
          { tasks }
        ),
        'agent',
        `任务「${target.title}」已移到${label}。看板变更与 context.md 同步生效，已落快照。`
      )
    }

    case 'generate-task-review': {
      const period = action.period
      if (period !== 'week' && period !== 'month' && period !== 'year') return state
      const filter = { tag: action.tag || 'all', query: (action.query || '').trim() }
      const monthKey = action.month || '2026-11'
      const meta =
        period === 'week'
          ? { label: '周报', file: '2026-W47.md', scope: '2026-W47（11-16 至 11-22）' }
          : period === 'month'
            ? { label: '月报', file: `${monthKey}.md`, scope: monthKey }
            : { label: '年报', file: '2026.md', scope: '2026 全年' }
      const path = `Ark 工作区/tasks/reviews/${meta.file}`
      const matchedDone = state.tasks
        .filter((task) => {
          if (!taskMatchesFilter(task, filter)) return false
          if (task.status !== 'done' || !task.completed) return false
          if (period === 'week') return isSameTaskWeek(task.completed)
          if (period === 'month') return task.completed.slice(0, 7) === monthKey
          return task.completed.slice(0, 4) === '2026'
        })
        .sort((a, b) => (b.completed < a.completed ? -1 : 1))

      const filterSummary = `${filter.tag === 'all' ? '全部标签' : `标签:${filter.tag}`}${
        filter.query ? ` · 搜索:“${filter.query}”` : ''
      }`
      const bodyLines = matchedDone.length
        ? matchedDone.map(
            (task) =>
              `- [[tasks/${task.id}|${task.title}]]（${task.tags.map((g) => `#${g}`).join(' ')} · ✓ ${task.completed.slice(0, 10)}）`
          )
        : ['- 当前回顾筛选下暂无完成记录']
      const content = [
        '---',
        `title: ${meta.scope} 任务${meta.label}`,
        `filter: "${filterSummary}"`,
        `completed_count: ${matchedDone.length}`,
        '---',
        '',
        `## 完成清单（${matchedDone.length} 件）`,
        ...bodyLines
      ].join('\n')

      const existing = state.taskReviews.find((item) => item.path === path)
      if (existing && existing.content === content) return state

      const review = {
        id: `review-${state.clock + 1}`,
        period,
        label: meta.label,
        path,
        filterTag: filter.tag,
        filterQuery: filter.query,
        completedCount: matchedDone.length,
        content,
        at: state.clock + 1
      }
      const nextReviews = existing
        ? state.taskReviews.map((item) => (item.path === path ? review : cloneReview(item)))
        : [...state.taskReviews.map(cloneReview), review]

      return say(
        withSnapshot(
          state,
          {
            kind: 'tasks',
            source: 'ark(plugin:tasks)',
            message: `ark(plugin:tasks): review ${path}`,
            diff: diffLines(existing ? existing.content : '', content),
            previousTaskReviews: state.taskReviews.map(cloneReview),
            reviewPath: path
          },
          { sidebarTab: 'tasks', taskReviews: nextReviews }
        ),
        'agent',
        `已生成${meta.label}：${path}（遵循当前回顾筛选，收录 ${matchedDone.length} 条可 [[链接]] 完成项，支持一键撤销）。`
      )
    }

    case 'attach-chat-context': {
      const label = (action.label || '').trim()
      if (!label) return state
      const next = state.chatAttachments.some((item) => item.label === label)
        ? state.chatAttachments
        : [...state.chatAttachments, { kind: action.kind || 'note', label }]
      return {
        ...state,
        sidebarTab: 'chat',
        chatAttachments: next
      }
    }

    case 'send-chat-message': {
      const text = (action.text || '').trim()
      if (!text) return state
      if (/\/revise|改稿/i.test(text)) {
        const userState = say({ ...state, sidebarTab: 'chat', chatAttachments: [] }, 'user', text)
        return dispatch(userState, { type: 'revise-annotations', notePath: state.note.path })
      }
      const userState = say({ ...state, sidebarTab: 'chat', chatAttachments: [] }, 'user', text)
      const openAnns = userState.annotations.filter(
        (a) => a.notePath === userState.note.path && a.status === 'open'
      ).length
      const reply = `已收到「${text}」（当前聚焦笔记：${userState.note.path}，未解决批注 ${openAnns} 条）。需要改稿可直接去「批注」Tab 点「一键交给 Agent 改稿」，或用右侧插件做采集、园丁整理与任务调度。`
      return say(userState, 'agent', reply, [
        { tool: 'read', arg: userState.note.path, result: '读取当前笔记与已确认记忆', ms: 9 },
        { tool: 'recall', arg: text.slice(0, 16), result: '命中 2 条笔记片段', ms: 18 }
      ])
    }

    case 'run-channel-action': {
      const channel = channelOf(action.host)
      if (!channel) return state

      switch (action.action) {
        case 'organize-note':
          return dispatch(state, { type: 'organize-note' })

        case 'inspect-history':
          return { ...state, sidebarTab: 'history' }

        case 'request-agentmail-send':
          return dispatch(state, { type: 'request-agentmail-send' })

        case 'collect-submit':
          return dispatch(state, {
            type: 'collect-submit',
            url: 'https://www.bilibili.com/video/BV1GJ411x7h7',
            host: action.host
          })

        case 'list-tasks': {
          const open = state.tasks.filter((task) => task.status !== 'done')
          return say(
            { ...state, sidebarTab: 'chat' },
            'agent',
            `${channel.name} 查到 ${open.length} 个未完成任务：${open
              .map((task) => task.title)
              .join('；')}`,
            [
              {
                tool: 'tasks_list_tasks',
                arg: channel.host,
                result: `返回 ${state.tasks.length} 条`,
                ms: 9
              },
              {
                tool: 'tasks_today',
                arg: '今日到期 / 已逾期',
                result: `今日到期 ${state.tasks.filter((task) => isTaskDueToday(task)).length} 条 · 已逾期 ${
                  state.tasks.filter((task) => isTaskOverdue(task)).length
                } 条`,
                ms: 6
              }
            ]
          )
        }

        case 'resume-thread':
          return say(
            { ...state, sidebarTab: 'chat' },
            'agent',
            `${channel.name} 恢复线程 ${state.thread.slug}（${state.thread.rev}）：${state.thread.summary}`,
            [
              {
                tool: 'context_resume',
                arg: state.thread.slug,
                result: `rev ${state.thread.rev}`,
                ms: 12
              }
            ]
          )

        case 'recall-memory': {
          const inferred = state.memories.filter((memory) => memory.status === 'inferred')
          return say(
            { ...state, sidebarTab: 'chat' },
            'agent',
            `${channel.name} 召回 ${state.memories.length} 条记忆，其中 ${inferred.length} 条标了${MEMORY_INFERRED_PREFIX}，不计入常驻层。`,
            [
              {
                tool: 'memory_search_memory',
                arg: '全部',
                result: `${state.memories.length} 条`,
                ms: 7
              }
            ]
          )
        }

        case 'save-thread':
          return dispatch(state, {
            type: 'save-thread',
            host: action.host,
            baseRev: CURRENT_REV,
            summary: state.thread.summary
          })

        default:
          return state
      }
    }

    case 'request-agentmail-send': {
      if (state.pendingAction && state.pendingAction.status === 'pending') return state
      const clock = state.clock + 1
      const pending = {
        id: `pa-${clock}`,
        channel: 'agentmail',
        tool: 'agentmail_send',
        summary: '把本轮对话的三条结论外发到 demo@example.com（主题：Ark v2 采集链路小结）',
        payloadPreview: {
          to: 'demo@example.com',
          subject: 'Ark v2 采集链路小结',
          body: `${state.thread.summary}\n- Collect 已完成 ${
            state.collectItems.filter((item) => item.status === 'done').length
          } 条入库`,
          via: '标准 MCP 扩展接入（IMAP/SMTP）'
        },
        status: 'pending'
      }
      return say(
        { ...state, pendingAction: pending, sidebarTab: 'chat', clock },
        'agent',
        '整理好了。发给外部邮箱是撤不回来的动作，所以先挂一张确认卡：批准才发，拒绝我把结果回填给模型。'
      )
    }

    case 'resolve-pending-action': {
      const pending = state.pendingAction
      if (!pending || pending.status !== 'pending') return state

      if (action.decision === 'approve') {
        return say(
          {
            ...state,
            pendingAction: { ...pending, status: 'approved' },
            mail: { sentCount: state.mail.sentCount + 1, refusal: state.mail.refusal }
          },
          'agent',
          `已批准，邮件已通过 AgentMail 发出（第 ${
            state.mail.sentCount + 1
          } 封）。这次没有 Vault 写入，所以不产生快照。`
        )
      }

      return say(
        {
          ...state,
          pendingAction: { ...pending, status: 'rejected' },
          mail: {
            sentCount: state.mail.sentCount,
            refusal: '用户拒绝外发，邮件未发送；拒绝结果已回填给模型。'
          }
        },
        'agent',
        '已拒绝：邮件未发送，外部没有任何副作用。拒绝结果回填给模型，这轮到此结束。'
      )
    }

    case 'confirm-memory': {
      const target = state.memories.find((memory) => memory.id === action.id)
      if (!target || target.status === 'confirmed') return state
      const via = action.host || target.via
      const memories = state.memories.map((memory) =>
        memory.id === action.id ? { ...memory, status: 'confirmed', via } : memory
      )
      const clock = state.clock + 1
      return {
        ...state,
        memories,
        clock,
        chat: [
          ...state.chat,
          {
            id: `msg-${clock}`,
            role: 'agent',
            text: `记忆 ${action.id} 已确认，via=${via}。它从这轮起进入 2k 常驻层。`,
            at: clock
          }
        ]
      }
    }

    case 'downgrade-by-channel': {
      const affected = state.memories.filter(
        (memory) => memory.status === 'confirmed' && memory.via === action.host
      )
      if (!affected.length) return state
      const memories = state.memories.map((memory) =>
        affected.some((entry) => entry.id === memory.id)
          ? { ...memory, status: 'inferred' }
          : memory
      )
      const clock = state.clock + 1
      return {
        ...state,
        memories,
        clock,
        chat: [
          ...state.chat,
          {
            id: `msg-${clock}`,
            role: 'agent',
            text: `已按通道降级 ${affected.length} 条（via=${action.host}）：${affected
              .map((memory) => memory.id)
              .join('、')}。其他通道确认的不受影响。`,
            at: clock
          }
        ]
      }
    }

    case 'save-thread': {
      const baseRev = action.baseRev === CURRENT_REV ? state.thread.rev : action.baseRev
      if (baseRev !== state.thread.rev) {
        const clock = state.clock + 1
        const conflict = {
          id: `conflict-${clock}`,
          host: action.host,
          baseRev,
          incomingSummary: action.summary,
          incomingAt: clock
        }
        return {
          ...state,
          clock,
          thread: {
            ...state.thread,
            pendingConflicts: [...state.thread.pendingConflicts, conflict]
          },
          chat: [
            ...state.chat,
            {
              id: `msg-${clock}`,
              role: 'system',
              text: `base_rev ${baseRev} 已过期（当前 ${state.thread.rev}）。${action.host} 的这次保存没有覆盖线程，落进 ark/threads/${state.thread.slug}.pending/ 待合并。`,
              at: clock
            }
          ]
        }
      }

      const clock = state.clock + 1
      const rev = `rev-${fnv1a(
        `${state.thread.slug}|${action.summary}|${action.host}|${state.thread.rev}`
      )}`
      return {
        ...state,
        clock,
        thread: { ...state.thread, rev, summary: action.summary, updatedBy: action.host },
        chat: [
          ...state.chat,
          {
            id: `msg-${clock}`,
            role: 'agent',
            text: `Live State 已由 ${action.host} 保存，${state.thread.rev} → ${rev}。`,
            at: clock
          }
        ]
      }
    }

    case 'run-scenario':
      return runScenario(action.scenario)

    case 'reset':
      return createInitialState()

    default:
      return state
  }
}

/* ── preset scenarios ──────────────────────────────────────────────────── */

/**
 * Each scenario is a short click list, replayed from a fresh state. Deriving the
 * end state from the same actions the buttons fire is what makes switching and
 * reset idempotent: the run has no memory of the previous run.
 */
export function scenarioActions(scenario) {
  switch (scenario) {
    case 'annotate-and-revise':
      return [
        { type: 'open-note', path: GPT_NOTE_PATH },
        { type: 'revise-annotations', notePath: GPT_NOTE_PATH }
      ]

    case 'gardener-plan-and-prune':
      return [
        { type: 'set-sidebar-tab', tab: 'gardener' },
        { type: 'gardener-synthesize', clusterId: 'cl-cache' },
        { type: 'open-note', path: MATURE_CACHE_PATH }
      ]

    case 'cross-channel-collect-mail':
      return [
        {
          type: 'collect-submit',
          url: 'https://www.bilibili.com/video/BV1GJ411x7h7',
          host: 'astrbot-qq'
        },
        { type: 'collect-finish', id: 'c5' },
        { type: 'request-agentmail-send' }
      ]

    case 'vault-write-and-undo':
      return [
        { type: 'organize-note' },
        { type: 'set-sidebar-tab', tab: 'history' },
        { type: 'undo-latest' }
      ]

    case 'memory-and-concurrency':
      return [
        { type: 'set-sidebar-tab', tab: 'memory' },
        { type: 'confirm-memory', id: 'm1', host: 'claude-code' },
        {
          type: 'save-thread',
          host: 'obsidian',
          baseRev: CURRENT_REV,
          summary: '桌面端接上：笔记在左栏，八个 Ark 面板在右栏并可拉伸。'
        },
        {
          type: 'save-thread',
          host: 'claude-code',
          baseRev: STALE_BASE_REV,
          summary: '终端这边的结论：只做两栏就够。'
        },
        { type: 'set-workspace-tab', tab: 'channels' }
      ]

    default:
      return []
  }
}

export function runScenario(scenario) {
  const start = { ...createInitialState(), scenario }
  return scenarioActions(scenario).reduce((current, action) => dispatch(current, action), start)
}
