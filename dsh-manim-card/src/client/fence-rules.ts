// 围栏卡片的两条纯规则：围栏正文怎么认出卡片引用，以及同一引用重复挂载时的卡片身份。
//
// 模型拿到的回执里有一个 `fence`，形如：
//
//   ```manim
//   ref:<32位十六进制>
//   ```
//
// 围栏正文只有一条 ref 行。普通 Markdown 围栏正文不是 ref（例如用户自己写的 ```manim 代码）时
// 一律当普通代码块，不抢宿主对围栏的原样渲染。

export type ParsedFence =
  | { kind: 'plain' }
  | { kind: 'ref'; id: string }
  | { kind: 'malformed' }

/**
 * 解析围栏正文。只有 ref: 开头才算卡片引用；格式不对归 malformed（卡片位置显示报错），
 * 其它内容归 plain（原样显示代码块）。
 */
export function parseFenceRef(code: string): ParsedFence {
  const body = code.trim()
  if (!/^ref\s*:/iu.test(body)) return { kind: 'plain' }
  const match = /^ref\s*:\s*([0-9a-f]{32})$/u.exec(body)
  return match === null ? { kind: 'malformed' } : { kind: 'ref', id: match[1]! }
}

export interface FenceIdentity {
  /** 传给 ManimCard 的卡片身份（调度队列 / 版本槽 / 卡片架 / 导出记录都靠它）。 */
  callId: string
  /** 组件卸载时归还槽位；重复调用无副作用。 */
  release: () => void
}

/** 每个引用当前占用的槽位：第一条叫 fence:<ref>，同引用重复挂载依次 :2、:3…… */
const active = new Map<string, Set<number>>()

/**
 * 给一条围栏卡片分配身份。
 *
 * 同一段动画在不同消息里被引用两次时，两条卡片不能共用同一个 callId（渲染队列与卡片架
 * 按 callId 建索引，会互相覆盖）；而正常只有一条时身份稳定为 `fence:<ref>`，
 * 刷新、切会话、重挂后仍指向同一张卡的导出记录。
 */
export function acquireFenceIdentity(ref: string): FenceIdentity {
  let slots = active.get(ref)
  if (slots === undefined) {
    slots = new Set()
    active.set(ref, slots)
  }
  let slot = 0
  while (slots.has(slot)) slot += 1
  slots.add(slot)
  const callId = slot === 0 ? `fence:${ref}` : `fence:${ref}:${slot + 1}`
  let released = false
  return {
    callId,
    release() {
      if (released) return
      released = true
      const current = active.get(ref)
      if (current === undefined) return
      current.delete(slot)
      if (current.size === 0) active.delete(ref)
    },
  }
}
