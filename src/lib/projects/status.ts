/**
 * The states a project entry can be in. Kept in one place because the listing
 * groups by them, the detail page badges them, and the label wording is the
 * part a reader actually uses to decide whether a project is worth opening.
 *
 * `demo` is the odd one out: it is a self-set exercise or a推演 prototype, not
 * something that was built for or shipped to anyone. It gets its own column so
 * a reader scanning the listing never mistakes it for delivered work.
 */
export type ProjectStatus = 'demo' | 'ongoing' | 'shipped' | 'oss' | 'paused'

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  demo: 'Demo',
  ongoing: '在做',
  shipped: '已交付',
  oss: '开源',
  paused: '暂停'
}

/** Listing order: newest and self-set work leads, what has stopped comes last. */
export const STATUS_ORDER: ProjectStatus[] = ['demo', 'ongoing', 'shipped', 'oss', 'paused']

export const STATUS_NOTE: Record<ProjectStatus, string> = {
  demo: '自设命题的推演原型，不是交付过的项目',
  ongoing: '还在推进，会持续更新',
  shipped: '跑通过一版，现在不常动',
  oss: '代码在外，可以直接看',
  paused: '停下来过，经验还在'
}
