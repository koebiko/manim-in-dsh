// 同一段动画的「版本槽」：模型改一次、再调一次 manim_card，卡片不该越堆越多。
//
// 工具的可选参数 `scene` 是稳定标识（如 `unit-circle`）。客户端把所有挂载中的、同 scene 的卡
// 按 seq 排序：**最新那版展开**，旧版折叠成一行「第 N 版 · 已被最新版替换」，可手动展开。
//
// 为什么放在客户端而不是改工具/会话：聊天记录是 append-only 的，宿主不会允许工具回写旧回执；
// 但「哪张卡该展开」是纯展示决策，客户端完全知道（所有卡片都挂载着）。会话切换时卡片卸载，
// 登记随之清掉，不会串到别的会话。
export interface SceneRegistration {
  scene: string
  callId: string
  seq: number
}

export interface SceneVersionInfo {
  /** 自己是不是最新版。 */
  latest: boolean
  /** 自己的版本号（同 scene 内按 seq 从 1 开始）。 */
  version: number
  /** 最新版的版本号（折叠文案里用）。 */
  latestVersion: number
  /** 同 scene 当前挂载的总数。 */
  total: number
}

const entries = new Map<string, SceneRegistration>()
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

function sortedFor(scene: string): SceneRegistration[] {
  return [...entries.values()].filter((item) => item.scene === scene).sort((a, b) => a.seq - b.seq)
}

/** 某张卡在当前挂载集合里的版本位置；没登记过回 null（不参与版本槽）。 */
export function sceneVersionInfo(callId: string): SceneVersionInfo | null {
  const own = entries.get(callId)
  if (own === undefined) return null
  const list = sortedFor(own.scene)
  const index = list.findIndex((item) => item.callId === callId)
  if (index < 0) return null
  return {
    latest: index === list.length - 1,
    version: index + 1,
    latestVersion: list.length,
    total: list.length,
  }
}

/** 登记一张卡；返回注销函数（组件卸载时调用）。 */
export function registerSceneVersion(registration: SceneRegistration): () => void {
  entries.set(registration.callId, registration)
  notify()
  return () => {
    if (entries.delete(registration.callId)) notify()
  }
}

/** 订阅「版本关系变化」（新卡挂载 / 旧卡卸载）。 */
export function subscribeSceneVersions(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
