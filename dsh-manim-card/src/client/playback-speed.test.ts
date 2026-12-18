/**
 * 播放速度档位表回归：白名单必须兜住存档里的野值，默认档必须在表里。
 */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PLAYBACK_SPEED,
  PLAYBACK_SPEEDS,
  playbackSpeedOf,
  speedLabel,
} from './playback-speed'

describe('播放速度档位', () => {
  it('档位里有 1×，且默认档就是 1×', () => {
    expect(PLAYBACK_SPEEDS).toContain(DEFAULT_PLAYBACK_SPEED)
    expect(DEFAULT_PLAYBACK_SPEED).toBe(1)
  })

  it('档位升序、无重复', () => {
    const sorted = [...PLAYBACK_SPEEDS].sort((left, right) => left - right)
    expect([...PLAYBACK_SPEEDS]).toEqual(sorted)
    expect(new Set(PLAYBACK_SPEEDS).size).toBe(PLAYBACK_SPEEDS.length)
  })

  it('合法档位读回来是数值，野值 / 空值回 1×', () => {
    expect(playbackSpeedOf('0.5')).toBe(0.5)
    expect(playbackSpeedOf('2')).toBe(2)
    expect(playbackSpeedOf('3')).toBe(1)
    expect(playbackSpeedOf('fast')).toBe(1)
    expect(playbackSpeedOf('')).toBe(1)
    expect(playbackSpeedOf(null)).toBe(1)
    expect(playbackSpeedOf(undefined)).toBe(1)
  })

  it('文案去掉多余的零（1× / 0.75× / 1.5×）', () => {
    expect(speedLabel(1)).toBe('1×')
    expect(speedLabel(0.75)).toBe('0.75×')
    expect(speedLabel(1.5)).toBe('1.5×')
    expect(speedLabel(2)).toBe('2×')
  })
})
