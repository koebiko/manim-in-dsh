/**
 * 卡片架：本会话所有卡片排成一列，同一 scene 只留最新版。
 *
 * 这条逻辑错了的症状是「旧版在架子上多占一页」或「最新版反而不在」——
 * 用户看到重复的动画页。纯逻辑，直接钉住。
 */
import { describe, expect, it, vi } from 'vitest'
import { registerShelfCard, shelfSnapshot, subscribeShelf, type ShelfCard } from './shelf'

function card(callId: string, seq: number, extra: Partial<ShelfCard> = {}): ShelfCard {
  return { callId, seq, stepKey: `step:${callId}`, python: 'print(1)', ...extra }
}

describe('卡片架', () => {
  it('按生成顺序（seq）排列', () => {
    const off2 = registerShelfCard(card('c2', 5))
    const off1 = registerShelfCard(card('c1', 2))
    const off3 = registerShelfCard(card('c3', 9))
    expect(shelfSnapshot().map((item) => item.callId)).toEqual(['c1', 'c2', 'c3'])
    off1()
    off2()
    off3()
  })

  it('同一 scene 只留最新一版（seq 更大的那版）', () => {
    const offOld = registerShelfCard(card('old', 1, { scene: 'unit-circle' }))
    const offNew = registerShelfCard(card('new', 4, { scene: 'unit-circle' }))
    expect(shelfSnapshot().map((item) => item.callId)).toEqual(['new'])
    // 最新版卸载后，旧版重新成为最新版（与聊天里的版本槽一致）
    offNew()
    expect(shelfSnapshot().map((item) => item.callId)).toEqual(['old'])
    offOld()
  })

  it('没有 scene 的卡各自独立，互不折叠', () => {
    const offA = registerShelfCard(card('a', 1))
    const offB = registerShelfCard(card('b', 2))
    expect(shelfSnapshot().map((item) => item.callId)).toEqual(['a', 'b'])
    offA()
    offB()
  })

  it('缺 callId 的卡不登记', () => {
    const off = registerShelfCard(card('', 1))
    expect(shelfSnapshot()).toEqual([])
    off()
  })

  it('注销会移除那页并通知订阅者', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeShelf(listener)
    const off = registerShelfCard(card('x', 1))
    expect(listener).toHaveBeenCalled()
    off()
    expect(shelfSnapshot()).toEqual([])
    unsubscribe()
  })

  it('内容没变时保留旧对象、不再通知（流式重放不刷整列）', () => {
    const off = registerShelfCard(card('same', 1))
    const before = shelfSnapshot()
    const listener = vi.fn()
    const unsubscribe = subscribeShelf(listener)
    const offAgain = registerShelfCard(card('same', 1))
    expect(listener).not.toHaveBeenCalled()
    expect(shelfSnapshot()).toBe(before)
    offAgain()
    off()
    unsubscribe()
  })

  it('内容变了（代码改了）就换对象并通知', () => {
    const off = registerShelfCard(card('edit', 1))
    const listener = vi.fn()
    const unsubscribe = subscribeShelf(listener)
    const offNext = registerShelfCard(card('edit', 1, { python: 'print(2)' }))
    expect(listener).toHaveBeenCalled()
    expect(shelfSnapshot()[0].python).toBe('print(2)')
    offNext()
    off()
    unsubscribe()
  })
})
