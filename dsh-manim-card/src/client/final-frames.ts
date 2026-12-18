// 共享终帧：同一张卡在聊天流和右侧卡片架各有一块画布，会把同一段 Python 跑两遍。
// 聊天卡跑完把画面拍下来存在这儿，架子直接显示这张图——不再建画布、不再跑解释器。
//
// 值有两种来源，对架子来说都只是「一张图」：
//  - web：`Surface.snapshot()` 给的 data URL（透明底 webp）；
//  - CE：终帧 PNG 的读取地址（`exportFileUrl`）。
//
// 为什么键是 callId：一张卡的身份就是那次工具调用；模型改代码会生成新的 callId，
// 新卡自己会拍新图，旧卡那张留在缓存里等淘汰即可。
import { useSyncExternalStore } from 'react'

/** 最多留多少张：一张 1280×720 的 webp 大约几十 KB，32 张在几 MB 量级。 */
const LIMIT = 32

const frames = new Map<string, string>()
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

/** 记下某张卡的终帧。内容没变就不通知（避免无意义的整列重渲）。 */
export function rememberFinalFrame(callId: string, url: string): void {
  if (callId === '' || url === '') return
  if (frames.get(callId) === url) return
  // 先删再插：Map 的插入序就是淘汰序，最近用到的排到队尾。
  frames.delete(callId)
  frames.set(callId, url)
  if (frames.size > LIMIT) {
    const oldest = frames.keys().next().value
    if (oldest !== undefined) frames.delete(oldest)
  }
  notify()
}

/** 读一张卡的终帧；没有就是 undefined。 */
export function finalFrame(callId: string): string | undefined {
  return frames.get(callId)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 架子用：终帧一出现就从「自己渲染」切到「显示这张图」。 */
export function useFinalFrame(callId: string): string | undefined {
  return useSyncExternalStore(subscribe, () => frames.get(callId))
}
