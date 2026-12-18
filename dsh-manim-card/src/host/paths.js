import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/**
 * 本插件在 `$DSH_HOME` 下的数据根（Pyodide 缓存与插件配置都住这里）。
 *
 * 单独一份、**不 import 核心包**：Host 半边的依赖自检要在 `manim-live/node` 加载失败时
 * 也能算出路径（复述一遍路径规则不如让唯一来源不带依赖）。
 */
export function resolveDataRoot(ctx) {
  const dshHomePath = ctx.get('dshHomePath')
  if (typeof dshHomePath === 'function') return dshHomePath('cache', 'manim-live')
  const configured = process.env.DSH_HOME?.trim()
  return join(configured ? resolve(configured) : join(homedir(), '.dsh'), 'cache', 'manim-live')
}

/** 按需包缓存目录（随包件之外、回源下载落地的位置）。 */
export function resolveCacheDir(ctx) {
  return join(resolveDataRoot(ctx), 'pyodide')
}

/** 插件全局配置（渲染引擎）。 */
export function resolveConfigPath(ctx) {
  return join(resolveDataRoot(ctx), 'config.json')
}

/** 卡片记录目录（最终回答里的围栏凭引用读回源码；重放历史会话也要靠它）。 */
export function resolveCardsDir(ctx) {
  return join(resolveDataRoot(ctx), 'cards')
}
