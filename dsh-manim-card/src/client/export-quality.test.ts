/**
 * 档位表的回归网。它管的是「界面给用户选的东西，值到底对不对」：
 *
 * 1. 每个档位的 id 唯一、默认档真的存在（不然 `*QualityOf` 会静默掉到一个不存在的档）；
 * 2. 档位是**按耗时升序**排的，且账算得对（导出耗时基本正比于「帧数 × 每帧像素」）——
 *    三档之间要拉得开，挨太近菜单就成了摆设；改数值时顺手看一眼默认档还合不合适；
 * 3. 存档里读回来的野字符串一律回默认档（localStorage 是不可信输入，档位字母会直传 manim）。
 */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LOCAL_QUALITY,
  DEFAULT_WEB_QUALITY,
  LOCAL_QUALITIES,
  WEB_QUALITIES,
  localQualityOf,
  webQualityOf,
} from './export-quality'

/** 粗算一档的代价：帧数（时长 1s）× 每帧像素。像素按 16:9 由高度反推。 */
function cost(quality: { height: number; fps: number }): number {
  return quality.height * ((quality.height * 16) / 9) * quality.fps
}

describe('Web 档位', () => {
  it('id 唯一，默认档在表里', () => {
    const ids = WEB_QUALITIES.map((quality) => quality.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain(DEFAULT_WEB_QUALITY)
  })

  it('按耗时升序：流畅 < 标准 < 高清', () => {
    const [smooth, standard, high] = WEB_QUALITIES
    expect(cost(smooth!)).toBeLessThan(cost(standard!))
    expect(cost(standard!)).toBeLessThan(cost(high!))
  })

  it('档位要真的拉开：流畅不到高清的一半，标准正好一半', () => {
    const [smooth, standard, high] = WEB_QUALITIES
    // 像素是 4/9，帧率再减半 → 2/9 ≈ 0.22。文案不写这个比值（真机实测还掺着固定开销），
    // 但档位本身必须拉得开——三档挨得太近，菜单就成了摆设。
    expect(cost(smooth!) / cost(high!)).toBeLessThan(0.5)
    expect(cost(standard!) / cost(high!)).toBeCloseTo(0.5, 2)
  })

  it('默认档是流畅：这条每幅画都要现算现编，快的那档才配当默认', () => {
    // 反过来说：默认落在 1080p60 就是替所有用户先选了「等 4.5 倍时间」。
    expect(webQualityOf(null)).toMatchObject({ height: 720, fps: 30 })
  })

  it('野字符串回默认档（存档可能是旧版本写的）', () => {
    expect(webQualityOf('ultra').id).toBe(DEFAULT_WEB_QUALITY)
    expect(webQualityOf('smooth').id).toBe('smooth')
  })
})

describe('本机档位', () => {
  it('四个档位字母都在 manim 认识的集合里', () => {
    for (const quality of LOCAL_QUALITIES) expect(['l', 'm', 'h', 'p']).toContain(quality.letter)
    expect(LOCAL_QUALITIES.map((quality) => quality.id)).toContain(DEFAULT_LOCAL_QUALITY)
  })

  it('字母就是 id（-ql / -qm / -qh / -qp）', () => {
    for (const quality of LOCAL_QUALITIES) expect(quality.letter).toBe(quality.id)
  })

  it('默认档是高清（h）：本机渲不占着人等，产物又要拿去发，默认给最好的', () => {
    expect(localQualityOf(null).letter).toBe('h')
  })

  it('野字符串回默认档——绝不把认不得的字母传给 manim', () => {
    expect(localQualityOf('k').letter).toBe('h')
    expect(localQualityOf('m').letter).toBe('m')
  })
})
