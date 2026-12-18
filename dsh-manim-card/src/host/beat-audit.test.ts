/**
 * 节拍审计桥：同一个 self.play 里把「指针/高亮就位」和「交换/移入」并成一拍时，干跑阶段就能拦下。
 *
 * 用例都按真实干跑桥收到的 AnimationSpec 形状手搓（animate + calls[].name === 'moveTo'，
 * 嵌套组动画在 targets 里是 `{ __animations: [...] }`），不依赖真 Pyodide。
 */
import { describe, expect, it } from 'vitest'
import { createBeatAuditBridge, formatBeatConflicts } from './beat-audit.js'

type Point = [number, number, number]

interface AnimSpec {
  kind: string
  targets: unknown[]
  kwargs?: Record<string, unknown>
  calls?: Array<{ name: string; args: unknown[]; kwargs: Record<string, unknown> }>
}

interface LooseBridge {
  create: (kind: string, args: unknown[], kwargs: Record<string, unknown>) => number
  method: (handle: number, name: string, args: unknown[], kwargs: Record<string, unknown>) => unknown
  play: (handle: number, animations: AnimSpec[], kwargs: Record<string, unknown>) => Promise<unknown>
}

function move(handle: number, point: Point): AnimSpec {
  return {
    kind: 'animate',
    targets: [{ __handle: handle }],
    kwargs: {},
    calls: [{ name: 'moveTo', args: [point], kwargs: {} }],
  }
}

function group(...animations: AnimSpec[]): AnimSpec {
  return { kind: 'AnimationGroup', targets: [{ __animations: animations }], kwargs: {} }
}

/** 假干跑桥：记录转发到的调用，句柄从 1 递增。 */
function fakeInner() {
  let next = 1
  const calls = { create: [] as string[], method: [] as unknown[], play: [] as unknown[] }
  const bridge = {
    create(kind: string, _args: unknown[], _kwargs: Record<string, unknown>) {
      calls.create.push(kind)
      return next++
    },
    method(handle: number, name: string, args: unknown[], kwargs: Record<string, unknown>) {
      calls.method.push([handle, name, args, kwargs])
      return { __handle: handle }
    },
    getAttr(handle: number, _name: string) {
      return { __handle: handle }
    },
    add() {},
    async play(handle: number, animations: unknown[], kwargs: Record<string, unknown>) {
      calls.play.push([handle, animations, kwargs])
    },
    async wait() {},
    async flush() {},
  }
  return { bridge, calls }
}

/** 造一个已定位的物体：create + move_to，返回句柄。 */
function place(bridge: LooseBridge, kind: string, point: Point): number {
  const handle = bridge.create(kind, [], {})
  bridge.method(handle, 'move_to', [point], {})
  return handle
}

const A: Point = [-1.845, 0.45, 0]
const B: Point = [1.845, 0.45, 0]
const C: Point = [0.615, 0.45, 0]

