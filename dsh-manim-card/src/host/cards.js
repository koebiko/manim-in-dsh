// 最终回答里的动画卡片引用：Host 侧登记代码、Client 凭引用取回。
//
// 为什么不是把代码直接写在最终回答里：模型预检通过后只在围栏里放一行引用，
// 最终回答干净、代码不会被抄错；真源码落在这边按引用存的文件里，历史会话重放时照引用读回。
//
// 每次 manim_card 调用生成一条独立记录（不复用同内容 hash 的旧记录）：
// seq 决定卡片先后与版本槽的新旧，身份不能因为两段代码碰巧一样就撞在一起。
// 记录落盘位置由调用方给（与 Pyodide 缓存同一个数据根，见 paths.js 的 resolveCardsDir）。
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CARD_ROUTE } from '../routes.js'
import { sendJson } from './http.js'

/** 卡片引用：32 位小写十六进制（randomBytes(16)）。 */
const REF_PATTERN = /^[0-9a-f]{32}$/

/** 模型要原样放进最终回答里的围栏。 */
export function fenceFor(ref) {
  return '```manim\nref:' + ref + '\n```'
}

/**
 * 卡片记录存储：按引用读写 `<dir>/<ref>.json`。
 * 写入走临时文件 + rename，避免读到写了一半的 JSON。
 */
export function createCardStore(dir) {
  let lastSeq = 0
  const nextSeq = () => {
    const now = Date.now()
    lastSeq = now > lastSeq ? now : lastSeq + 1
    return lastSeq
  }

  const put = (python, scene) => {
    mkdirSync(dir, { recursive: true })
    const ref = randomBytes(16).toString('hex')
    const record = {
      v: 1,
      ref,
      seq: nextSeq(),
      python,
      ...(scene === undefined ? {} : { scene }),
      createdAt: Date.now(),
    }
    const target = join(dir, `${ref}.json`)
    const temp = `${target}.${process.pid}.tmp`
    writeFileSync(temp, JSON.stringify(record), 'utf8')
    renameSync(temp, target)
    return record
  }

  const get = (ref) => {
    if (!REF_PATTERN.test(ref)) return null
    try {
      const record = JSON.parse(readFileSync(join(dir, `${ref}.json`), 'utf8'))
      if (
        record === null
        || typeof record !== 'object'
        || record.ref !== ref
        || typeof record.python !== 'string'
        || typeof record.seq !== 'number'
      ) return null
      return record
    } catch (error) {
      if (error?.code !== 'ENOENT') console.error(`[manim-card] 读取卡片记录失败（${ref}）：`, error)
      return null
    }
  }

  return { put, get }
}

/** `GET /card/<ref>`：把登记过的源码与 scene 交给 Client 的围栏卡片。 */
export function cardRoute(store) {
  return {
    kind: 'prefix',
    path: CARD_ROUTE,
    handler: async (request, response) => {
      try {
        if (request.method !== 'GET') {
          response.statusCode = 405
          response.end()
          return
        }
        const raw = request.url.slice(CARD_ROUTE.length).split('?')[0]
        let ref
        try {
          ref = decodeURIComponent(raw).replace(/^\//u, '')
        } catch {
          sendJson(response, 400, { error: '卡片引用不合法' })
          return
        }
        if (!REF_PATTERN.test(ref)) {
          sendJson(response, 400, { error: '卡片引用不合法' })
          return
        }
        const record = store.get(ref)
        if (record === null) {
          sendJson(response, 404, { error: '找不到这段动画代码' })
          return
        }
        sendJson(response, 200, {
          ok: true,
          ref: record.ref,
          seq: record.seq,
          python: record.python,
          ...(typeof record.scene === 'string' ? { scene: record.scene } : {}),
        })
      } catch (error) {
        console.error(`[manim-card] card route failed (${request.url}):`, error)
        sendJson(response, 500, { error: error instanceof Error ? error.message : String(error) })
      }
    },
  }
}
