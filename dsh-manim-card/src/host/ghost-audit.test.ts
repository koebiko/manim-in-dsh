/**
 * 重叠交叉淡化（残影）审计：同一拍里把旧图形 FadeOut、同时把新图形 FadeIn 在重叠位置 →
 * 干跑阶段拦下；Transform / 两拍串行 / 纯文字标签换字 / 位置不重叠都放行。
 *
 * 用例按真实干跑桥收到的线格式手搓（create 的 VGroup 参数与 method('add') 是 `{ __handle }`
 * 标记，动画是 AnimationSpec），不依赖真 Pyodide。
 */
import { describe, expect, it } from 'vitest'
import { createGhostAuditBridge, formatOverlaps } from './ghost-audit.js'

interface AnimSpec {
  kind: string
  targets: unknown[]
  kwargs?: Record<string, unknown>
}

interface LooseBridge {
  create: (kind: string, args: unknown[], kwargs: Record<string, unknown>) => number
  method: (handle: number, name: string, args: unknown[], kwargs: Record<string, unknown>) => unknown
  getAttr: (handle: number, name: string) => unknown
  add: (handle: number, mobjects: number[]) => void
  play: (handle: number, animations: AnimSpec[], kwargs: Record<string, unknown>) => Promise<unknown>
  wait: (handle: number, duration: number) => Promise<unknown>
  flush: () => Promise<unknown>
}

function fakeInner() {
  let next = 1
  const bridge = {
    create() {
      return next++
    },
    method(handle: number) {
      return { __handle: handle }
    },
    getAttr(handle: number) {
      return { __handle: handle }
    },
    add() {},
    async play() {},
    async wait() {},
    async flush() {},
  }
  return bridge
}

function auditOf() {
  const inner = fakeInner()
  const audit = createGhostAuditBridge(inner)
  return { audit, b: audit.bridge as unknown as LooseBridge }
}

const rect = (b: LooseBridge, width: number, height: number, center: number[]) => {
  const handle = b.create('Rectangle', [], { width, height, fill_opacity: 0.35 })
  b.method(handle, 'move_to', [center], {})
  return handle
}

const cell = (b: LooseBridge, width: number, height: number) => {
  const box = b.create('Rectangle', [], { width, height, fill_opacity: 0.35 })
  const text = b.create('Text', [], {})
  const group = b.create('VGroup', [{ __handle: box }, { __handle: text }], {})
  return group
}

/** 模拟 make_node：每 key 一组 cell，arrange(RIGHT, buff=0)，再 move_to 到 center。 */
const node = (b: LooseBridge, keys: number, width: number, height: number, center: number[]) => {
  const cells = Array.from({ length: keys }, () => cell(b, width, height))
  const group = b.create('VGroup', cells.map((handle) => ({ __handle: handle })), {})
  b.method(group, 'arrange', [[1, 0, 0]], { buff: 0 })
  b.method(group, 'move_to', [center], {})
  return group
}

const fadeIn = (handle: number): AnimSpec => ({ kind: 'FadeIn', targets: [{ __handle: handle }], kwargs: {} })
const fadeOut = (handle: number): AnimSpec => ({ kind: 'FadeOut', targets: [{ __handle: handle }], kwargs: {} })
const play = (b: LooseBridge, animations: AnimSpec[], kwargs: Record<string, unknown> = { run_time: 1.1 }) =>
  b.play(0, animations, kwargs)

