/**
 * 整屏重画审计：每步重建整套对象、再 FadeOut 旧的 + FadeIn 新的（PPT 式翻页刷新）
 * 在干跑阶段就被拦下；局部换字、Transform、animate.move_to 与终场淡出不误伤。
 *
 * 用例按真实干跑桥收到的线格式手搓（create 的 VGroup 参数与 method('add') 是 `{ __handle }` 标记，
 * 动画是 AnimationSpec），不依赖真 Pyodide。
 */
import { describe, expect, it } from 'vitest'
import { createRedrawAuditBridge, formatRedraws } from './redraw-audit.js'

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
  const calls = { play: [] as unknown[], add: [] as unknown[], method: [] as unknown[] }
  const bridge = {
    create() {
      return next++
    },
    method(handle: number, name: string, args: unknown[], kwargs: Record<string, unknown>) {
      calls.method.push([handle, name, args, kwargs])
      return { __handle: handle }
    },
    getAttr(handle: number) {
      return { __handle: handle }
    },
    add(handle: number, mobjects: number[]) {
      calls.add.push([handle, mobjects])
    },
    async play(handle: number, animations: AnimSpec[], kwargs: Record<string, unknown>) {
      calls.play.push([handle, animations, kwargs])
    },
    async wait() {},
    async flush() {},
  }
  return { bridge, calls }
}

function auditOf() {
  const inner = fakeInner()
  const audit = createRedrawAuditBridge(inner.bridge)
  return { audit, calls: inner.calls, b: audit.bridge as unknown as LooseBridge }
}

const leaf = (b: LooseBridge, kind = 'Text') => b.create(kind, [], {})
const group = (b: LooseBridge, ...children: number[]) =>
  b.create('VGroup', children.map((handle) => ({ __handle: handle })), {})

const fadeIn = (handle: number): AnimSpec => ({ kind: 'FadeIn', targets: [{ __handle: handle }], kwargs: {} })
const fadeOut = (handle: number): AnimSpec => ({ kind: 'FadeOut', targets: [{ __handle: handle }], kwargs: {} })
const write = (handle: number): AnimSpec => ({ kind: 'Write', targets: [{ __handle: handle }], kwargs: {} })
const createAnim = (handle: number): AnimSpec => ({ kind: 'Create', targets: [{ __handle: handle }], kwargs: {} })

const play = (b: LooseBridge, animations: AnimSpec[], kwargs: Record<string, unknown> = { run_time: 0.85 }) =>
  b.play(0, animations, kwargs)

