// 右侧「卡片架」的数据源：本会话所有已挂载的 Manim 卡片，按生成顺序垂直排列。
//
// 为什么复用挂载登记、不另建一条会话订阅：宿主把聊天记录全量挂着（见 components/card.tsx
// 顶部注），客户端本来就知道这个会话里有哪些卡；卡片挂载时登记、卸载时注销，架子就与聊天
// 一一对应——切会话卡片卸载，登记自然清空，不会串到别的会话。
//
// 同一 scene 只留最新一版，与聊天里的版本槽同口径（见 scene-versions.ts）：模型改一次动画
// 会再调一次 manim_card，旧版不该在架子上多占一页。
import { useSyncExternalStore } from 'react'
import type { ManimFeedback } from './definition'

export interface ShelfCard {
  callId: string
  seq: number
  stepKey: string
  python: string
  scene?: string
  feedback?: ManimFeedback
  interrupted?: true
}

const entries = new Map<string, ShelfCard>()
/** 首次登记的先后：seq 相同时（认不出 step 的卡 seq 可能是 0）按挂载顺序排，结果稳定。 */
const ranks = new Map<string, number>()
let nextRank = 0
const listeners = new Set<() => void>()

let snapshot: ShelfCard[] = []
let dirty = true

function changed(): void {
  dirty = true
  for (const listener of listeners) listener()
}

/**
 * 内容是否一样。流式期间引擎会把同一次 `start()` 重放好几次（见 definition.ts 的 `bornLive`），
 * 每次都给一个新 data 对象；内容没变就不该把整列重渲一遍。
 */
function sameCard(a: ShelfCard, b: ShelfCard): boolean {
  return a.seq === b.seq
    && a.stepKey === b.stepKey
    && a.python === b.python
    && a.scene === b.scene
    && a.interrupted === b.interrupted
    && a.feedback?.ok === b.feedback?.ok
    && a.feedback?.error === b.feedback?.error
}

/** 登记一张卡；返回注销函数（组件卸载时调用）。缺 callId 的卡没有身份，不登记。 */
export function registerShelfCard(card: ShelfCard): () => void {
  if (card.callId === '') return () => {}
  const current = entries.get(card.callId)
  // 内容没变就**保留旧对象**：列表项按对象引用 memo，换掉它等于让整列白渲一遍。
  if (current === undefined || !sameCard(current, card)) {
    entries.set(card.callId, card)
    if (!ranks.has(card.callId)) ranks.set(card.callId, nextRank++)
    changed()
  }
  // 注销只收自己装进去的那一份：同一张卡短暂重挂时，旧登记的 cleanup 不许删掉新登记。
  const installed = entries.get(card.callId)
  return () => {
    if (entries.get(card.callId) !== installed) return
    entries.delete(card.callId)
    ranks.delete(card.callId)
    changed()
  }
}

/** 当前该出现在架子上的卡：同 scene 只留最新版，按 seq（其次挂载顺序）升序。 */
function compute(): ShelfCard[] {
  const all = [...entries.values()]
  const latest = new Map<string, ShelfCard>()
  for (const card of all) {
    if (card.scene === undefined) continue
    const current = latest.get(card.scene)
    if (current === undefined || card.seq >= current.seq) latest.set(card.scene, card)
  }
  return all
    .filter((card) => card.scene === undefined || latest.get(card.scene) === card)
    .sort((a, b) => a.seq - b.seq || (ranks.get(a.callId) ?? 0) - (ranks.get(b.callId) ?? 0))
}

/** 当前快照（同一次变更内返回同一个数组，`useSyncExternalStore` 要求按引用比较）。 */
export function shelfSnapshot(): ShelfCard[] {
  if (dirty) {
    snapshot = compute()
    dirty = false
  }
  return snapshot
}

export function subscribeShelf(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 架子面板订阅这一份：任何卡片挂载 / 卸载都会让列表重排。 */
export function useShelfCards(): ShelfCard[] {
  return useSyncExternalStore(subscribeShelf, shelfSnapshot)
}
