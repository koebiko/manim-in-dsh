// 插件全局配置的落盘与 HTTP 面：目前只有一项「渲染引擎」（web / ce）。
//
// 为什么放 Host 而不是 localStorage：CE 模式要 Host 侧参与（导出 mp4、就绪探测），
// 引擎选择必须是两端读到的同一份；而且用户换浏览器 / 清缓存不该把设置丢了。
//
// 文件位置由调用方给（与 Pyodide 缓存同一个根，见 index.js 的 configPath）——本模块只管
// 「读 / 写 / 校验」这三件事，不猜目录。

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { CONFIG_ROUTE } from '../routes.js'
import { readJsonBody, sendJson } from './http.js'

/** 可选引擎：web = 浏览器内 manim-web 即时渲染；ce = 本机 manim CLI 渲 mp4 后在卡片里播放。 */
export const RENDERERS = ['web', 'ce']

const DEFAULT_CONFIG = { renderer: 'web' }

function normalize(raw) {
  const renderer = raw !== null && typeof raw === 'object' && RENDERERS.includes(raw.renderer) ? raw.renderer : DEFAULT_CONFIG.renderer
  return { renderer }
}

/** 一个进程内只有一份（与 createLocalExport 同口径）。 */
export function createConfigStore(file) {
  let cached = null
  const load = () => {
    if (cached !== null) return cached
    try {
      cached = normalize(JSON.parse(readFileSync(file, 'utf8')))
    } catch (error) {
      if (error?.code !== 'ENOENT') console.error(`[manim-card] 配置读取失败（${file}）：`, error)
      cached = { ...DEFAULT_CONFIG }
    }
    return cached
  }
  const save = (patch) => {
    const next = normalize({ ...load(), ...patch })
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
    cached = next
    return next
  }
  return { load, save }
}

/** `GET /config` 读；`PUT /config` 写（正文 `{ renderer }`，非法值当场 400）。 */
export function configRoute(store) {
  return {
    kind: 'prefix',
    path: CONFIG_ROUTE,
    handler: async (request, response) => {
      try {
        if (request.method === 'GET') {
          sendJson(response, 200, store.load())
          return
        }
        if (request.method === 'PUT') {
          const body = await readJsonBody(request)
          if (body?.renderer !== undefined && !RENDERERS.includes(body.renderer)) {
            sendJson(response, 400, { error: `renderer 只能是 ${RENDERERS.join(' / ')}` })
            return
          }
          sendJson(response, 200, store.save({ renderer: body?.renderer }))
          return
        }
        response.statusCode = 405
        response.end()
      } catch (error) {
        console.error(`[manim-card] config route failed (${request.url}):`, error)
        sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) })
      }
    },
  }
}
