/**
 * 共享终帧：聊天卡拍下的画面要被右侧卡片架复用——这是「同一段动画不跑两遍」的关键。
 */
import { describe, expect, it } from 'vitest'
import { finalFrame, rememberFinalFrame } from './final-frames'

describe('共享终帧', () => {
  it('记下之后能读回来', () => {
    rememberFinalFrame('f-1', 'data:image/webp;base64,AAAA')
    expect(finalFrame('f-1')).toBe('data:image/webp;base64,AAAA')
  })

  it('空 callId / 空地址不登记', () => {
    rememberFinalFrame('', 'data:image/webp;base64,BBBB')
    rememberFinalFrame('f-2', '')
    expect(finalFrame('')).toBeUndefined()
    expect(finalFrame('f-2')).toBeUndefined()
  })

  it('超过上限淘汰最久没更新的那张', () => {
    for (let index = 0; index < 32; index++) rememberFinalFrame(`cap-${index}`, `data:x,${index}`)
    // 重新记一次 = 最近用到，排到队尾；于是 cap-1 成了最久没更新的那张
    rememberFinalFrame('cap-0', 'data:x,refreshed')
    rememberFinalFrame('cap-new', 'data:x,new')
    expect(finalFrame('cap-1')).toBeUndefined()
    expect(finalFrame('cap-0')).toBe('data:x,refreshed')
    expect(finalFrame('cap-new')).toBe('data:x,new')
  })
})