describe('重叠交叉淡化（残影）检测', () => {
  it('B 树合并坏形态（FadeOut 旧 f/g + FadeIn 新合并结点，同拍且位置重叠）→ 命中', async () => {
    const { audit, b } = auditOf()
    const f = node(b, 1, 0.58, 0.52, [0.8, -1.45, 0])
    const g = node(b, 1, 0.58, 0.52, [2.4, -1.45, 0])
    const ringF = rect(b, 0.72, 0.66, [0.8, -1.45, 0])
    const ringG = rect(b, 0.72, 0.66, [2.4, -1.45, 0])
    const merged = node(b, 2, 0.58, 0.52, [1.6, -1.45, 0])
    const capOld = b.create('Text', [], {})
    b.method(capOld, 'move_to', [[0, -3.12, 0]], {})
    const capNew = b.create('Text', [], {})
    b.method(capNew, 'move_to', [[0, -3.12, 0]], {})
    await play(b, [
      fadeOut(f), fadeOut(g), fadeOut(ringF), fadeOut(ringG),
      fadeIn(merged), fadeIn(capNew), fadeOut(capOld),
    ])

    expect(audit.overlaps).toHaveLength(1)
    expect(audit.overlaps[0]!.play).toBe(1)
    expect(audit.overlaps[0]!.pairs.length).toBeGreaterThanOrEqual(1)
    const text = formatOverlaps(audit.overlaps)
    expect(text).toContain('残影')
    expect(text).toContain('第 1 个 self.play')
    expect(text).toContain('位置重叠')
    expect(text).toContain('Transform')
  })

  it('合并正解形态：旧框 Transform 成宽框 + 文字位移 + 只有纯文字换字 → 不拦', async () => {
    const { audit, b } = auditOf()
    const gBox = rect(b, 0.58, 0.52, [2.4, -1.45, 0])
    const mergedTarget = rect(b, 1.16, 0.52, [1.6, -1.45, 0])
    const lbl58 = b.create('Text', [], {})
    b.method(lbl58, 'move_to', [[2.31, 0.35, 0]], {})
    const lbl60 = b.create('Text', [], {})
    b.method(lbl60, 'move_to', [[2.4, -1.45, 0]], {})
    const capOld = b.create('Text', [], {})
    b.method(capOld, 'move_to', [[0, -3.12, 0]], {})
    const capNew = b.create('Text', [], {})
    b.method(capNew, 'move_to', [[0, -3.12, 0]], {})
    await play(b, [
      { kind: 'Transform', targets: [{ __handle: gBox }, { __handle: mergedTarget }], kwargs: {} },
      { kind: 'animate', targets: [{ __handle: lbl58 }], kwargs: {}, calls: [{ name: 'moveTo', args: [[1.31, -1.45, 0]], kwargs: {} }] },
      { kind: 'animate', targets: [{ __handle: lbl60 }], kwargs: {}, calls: [{ name: 'moveTo', args: [[1.89, -1.45, 0]], kwargs: {} }] },
      fadeOut(capOld), fadeIn(capNew),
    ])
    expect(audit.overlaps).toEqual([])
  })

  it('先 FadeOut 旧框、下一拍才 FadeIn 新框（两拍串行）→ 不拦', async () => {
    const { audit, b } = auditOf()
    const oldBox = rect(b, 0.58, 0.52, [1.6, -1.45, 0])
    await play(b, [fadeOut(oldBox)])
    const newBox = rect(b, 1.16, 0.52, [1.6, -1.45, 0])
    await play(b, [fadeIn(newBox)])
    expect(audit.overlaps).toEqual([])
  })

  it('同位置的纯文字标签换字（Text ↔ Text）→ 不拦', async () => {
    const { audit, b } = auditOf()
    const oldCap = b.create('Text', [], {})
    b.method(oldCap, 'move_to', [[0, -3.12, 0]], {})
    const newCap = b.create('Text', [], {})
    b.method(newCap, 'move_to', [[0, -3.12, 0]], {})
    await play(b, [fadeOut(oldCap), fadeIn(newCap)])
    expect(audit.overlaps).toEqual([])
  })

  it('同拍但位置不重叠（旧框在左、新框在右）→ 不拦', async () => {
    const { audit, b } = auditOf()
    const oldBox = rect(b, 0.58, 0.52, [-3.0, -1.45, 0])
    const newBox = rect(b, 0.58, 0.52, [3.0, -1.45, 0])
    await play(b, [fadeOut(oldBox), fadeIn(newBox)])
    expect(audit.overlaps).toEqual([])
  })

  it('没写 width/height 的图形拿不到确定几何 → 不猜、不误报', async () => {
    const { audit, b } = auditOf()
    const oldBox = b.create('Rectangle', [], {})
    b.method(oldBox, 'move_to', [[0, 0, 0]], {})
    const newBox = b.create('Rectangle', [], {})
    b.method(newBox, 'move_to', [[0, 0, 0]], {})
    await play(b, [fadeOut(oldBox), fadeIn(newBox)])
    expect(audit.overlaps).toEqual([])
  })

  it('AnimationGroup 里套重叠交叉淡化 → 也能穿透识别', async () => {
    const { audit, b } = auditOf()
    const oldBox = rect(b, 0.58, 0.52, [1.6, -1.45, 0])
    const newBox = rect(b, 1.16, 0.52, [1.6, -1.45, 0])
    await play(b, [{
      kind: 'AnimationGroup',
      targets: [{ __animations: [fadeOut(oldBox), fadeIn(newBox)] }],
      kwargs: {},
    }])
    expect(audit.overlaps).toHaveLength(1)
  })
})
