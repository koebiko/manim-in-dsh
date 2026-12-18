/**
 * CE 终帧缓存：同一段源码 + 同一画质只让 Host 跑一次 manim。
 *
 * 这条逻辑错了的症状是「点开架子，同一段动画被本机 manim 反复渲染」——
 * 每次都是几秒起步的进程，两处画布就会翻倍。纯缓存行为，直接钉住。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { still } = vi.hoisted(() => ({ still: vi.fn() }))

vi.mock('manim-live', () => ({
  createExportClient: () => ({
    loadExportReadiness: vi.fn(),
    requestExport: vi.fn(),
    requestStill: still,
    revealExport: vi.fn(),
  }),
}))

import { requestStill } from './export'

const done = { ok: true as const, file: '/tmp/still.png', quality: 'h' }

beforeEach(() => {
  still.mockReset()
})

describe('CE 终帧缓存', () => {
  it('同一段源码 + 同一画质只请求一次（并发的两处共用同一个 Promise）', async () => {
    still.mockResolvedValue(done)
    const [first, second] = await Promise.all([
      requestStill('code-a', { quality: 'h' }),
      requestStill('code-a', { quality: 'h' }),
    ])
    expect(still).toHaveBeenCalledTimes(1)
    expect(first).toEqual(done)
    expect(second).toEqual(done)
  })

  it('画质不同就是不同产物，各请求一次', async () => {
    still.mockResolvedValue(done)
    await requestStill('code-b', { quality: 'l' })
    await requestStill('code-b', { quality: 'h' })
    expect(still).toHaveBeenCalledTimes(2)
  })

  it('失败不进缓存：下次要能真的重跑', async () => {
    still.mockResolvedValueOnce({ ok: false, reason: 'render', error: 'boom' })
    still.mockResolvedValueOnce(done)
    const failed = await requestStill('code-c')
    expect(failed.ok).toBe(false)
    const retried = await requestStill('code-c')
    expect(retried.ok).toBe(true)
    expect(still).toHaveBeenCalledTimes(2)
  })
})
