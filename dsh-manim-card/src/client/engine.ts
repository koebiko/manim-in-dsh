// 渲染引擎配置（web / ce）与 Host 依赖自检的取数层。
//
// 为什么放在 Host 路由后面：CE 模式要 Host 一起参与（导出 mp4、就绪探测），
// 引擎选择必须两端读到同一份；localStorage 只有浏览器自己看得到。
//
// 这是一份**全局默认值**：配置面写它，卡片挂载时读它。卡片头部那颗引擎开关只是
// **当前卡片的临时预览**（见 components/card.tsx 的 localEngine）——不写这里、不广播，
// 所以两张卡可以短暂处在不同引擎上；要改默认值只走配置面。
import { CONFIG_ROUTE, EXPORT_FILE_ROUTE, HEALTH_ROUTE } from '../routes.js'

export type Renderer = 'web' | 'ce'

export interface PluginHealth {
  ok: boolean
  /** 核心包加载结果：ok 或原始错误消息。 */
  core: string
}

let current: Renderer | null = null
let pending: Promise<Renderer> | null = null
const listeners = new Set<(renderer: Renderer) => void>()

function notify(renderer: Renderer): void {
  for (const listener of listeners) listener(renderer)
}

/** 订阅全局引擎。挂载时若已有值会立刻回调一次；返回退订函数。 */
export function subscribeRenderer(listener: (renderer: Renderer) => void): () => void {
  listeners.add(listener)
  if (current !== null) listener(current)
  return () => {
    listeners.delete(listener)
  }
}

/** 读一次全局配置（并发调用共用同一个请求）；读不到按 web 处理并在控制台报原因。 */
export function loadRenderer(): Promise<Renderer> {
  if (current !== null) return Promise.resolve(current)
  if (pending === null) {
    pending = fetch(CONFIG_ROUTE, { headers: { accept: 'application/json' } })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const value = (await response.json()) as { renderer?: unknown }
        return value.renderer === 'ce' ? 'ce' : 'web'
      })
      .catch((error) => {
        // 渲染引擎读失败不该把卡片变成空白——按默认 web 继续。
        console.error('[manim-card] 读取渲染引擎配置失败，按 web 处理：', error)
        return 'web' as const
      })
      .then((value) => {
        current = value
        notify(value)
        return value
      })
      .finally(() => {
        pending = null
      })
  }
  return pending
}

/** 写配置并广播；失败抛错，由调用方回显。 */
export async function saveRenderer(renderer: Renderer): Promise<void> {
  const response = await fetch(CONFIG_ROUTE, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ renderer }),
  })
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new Error(text.length > 0 ? text : `HTTP ${response.status}`)
  }
  current = renderer
  notify(renderer)
}

export async function loadHealth(): Promise<PluginHealth> {
  const response = await fetch(HEALTH_ROUTE, { headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const value = (await response.json()) as { ok?: unknown; core?: unknown }
  return { ok: value.ok === true, core: typeof value.core === 'string' ? value.core : '' }
}

/** CE 模式里 `<video>` 的地址：读回导出目录里的 mp4（Host 会校验路径边界）。 */
export function exportFileUrl(path: string): string {
  return `${EXPORT_FILE_ROUTE}?path=${encodeURIComponent(path)}`
}
