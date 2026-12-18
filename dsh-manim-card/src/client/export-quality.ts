/**
 * 导出画质的档位表：**两条路各有各的档**，不共用同一个名字。
 *
 * 为什么不共用一个 `'low' | 'high'`：
 *  - 本机那条交给 manim 命令行，能给的档由它定（`-ql` 480p15 … `-qk` 2160p60）；
 *  - Web 那条是逐帧编码，能调的是「目标高度 + 帧率」两件事，而且 1080p60 一档就够慢的，
 *    再往上（1440p）只会让人等更久，所以最高就到 1080p60。
 * 硬把两者套进同一组标签，界面上就会出现「高清」在两条路里各指一件事的情况。
 *
 * 文案不在这里：`title` / `detail` 都从 `t()` 取，而 i18n 的回归网只认源码里**字面量**的
 * 取词。所以档位表只管数值，文案在 card.tsx 里按 id 显式列出（见 localQualityCopy / webQualityCopy）。
 */

/** Web 那条能给的档：目标高度 + 帧率。 */
export type WebQualityId = 'smooth' | 'standard' | 'high'

export interface WebQuality {
  id: WebQualityId
  /** 目标高度（像素）。宽度按画面比例算。 */
  height: number
  fps: number
}

/**
 * 三档，按「耗时」从短到长排。耗时基本正比于帧数 × 每帧像素：
 * 流畅 ≈ 高清的 2/9，标准 = 高清的 1/2。
 */
export const WEB_QUALITIES: readonly WebQuality[] = [
  { id: 'smooth', height: 720, fps: 30 },
  { id: 'standard', height: 1080, fps: 30 },
  { id: 'high', height: 1080, fps: 60 },
]

/**
 * 默认档：**流畅**（720p30）。
 *
 * Web 这条是逐帧编码，画质每提一档都要真金白银地等——高清档（1080p60）的耗时是流畅档的
 * 三到四倍（按「帧数 × 每帧像素」算是 4.5 倍，实测掺着固定开销，低一些），而模糊一点、
 * 帧少一点在看一段教学动画时几乎看不出来。所以默认给快的：
 * 想要更清楚的人自己往上挑一格，代价由他明确选择，而不是默认替他扛。
 */
export const DEFAULT_WEB_QUALITY: WebQualityId = 'smooth'

/** 本机那条能给的档：就是 manim 自己的 `-q` 字母。 */
export type LocalQualityId = 'l' | 'm' | 'h' | 'p'

export interface LocalQuality {
  id: LocalQualityId
  /** 传给 manim 的档位字母（`-q<letter>`）。 */
  letter: string
}

/** 四档，同样按耗时排；`k`（4K）太慢，不给。 */
export const LOCAL_QUALITIES: readonly LocalQuality[] = [
  { id: 'l', letter: 'l' },
  { id: 'm', letter: 'm' },
  { id: 'h', letter: 'h' },
  { id: 'p', letter: 'p' },
]

/**
 * 默认档：高清（1080p60），跟以前只有一条路时一样。
 *
 * 与 Web 那条默认「流畅」并不矛盾：本机是本机 manim 起进程渲，用户不用盯着这一页等，
 * 而且这条路的产物是要拿去发的东西——该给最好的。
 */
export const DEFAULT_LOCAL_QUALITY: LocalQualityId = 'h'

/** 从存档里读回来的值是不可信输入：认不得就回默认档，别把一个野字符串传进 manim。 */
export function webQualityOf(id: string | null | undefined): WebQuality {
  return WEB_QUALITIES.find((quality) => quality.id === id)
    ?? WEB_QUALITIES.find((quality) => quality.id === DEFAULT_WEB_QUALITY)!
}

export function localQualityOf(id: string | null | undefined): LocalQuality {
  return LOCAL_QUALITIES.find((quality) => quality.id === id)
    ?? LOCAL_QUALITIES.find((quality) => quality.id === DEFAULT_LOCAL_QUALITY)!
}
