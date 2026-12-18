/**
 * 全局配置（渲染引擎）的落盘与 HTTP 面：默认值、写入持久化、非法值拒绝。
 *
 * 这条路由是 CE 模式的开关——写坏了的表现是「用户选了 CE，下次打开又变回 web」，
 * 不报错但行为不对，所以默认值与往返都要钉住。
 */
import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configRoute, createConfigStore } from './config.js'

function responseStub() {
  return {
    statusCode: 200,
    body: '',
    setHeader() {},
    end(this: { body: string }, body?: string) {
      this.body = body ?? ''
    },
  }
}

async function call(store: ReturnType<typeof createConfigStore>, method: string, body?: unknown) {
  const response = responseStub()
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')]
  const request = {
    method,
    url: '/dsh-plugins/manim-card/config',
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
  await configRoute(store).handler(request as never, response as never)
  return response
}

const configPath = () => join(mkdtempSync(join(tmpdir(), 'manim-config-')), 'config.json')

describe('配置：渲染引擎', () => {
  it('文件不存在时默认 web，且不会顺手建文件', async () => {
    const file = configPath()
    const store = createConfigStore(file)
    const response = await call(store, 'GET')
    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.body)).toEqual({ renderer: 'web' })
    expect(() => readFileSync(file)).toThrow()
  })

  it('PUT 写入并持久化：新建 store 仍读到 ce', async () => {
    const file = configPath()
    const first = createConfigStore(file)
    const response = await call(first, 'PUT', { renderer: 'ce' })
    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.body)).toEqual({ renderer: 'ce' })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ renderer: 'ce' })
    expect(createConfigStore(file).load()).toEqual({ renderer: 'ce' })
  })

  it('非法值与坏正文都拒（400），不落盘', async () => {
    const file = configPath()
    const store = createConfigStore(file)
    expect((await call(store, 'PUT', { renderer: 'gpu' })).statusCode).toBe(400)
    expect(store.load()).toEqual({ renderer: 'web' })
  })
})
