// 导出视频的取数：绑定核心包的本机 CLI 导出客户端到本插件的路由。
// 形状校验口径（读不通的都往保守那一侧倒：就绪 = 不可用、定位 = 失败）都在核心包
// `manim-live`——任何消费者都能用，不必依赖本插件。
//
// 这里只管**本机渲染**那条路：源码交给 Host、起本机进程、回磁盘路径。浏览器那条不走这里的
// 取数层（也不需要路由），卡片直接把画布交给核心包的 `browserVideo`。
import {
  createExportClient,
  type ExportMissing,
  type ExportReadiness,
  type LocalExportResult as ExportResult,
  type RevealCode,
  type RevealResult,
} from 'manim-live'
import { EXPORT_ROUTE } from '../routes.js'

const client = createExportClient({ exportUrl: EXPORT_ROUTE })

/** 拿就绪结论（Host 侧有缓存，很快；首次会真跑一遍探测，可能几秒）。 */
export const loadExportReadiness = (): Promise<ExportReadiness> => client.loadExportReadiness()

/** 真导出：把源码交给本机 manim 渲染成 mp4，回文件路径。HTTP 层失败抛错，业务失败走 `ok:false`。 */
export const requestExport = (python: string, options?: { quality?: string }): Promise<ExportResult> =>
  client.requestExport(python, options)

/**
 * 终帧 PNG 按「源码 + 画质」缓存。
 *
 * 为什么要缓存：CE 模式下同一段代码有两处会要终帧——聊天卡与右侧卡片架的各一块画布——
 * 而每一次 requestStill 都是 Host 真起一遍 manim CLI（几秒起步）。缓存之后第二处直接拿同一个
 * 文件路径，换引擎 / 收起再开架子也都不用重跑。
 *
 * 失败**不进缓存**：环境可能刚装好，用户重试时要能真的重跑。条目上限按源码段数收一下，
 * 免得一个长会话把所有生成过的代码都留在内存里。
 */
const STILL_CACHE_LIMIT = 64
const stillCache = new Map<string, Promise<ExportResult>>()

/** 只渲终帧 PNG（CE 卡片先出图）；形状与 `requestExport` 一致。 */
export function requestStill(python: string, options?: { quality?: string }): Promise<ExportResult> {
  const key = `${options?.quality ?? ''}\u0000${python}`
  const hit = stillCache.get(key)
  if (hit !== undefined) return hit
  const task = client.requestStill(python, options).then(
    (result) => {
      if (!result.ok) stillCache.delete(key)
      return result
    },
    (error: unknown) => {
      stillCache.delete(key)
      throw error
    },
  )
  if (stillCache.size >= STILL_CACHE_LIMIT) {
    const oldest = stillCache.keys().next().value
    if (oldest !== undefined) stillCache.delete(oldest)
  }
  stillCache.set(key, task)
  return task
}

/** 在系统的文件浏览器里定位导出的文件；`checkOnly` 只问「还在不在」，不打开（恢复导出记录时核对用）。 */
export const revealExport = (path: string, options?: { checkOnly?: boolean }): Promise<RevealResult> =>
  client.revealExport(path, options)

export type { ExportMissing, ExportReadiness, RevealCode, RevealResult } from 'manim-live'
export type { LocalExportResult as ExportResult } from 'manim-live'