describe('整屏重画检测', () => {
  it('B 树逐步重画形态（FadeOut 旧树 + 环 + 说明，FadeIn 新建的树 + 说明）→ 命中', async () => {
    const { audit, b } = auditOf()
    const title = leaf(b)
    const subtitle = leaf(b)
    await play(b, [write(title), fadeIn(subtitle)])
    const oldTree = group(b, leaf(b, 'Line'), leaf(b, 'Rectangle'), leaf(b, 'Text'))
    const oldCap = leaf(b)
    await play(b, [fadeIn(oldTree), fadeIn(oldCap)])
    const ring = leaf(b, 'Rectangle')
    await play(b, [createAnim(ring)])
    const newTree = group(b, leaf(b), leaf(b), leaf(b), leaf(b), leaf(b))
    const newCap = leaf(b)
    await play(b, [fadeOut(oldTree), fadeOut(ring), fadeOut(oldCap), fadeIn(newTree), fadeIn(newCap)])

    expect(audit.redraws).toHaveLength(1)
    expect(audit.redraws[0]).toMatchObject({
      kind: 'crossfade',
      play: 4,
      exitsCount: 3,
      exitsMass: 5,
      entrancesCount: 2,
      entrancesMass: 6,
      sceneMass: 7,
    })
    expect(formatRedraws(audit.redraws)).toContain('整屏重画')
    expect(formatRedraws(audit.redraws)).toContain('第 4 个 self.play')
  })

  it('单个公式 / 短标签接力换字（1 个图元）→ 不拦', async () => {
    const { audit, b } = auditOf()
    const title = leaf(b)
    await play(b, [write(title)])
    const graph = group(b, leaf(b, 'Line'), leaf(b, 'Axes'), leaf(b, 'Dot'), leaf(b, 'Curve'))
    await play(b, [createAnim(graph)])
    const oldLabel = leaf(b)
    await play(b, [fadeIn(oldLabel)])
    const newLabel = leaf(b)
    await play(b, [fadeOut(oldLabel), fadeIn(newLabel)])

    expect(audit.redraws).toEqual([])
  })

  it('Transform / animate.move_to 连续变形 → 不拦', async () => {
    const { audit, b } = auditOf()
    const oldTree = group(b, leaf(b), leaf(b), leaf(b))
    await play(b, [fadeIn(oldTree)])
    const newTree = group(b, leaf(b), leaf(b), leaf(b), leaf(b))
    await play(b, [{ kind: 'Transform', targets: [{ __handle: oldTree }, { __handle: newTree }], kwargs: {} }])
    await play(b, [{
      kind: 'animate',
      targets: [{ __handle: oldTree }],
      kwargs: {},
      calls: [{ name: 'moveTo', args: [[0, 1, 0]], kwargs: {} }],
    }])
    await play(b, [{ kind: 'ReplacementTransform', targets: [{ __handle: oldTree }, { __handle: newTree }], kwargs: {} }])

    expect(audit.redraws).toEqual([])
  })

  it('清场后拆成两拍再重建整屏 → 照样拦（rebuild）', async () => {
    const { audit, b } = auditOf()
    const oldTree = group(b, leaf(b), leaf(b), leaf(b), leaf(b))
    const oldCap = leaf(b)
    await play(b, [fadeIn(oldTree), fadeIn(oldCap)])
    await play(b, [fadeOut(oldTree), fadeOut(oldCap)])
    const newTree = group(b, leaf(b), leaf(b), leaf(b), leaf(b))
    const newCap = leaf(b)
    await play(b, [fadeIn(newTree), fadeIn(newCap)])

    expect(audit.redraws).toHaveLength(1)
    expect(audit.redraws[0]).toMatchObject({
      kind: 'rebuild',
      where: 'play',
      play: 3,
      wipeHow: 'play',
      wipePlay: 2,
      exitsMass: 5,
      entrancesMass: 5,
    })
    expect(formatRedraws(audit.redraws)).toContain('拆成两拍也还是整屏换页')
  })

  it('self.clear() 后 self.add() 瞬间放回整屏 → 拦', async () => {
    const { audit, b } = auditOf()
    const oldTree = group(b, leaf(b), leaf(b), leaf(b), leaf(b))
    await play(b, [fadeIn(oldTree)])
    b.method(0, 'clear', [], {})
    const newTree = group(b, leaf(b), leaf(b), leaf(b), leaf(b))
    b.add(0, [newTree])

    expect(audit.redraws).toHaveLength(1)
    expect(audit.redraws[0]).toMatchObject({
      kind: 'rebuild',
      where: 'add',
      wipeHow: 'clear',
      exitsMass: 4,
      entrancesMass: 4,
    })
    expect(formatRedraws(audit.redraws)).toContain('self.clear()')
    expect(formatRedraws(audit.redraws)).toContain('self.add(...)')
  })

  it('self.remove() 清掉主体后下一拍 FadeIn 新树 → 拦', async () => {
    const { audit, b } = auditOf()
    const oldTree = group(b, leaf(b), leaf(b), leaf(b), leaf(b))
    await play(b, [fadeIn(oldTree)])
    b.method(0, 'remove', [{ __handle: oldTree }], {})
    const newTree = group(b, leaf(b), leaf(b), leaf(b), leaf(b))
    await play(b, [fadeIn(newTree)])

    expect(audit.redraws).toHaveLength(1)
    expect(audit.redraws[0]).toMatchObject({
      kind: 'rebuild',
      where: 'play',
      wipeHow: 'remove',
      play: 2,
      wipePlay: 1,
    })
  })

  it('终场淡出（没有重建）与开场 self.add 都不拦', async () => {
    const { audit, b } = auditOf()
    const title = leaf(b)
    const tree = group(b, leaf(b), leaf(b), leaf(b), leaf(b), leaf(b))
    b.add(0, [title, tree])
    expect(audit.redraws).toEqual([])
    await play(b, [fadeOut(tree), fadeOut(title)])
    expect(audit.redraws).toEqual([])
  })

  it('清场后只补一条小注释（图元数少 / 规模远小于被清掉的画面）→ 不拦', async () => {
    const { audit, b } = auditOf()
    const tree = group(b, leaf(b), leaf(b), leaf(b), leaf(b), leaf(b), leaf(b))
    const cap = leaf(b)
    await play(b, [fadeIn(tree), fadeIn(cap)])
    await play(b, [fadeOut(tree), fadeOut(cap)])
    const note = leaf(b)
    await play(b, [fadeIn(note)])
    expect(audit.redraws).toEqual([])
  })

  it('AnimationGroup 里套整屏替换 → 也能穿透识别', async () => {
    const { audit, b } = auditOf()
    const oldTree = group(b, leaf(b), leaf(b), leaf(b), leaf(b))
    await play(b, [fadeIn(oldTree)])
    const newTree = group(b, leaf(b), leaf(b), leaf(b), leaf(b))
    await play(b, [{
      kind: 'AnimationGroup',
      targets: [{ __animations: [fadeOut(oldTree), fadeIn(newTree)] }],
      kwargs: {},
    }])
    expect(audit.redraws).toHaveLength(1)
    expect(audit.redraws[0]).toMatchObject({ kind: 'crossfade', play: 2 })
  })
})
