/**
 * 实时播放的速度档位表。
 *
 * 档位是**卡片上的控件**（每张卡都能调），不是设置页里的全局项；选过的档位作为用户偏好
 * 记在 localStorage（见 storage.ts 的 loadPlaybackSpeed），下次打开别的卡 / 刷新页面沿用。
 *
 * 数值写成字符串 id 存盘：localStorage 是不可信输入，读回来的东西先过 PLAYBACK_SPEEDS 白名单，
 * 认不得就回 1×——绝不把一个野数字传给渲染器。
 */
export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const

export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number]

export const DEFAULT_PLAYBACK_SPEED: PlaybackSpeed = 1

/** 存档里读回来的值（字符串或 null）→ 合法档位；认不得回默认 1×。 */
export function playbackSpeedOf(id: string | null | undefined): PlaybackSpeed {
  if (id === null || id === undefined || id.length === 0) return DEFAULT_PLAYBACK_SPEED
  const parsed = Number(id)
  return (PLAYBACK_SPEEDS as readonly number[]).includes(parsed)
    ? (parsed as PlaybackSpeed)
    : DEFAULT_PLAYBACK_SPEED
}

/** 界面上的倍率文案：`1×` / `0.75×` / `1.5×`（数字原样，不带多余的零）。 */
export function speedLabel(rate: number): string {
  return `${rate}×`
}