describe('并拍冲突检测', () => {
  it('指针/高亮与交换写进同一个 self.play → 命中（恢复 quick_partition 的并拍形态）', async () => {
    const inner = fakeInner()
    const audit = createBeatAuditBridge(inner.bridge)
    const b = audit.bridge as unknown as LooseBridge
    const tokenARect = place(b, 'RoundedRectangle', A)
    const tokenAText = place(b, 'Text', A)
    const tokenBRect = place(b, 'RoundedRectangle', B)
    const tokenBText = place(b, 'Text', B)
    const label = place(b, 'Text', [C[0], 1.32, 0])
    const ring = place(b, 'Rectangle', C)

    await b.play(0, [
      move(tokenARect, B),
      move(tokenAText, B),
      move(tokenBRect, A),
      move(tokenBText, A),
      move(label, [B[0], 1.32, 0]),
      move(ring, B),
    ], { run_time: 0.65 })

    expect(audit.conflicts).toHaveLength(1)
    const conflict = audit.conflicts[0]
    expect(conflict.play).toBe(1)
    expect(conflict.runTime).toBe(0.65)
    expect(conflict.dst[0]).toBeCloseTo(B[0])
    expect(conflict.dst[1]).toBeCloseTo(B[1])
    expect(conflict.arrivals).toHaveLength(2)
    expect(conflict.vacatedBy.kind).toBe('RoundedRectangle')
    // 内层桥照常收到转发
    expect(inner.calls.play).toHaveLength(1)
  })

  it('拆成「先扫描 → 再交换」两拍后不命中', async () => {
    const inner = fakeInner()
    const audit = createBeatAuditBridge(inner.bridge)
    const b = audit.bridge as unknown as LooseBridge
    const tokenARect = place(b, 'RoundedRectangle', A)
    const tokenAText = place(b, 'Text', A)
    const tokenBRect = place(b, 'RoundedRectangle', B)
    const tokenBText = place(b, 'Text', B)
    const label = place(b, 'Text', [C[0], 1.32, 0])
    const ring = place(b, 'Rectangle', C)
    const posLabel = place(b, 'Text', [A[0], -0.38, 0])

    // 第一拍：指针/高亮就位
    await b.play(0, [move(label, [B[0], 1.32, 0]), move(ring, B)], { run_time: 0.25 })
    // 第二拍：交换 + pos 跟随（不同 y，不抢格子的落点）
    await b.play(0, [
      move(tokenARect, B),
      move(tokenAText, B),
      move(tokenBRect, A),
      move(tokenBText, A),
      move(posLabel, [B[0], -0.38, 0]),
    ], { run_time: 0.45 })

    expect(audit.conflicts).toEqual([])
  })

  it('纯互换（A↔B）不命中', async () => {
    const inner = fakeInner()
    const audit = createBeatAuditBridge(inner.bridge)
    const b = audit.bridge as unknown as LooseBridge
    const a = place(b, 'RoundedRectangle', A)
    const c = place(b, 'RoundedRectangle', B)
    await b.play(0, [move(a, B), move(c, A)], { run_time: 0.5 })
    expect(audit.conflicts).toEqual([])
  })

  it('同源同终点的随动（pivot 与 ring 一起落位）不命中', async () => {
    const inner = fakeInner()
    const audit = createBeatAuditBridge(inner.bridge)
    const b = audit.bridge as unknown as LooseBridge
    const pivot = place(b, 'RoundedRectangle', A)
    const token = place(b, 'RoundedRectangle', C)
    const ring = place(b, 'Rectangle', A)
    await b.play(0, [move(pivot, C), move(token, A), move(ring, C)], { run_time: 0.8 })
    expect(audit.conflicts).toEqual([])
  })

  it('单来源的平移/循环移位不命中', async () => {
    const inner = fakeInner()
    const audit = createBeatAuditBridge(inner.bridge)
    const b = audit.bridge as unknown as LooseBridge
    const x = place(b, 'Rectangle', A)
    const y = place(b, 'Rectangle', B)
    const z = place(b, 'Rectangle', C)
    await b.play(0, [move(x, B), move(y, C), move(z, A)], { run_time: 0.5 })
    expect(audit.conflicts).toEqual([])
  })

  it('嵌套组动画（LaggedStart/AnimationGroup）里的并拍同样命中', async () => {
    const inner = fakeInner()
    const audit = createBeatAuditBridge(inner.bridge)
    const b = audit.bridge as unknown as LooseBridge
    const token = place(b, 'RoundedRectangle', A)
    const other = place(b, 'RoundedRectangle', B)
    const ring = place(b, 'Rectangle', C)
    await b.play(0, [group(move(token, B), move(ring, B), move(other, A))], { run_time: 0.6 })
    expect(audit.conflicts).toHaveLength(1)
  })

  it('相对定位（next_to）后位置未知 → 跳过检查，不误报', async () => {
    const inner = fakeInner()
    const audit = createBeatAuditBridge(inner.bridge)
    const b = audit.bridge as unknown as LooseBridge
    const token = place(b, 'RoundedRectangle', A)
    const other = place(b, 'RoundedRectangle', B)
    const ring = place(b, 'Rectangle', C)
    b.method(ring, 'next_to', [other], {})
    await b.play(0, [move(token, B), move(ring, B), move(other, A)], { run_time: 0.6 })
    expect(audit.conflicts).toEqual([])
  })

  it('落点位置按上一拍结束后的状态更新（第 2 拍才命中）', async () => {
    const inner = fakeInner()
    const audit = createBeatAuditBridge(inner.bridge)
    const b = audit.bridge as unknown as LooseBridge
    const token = place(b, 'RoundedRectangle', A)
    const other = place(b, 'RoundedRectangle', B)
    const ring = place(b, 'Rectangle', C)
    // 第 1 拍：ring 单独移到 D（不与任何离开的物体抢落点）
    const D: Point = [3.075, 0.45, 0]
    await b.play(0, [move(ring, D)], { run_time: 0.25 })
    // 第 2 拍：ring 从 D 飞向 B，同时 A/B 交换
    await b.play(0, [move(token, B), move(other, A), move(ring, B)], { run_time: 0.65 })
    expect(audit.conflicts).toHaveLength(1)
    expect(audit.conflicts[0].play).toBe(2)
    expect(audit.conflicts[0].arrivals).toHaveLength(2)
  })
})

describe('冲突文案', () => {
  it('点名第几个 self.play、落点、两类来源与改法；超过 3 处折叠计数', () => {
    const conflict = {
      play: 6,
      runTime: 0.65,
      dst: [1.845, 0.45, 0] as Point,
      arrivals: [
        { src: [-1.845, 0.45, 0] as Point, kinds: ['RoundedRectangle', 'Text'] },
        { src: [0.615, 0.45, 0] as Point, kinds: ['Rectangle'] },
      ],
      vacatedBy: { kind: 'RoundedRectangle', dst: [-1.845, 0.45, 0] as Point },
    }
    const text = formatBeatConflicts([conflict, { ...conflict, play: 7 }, { ...conflict, play: 8 }, { ...conflict, play: 9 }])
    expect(text).toContain('并拍冲突')
    expect(text).toContain('第 6 个 self.play')
    expect(text).toContain('run_time=0.65s')
    expect(text).toContain('(1.84, 0.45)')
    expect(text).toContain('Rectangle 从 (0.61, 0.45) 来')
    expect(text).toContain('另有 1 处同类冲突')
    expect(text).not.toContain('第 9 个 self.play')
    expect(text).toContain('拆')
  })
})
