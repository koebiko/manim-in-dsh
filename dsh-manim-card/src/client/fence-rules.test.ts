/**
 * 围栏卡片的两条纯规则：
 *  - 围栏正文怎么认出卡片引用（以及哪些内容只是普通代码块）；
 *  - 同一条围栏引用在聊天里重复挂载时，卡片身份怎么保持唯一且稳定。
 */
import { describe, expect, it } from 'vitest'
import { acquireFenceIdentity, parseFenceRef } from './fence-rules'

const ID = 'a'.repeat(32)

describe('parseFenceRef：围栏正文', () => {
  it('识别 ref:<32位十六进制>，容忍前后空白与换行', () => {
    expect(parseFenceRef(`ref:${ID}`)).toEqual({ kind: 'ref', id: ID })
    expect(parseFenceRef(`\n  ref:${ID}  \n`)).toEqual({ kind: 'ref', id: ID })
  })

  it('普通 Python 内容或空正文都当普通代码块（不抢用户自己的 manim 围栏）', () => {
    expect(parseFenceRef('from manim import *')).toEqual({ kind: 'plain' })
    expect(parseFenceRef('   \n ')).toEqual({ kind: 'plain' })
    expect(parseFenceRef('')).toEqual({ kind: 'plain' })
  })

  it('以 ref: 开头但引用不合法 → malformed', () => {
    for (const body of [
      'ref:',
      'ref:xyz',
      `ref:${ID}0`,
      `ref:${'g'.repeat(32)}`,
      'ref:zzz\nprint(1)',
      `REF:${ID.toUpperCase()}`,
    ]) {
      expect(parseFenceRef(body), body).toEqual({ kind: 'malformed' })
    }
  })
})

describe('acquireFenceIdentity：重复挂载的卡片身份', () => {
  it('同一个引用首次挂载用 fence:<id>，重复挂载依次编号', () => {
    const first = acquireFenceIdentity(ID)
    const second = acquireFenceIdentity(ID)
    expect(first.callId).toBe(`fence:${ID}`)
    expect(second.callId).toBe(`fence:${ID}:2`)
    first.release()
    second.release()
  })

  it('释放后槽位可复用；重复 release 不会误删别人的槽位', () => {
    const first = acquireFenceIdentity(ID)
    const second = acquireFenceIdentity(ID)
    first.release()
    first.release()
    const third = acquireFenceIdentity(ID)
    expect(third.callId).toBe(`fence:${ID}`)
    expect(second.callId).toBe(`fence:${ID}:2`)
    second.release()
    third.release()
  })

  it('不同引用互不干扰', () => {
    const other = 'b'.repeat(32)
    const first = acquireFenceIdentity(ID)
    const second = acquireFenceIdentity(other)
    expect(second.callId).toBe(`fence:${other}`)
    first.release()
    second.release()
  })
})
