// 插件详情页里的配置面：浏览器运行时 + 本机环境 + Python 库（第三方库按需缓存）。
//
// 座位是宿主的 `plugins.bundle.config`（keyed = 包名，只在 view === 'page' 渲染），
// 接线在 ./index.tsx；宿主把这一块包在它详情页自己的 section 里，位置在包名与描述之下、
// 它自己画的那份 rows 之上。不放设置面板：那里已经挤满了宿主自己的分区。
//
// 三块都在回答同一个问题——「要真的用起来，这台机器还缺什么」：「环境」组里上面一张卡是
// **渲染**的浏览器侧条件（运行时、公式样式、WebGL、WebAssembly），下面一张是**导出 mp4**
// 的本机侧条件（Python / Manim / FFmpeg / LaTeX——卡片上的导出按钮亮不亮就看它）；
// 「Python 库」组是渲染时要用到的第三方库。
//
// **页面只留数据与控件，解释一律收进 ⓘ**（悬浮/键盘聚焦才出现）：每行是「名字 + ⓘ + 状态点与取值」；
// 库清单每行是「状态点 + 名字 + 大小 + 一个文字键」（缓存 / 删除 / 内置）——图标要人猜，文字不用。
// 状态点在最前面，眼睛先看到「在不在」。
//
// 版式是「外面一个小分组标签 + 若干张自带头部的卡片」：标题、一行说明与动作键都在卡片头部里
// （照宿主「存储」「审计中心」页），间距由卡片内边距撑起来。要往清单里补别的库，走底下那张
// 「下载其他库」卡片——头部标题 + 一行短说明，输入框与按钮在卡片身体里。
//
// 取数一律**逐项来**（环境一项一个请求、下载一个库一个请求），所以界面是逐行亮起来的，
// 中途失败只影响那一行；同时只允许一个下载任务在跑（下载是重活，别叠着来）。
//
// 样式只用宿主 `--dsw-alias-*` token（明暗双主题自动成立），类名统一 `mr-` 前缀。
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
// ⓘ 图标取名 InfoIcon：本文件自己的 Info 组件（说明的收口）占了这个名字。
import { Info as InfoIcon, RefreshCw } from 'lucide-react'
import { Dot } from './components/dot'
import { Tip } from './components/tip'
import { loadEnvPlan, probeEnv, type EnvCheck, type EnvPlan, type EnvResult, type EnvStatus } from './environment'
// 状态点的语义、色调映射与取词表都在 ./runtime-status。
import { capabilityTone, KATEX_PHRASE, katexTone, missingLabels, RUNTIME_PHRASE, runtimeTone, useEnvironmentStatus, type StatusTone as Tone } from './runtime-status'
import { loadExportReadiness, type ExportReadiness } from './export'
import { loadHealth, loadRenderer, saveRenderer, subscribeRenderer, type PluginHealth, type Renderer } from './engine'
import {
  cachePackage, clearPackage, COMMON_PACKAGES, completionFor, findPackage, formatBytes, loadPackages, prefetchPlan,
  type PackageEntry, type PackageInventory, type PackageState,
} from './packages'
import type { Translate } from './i18n'

/** 库的三态：已缓存在本机=绿实心；随包自带=灰实心（在，但不归这里管）；还没缓存=空心环。 */
const pkgTone = (state: PackageState): Tone => (state === 'cached' ? 'ok' : state === 'bundled' ? 'idle' : 'empty')

/** 状态点的读屏名（点的颜色与虚实是给眼睛看的，读屏得有一句话；内置那个词与键上的一致）。 */
const pkgStateKey = (state: PackageState): string =>
  (state === 'cached' ? 'pkgStateCached' : state === 'bundled' ? 'pkgBundled' : 'pkgStateAbsent')

const envTone = (status: EnvStatus): Tone => (status === 'ok' ? 'ok' : status === 'missing' ? 'warn' : 'error')

/**
 * 浏览器运行时卡片：数据全在核心包的环境状态里（订阅 `onEnvironmentStatus`），不走 Host 路由——
 * 这些事发生在浏览器里，Host 问不到。与「本机环境」同属「环境」组：一个管渲染、一个管导出。
 */
function RuntimeCard({ t }: { t: Translate }) {
  const status = useEnvironmentStatus()
  const rows = [
    {
      id: 'runtime',
      tone: runtimeTone(status.runtime.phase),
      label: t('rtRuntime'),
      value: t(RUNTIME_PHRASE[status.runtime.phase]),
      info:
        status.runtime.error ??
        (status.runtime.indexURL === null ? t('rtNoLoader') : t('rtIndexWhy', { url: status.runtime.indexURL })),
    },
    {
      id: 'katex',
      tone: katexTone(status.katex.phase),
      label: t('rtKatex'),
      value: t(KATEX_PHRASE[status.katex.phase]),
      info: status.katex.error ?? (status.katex.baseURL === null ? t('rtKatexWhy') : t('rtKatexAt', { url: status.katex.baseURL })),
    },
    { id: 'webgl', tone: capabilityTone(status.capabilities.webgl), label: t('rtWebgl'), value: t(status.capabilities.webgl ? 'rtYes' : 'rtNo'), info: t('rtWebglWhy') },
    { id: 'wasm', tone: capabilityTone(status.capabilities.wasm), label: t('rtWasm'), value: t(status.capabilities.wasm ? 'rtYes' : 'rtNo'), info: t('rtWasmWhy') },
  ]
  const subline = status.hints.length > 0 ? t('rtHints', { count: status.hints.length }) : t('rtAllReady')
  return (
    <section className="mr-set-card">
      <header className="mr-set-cardhead">
        <div className="mr-set-cardheadtext">
          <h3 className="mr-set-cardtitle">{t('rtTitle')}</h3>
          <p className={status.hints.length > 0 ? 'mr-set-cardsub is-error' : 'mr-set-cardsub'} role="status">{subline}</p>
        </div>
      </header>
      <div className="mr-set-rows">
        {rows.map((row) => (
          <div key={row.id} className="mr-set-row">
            <span className="mr-set-cell is-check">
              <span className="mr-set-name">{row.label}</span>
              <Info name={row.label} text={row.info} />
            </span>
            <span className="mr-set-cell is-status">
              <Dot tone={row.tone} />
              <span>{row.value}</span>
            </span>
          </div>
        ))}
      </div>
      {/* hints 是核心包给的可执行句（缺能力 / 运行时或 KaTeX 加载失败 / 取包失败），原样摆出来 */}
      {status.hints.length > 0 && <p className="mr-set-cardfoot is-error" role="status">{status.hints.join('\n')}</p>}
    </section>
  )
}


/**
 * 探测项 id → 文案键。**写死这张表**是为了不去拼键名（拼出来的键查不到就成了空白文案）。
 * Host 加了新探测项而这张表还没跟上时，退化成直接显示 id —— 比空着强，也一眼看得出要补文案。
 */
const ENV_COPY: Record<string, { title: string; why: string }> = {
  python3: { title: 'envPython3', why: 'envPython3Why' },
  manim: { title: 'envManim', why: 'envManimWhy' },
  manimModule: { title: 'envManimModule', why: 'envManimModuleWhy' },
  ffmpeg: { title: 'envFfmpeg', why: 'envFfmpegWhy' },
  latex: { title: 'envLatex', why: 'envLatexWhy' },
  dvisvgm: { title: 'envDvisvgm', why: 'envDvisvgmWhy' },
}

const envTitleKey = (id: string): string => ENV_COPY[id]?.title ?? id
const envWhyKey = (id: string): string => ENV_COPY[id]?.why ?? id

/** 环境行的右侧数值：就绪给版本，没装/出错给状态词（版本行可能很长，界面上要留得住）。 */
function envValue(t: Translate, result: EnvResult): string {
  if (result.status === 'ok') return result.version
  return result.status === 'missing' ? t('envMissing') : t('envError')
}

// ---------------------------------------------------------------- 本机环境

/**
 * 本机环境卡片：逐项探测，逐行亮起来。
 *
 * 头部左侧报「几项就绪」（正在检测 / 拿不到计划时换成当时的状态），右上是「重新检测」。
 * 探测顺序就是 Host 给的顺序（python3 → manim → manim 包 → ffmpeg → latex → dvisvgm），
 * 一项失败标记那一行、继续下一项——一项超时不该让整块卡住。
 */
function EnvCard({ t }: { t: Translate }) {
  const [plan, setPlan] = useState<EnvPlan | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [results, setResults] = useState<Record<string, EnvResult>>({})
  const [running, setRunning] = useState(false)
  const alive = useRef(true)

  useEffect(() => () => { alive.current = false }, [])

  const run = useCallback(async (target: EnvPlan): Promise<void> => {
    setResults({})
    setRunning(true)
    for (const check of target.checks) {
      let result: EnvResult
      try {
        result = await probeEnv(check.id)
      } catch (error) {
        console.error(`[manim-card] 探测 ${check.id} 失败：`, error)
        result = { id: check.id, status: 'error', path: null, version: '', detail: error instanceof Error ? error.message : String(error) }
      }
      if (!alive.current) return
      setResults((previous) => ({ ...previous, [check.id]: result }))
    }
    if (alive.current) setRunning(false)
  }, [])

  const load = useCallback(async (): Promise<void> => {
    setFailure(null)
    setPlan(null)
    try {
      const next = await loadEnvPlan()
      if (!alive.current) return
      setPlan(next)
      void run(next)
    } catch (error) {
      console.error('[manim-card] 取环境探测计划失败：', error)
      if (alive.current) setFailure(error instanceof Error ? error.message : String(error))
    }
  }, [run])

  useEffect(() => { void load() }, [load])

  const ready = Object.values(results).filter((result) => result.status === 'ok').length
  const total = plan?.checks.length ?? 0
  // 头部那一行说明：常态报「几项就绪」，正在检测 / 拿不到计划时换成当时的状态——
  // 位置固定，所以卡片不会因为这句来去而忽高忽低。
  const subline = failure !== null
    ? t('envPlanFailed', { message: failure })
    : plan === null ? t('envProbing') : t('envReady', { ready, total })

  return (
    <section className="mr-set-card">
      <header className="mr-set-cardhead">
        <div className="mr-set-cardheadtext">
          <h3 className="mr-set-cardtitle">{t('envTitle')}</h3>
          <p className={failure !== null ? 'mr-set-cardsub is-error' : 'mr-set-cardsub'}
            title={failure !== null ? subline : undefined} role="status">
            {subline}
          </p>
        </div>
        <div className="mr-set-cardacts">
          <Tip label={t('envRerunHint')} align="end">
            <button type="button" className="mr-set-act" disabled={running} onClick={() => { void load() }}>
              <RefreshCw size={14} />
              {t('envRerun')}
            </button>
          </Tip>
        </div>
      </header>

      {plan !== null && (
        <div className="mr-set-rows">
          {plan.checks.map((check) => {
            const result = results[check.id]
            const tone: Tone = result === undefined ? 'busy' : envTone(result.status)
            return (
              <div key={check.id} className="mr-set-row">
                <span className="mr-set-cell is-check">
                  {/* 名字单独包一层：截断的 overflow 只加在它身上，
                      ⓘ 留在裁切框外——否则悬浮气泡会被一起剪掉 */}
                  <span className="mr-set-name">{t(envTitleKey(check.id))}</span>
                  <Info name={t(envTitleKey(check.id))} text={envInfo(t, check, result)} />
                </span>
                <span className="mr-set-cell is-status">
                  <Dot tone={tone} />
                  {result !== undefined && <span>{envValue(t, result)}</span>}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

/**
 * 环境项的 ⓘ：为什么看这项、找到了哪儿、实际跑的什么——页面上只留「名字 + 状态」，
 * 这些解释性内容全部收在这里，悬浮/键盘聚焦才出现。
 */
function envInfo(t: Translate, check: EnvCheck, result: EnvResult | undefined): string {
  const lines = [t(envWhyKey(check.id))]
  if (result === undefined) lines.push(t('envProbing'))
  else if (result.status === 'ok') lines.push(t('envFoundAt', { path: result.path ?? '' }))
  else lines.push(result.detail.length > 0 ? result.detail : t('envMissing'))
  lines.push(t('envRan', { command: check.command }))
  return lines.join('\n')
}

/** ⓘ 图标：说明的收口。可聚焦（聚焦即出说明），点了没有动作——它只是个「看解释」的入口。 */
function Info({ name, text }: { name: string; text: string }) {
  return (
    <Tip label={text} align="start" wide>
      <button type="button" className="mr-set-info" aria-label={`${name}：${text}`}>
        <InfoIcon size={13} />
      </button>
    </Tip>
  )
}

// ---------------------------------------------------------------- 包缓存

/**
 * Python 库：**两张卡片**——上面一张是「已缓存的库」清单（头部右上是刷新），
 * 下面一张是「缓存其他库」（头部标题 + 一行短说明，输入框与按钮在卡片身体里）。
 *
 * 清单为什么不是全表：lock 里有近三百条，绝大多数人一辈子用不到——把常用的摆出来，
 * 比让人在一个长列表里筛要快。**列表不是白名单**：清单里没有的包，直接写上名字就能取，
 * 走的是同一条预缓存通道（也照样连依赖一起取）。手输过的包会留在表里，
 * 于是「取回来了、想再清掉」这条路也在同一张表上闭环。
 *
 * 取/清都就地重问一次 Host（状态以后端为准），不本地猜。
 */
function PackagesCard({ t }: { t: Translate }) {
  const [inventory, setInventory] = useState<PackageInventory | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [manual, setManual] = useState('')
  const [composing, setComposing] = useState(false)
  const [extra, setExtra] = useState<string[]>([])
  const [busy, setBusy] = useState<{ name: string; done: number; total: number } | null>(null)
  // 两处动作各报各的：清单行上的动作报在清单卡片的脚注，补库卡片里的动作报在补库卡片的脚注——
  // 回执就出现在动手的地方，不用跑到别处找。
  const [note, setNote] = useState<string | null>(null)
  const [formNote, setFormNote] = useState<string | null>(null)
  const alive = useRef(true)
  const manualId = useId()

  useEffect(() => () => { alive.current = false }, [])

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const next = await loadPackages()
      if (!alive.current) return
      setInventory(next)
      setFailure(null)
    } catch (error) {
      console.error('[manim-card] 取包清单失败：', error)
      if (alive.current) setFailure(error instanceof Error ? error.message : String(error))
    }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  const entries = inventory?.entries ?? []

  /** 表上要画的：常用那几个（固定顺序）+ 用户手输过的（去重、且不在常用里的）。 */
  const shown = useMemo(() => {
    const common: PackageEntry[] = []
    const listed = new Set<string>()
    for (const name of COMMON_PACKAGES) {
      const entry = findPackage(entries, name)
      if (entry !== undefined) { common.push(entry); listed.add(entry.name) }
    }
    for (const name of extra) {
      const entry = findPackage(entries, name)
      if (entry !== undefined && !listed.has(entry.name)) { common.push(entry); listed.add(entry.name) }
    }
    return common
  }, [entries, extra])

  const counts = useMemo(() => {
    let bundled = 0
    let cached = 0
    let bytes = 0
    for (const entry of entries) {
      if (entry.state === 'bundled') bundled += 1
      else if (entry.state === 'cached') { cached += 1; bytes += entry.bytes ?? 0 }
    }
    return { bundled, cached, bytes }
  }, [entries])

  /**
   * 输入框的补全虚影（按名字前缀）。
   *
   * 两个「不显示」的判断：
   *  - 中文输入法组字期间不显示——组字中的字还没定型，虚影会跟着跳；
   *  - 「已输入 + 要补的」整段太长时不显示：虚影是按输入框里的字往后接的，
   *    一旦输入框内部滚动就对不上了。40 是照输入框实际宽度能稳稳放下的字数取的
   *    （当初在设置面板里量的：内容列 564px 减去按钮，13px 字号）；搬到插件详情页之后
   *    这一列更宽（`.mr-set` 上限 760px），40 只会更保守——宁可长名字不给虚影，
   *    也不能给一截错位的。
   */
  const ghost = useMemo(() => {
    if (composing || manual.length === 0) return null
    const completion = completionFor(entries, manual)
    if (completion === null || manual.length + completion.suffix.length > 40) return null
    return completion
  }, [composing, entries, manual])

  /** Tab / → 采纳虚影。只在真有虚影、且光标在末尾时接管，其余情况让默认行为照常走。 */
  const acceptGhost = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (ghost === null) return
    if (event.key !== 'Tab' && event.key !== 'ArrowRight') return
    // 光标在中间时 Tab 该去下一格、→ 该移光标，别在这儿把人截住
    if (event.currentTarget.selectionStart !== manual.length) return
    event.preventDefault()
    setManual(ghost.name)
  }

  /** 把它摆到表上（手输过的包留在表里，便于回头清理）。 */
  const surface = (name: string): void => {
    setExtra((previous) => (previous.includes(name) ? previous : [...previous, name]))
  }

  /**
   * 取一个包（连依赖）：先算闭包，再一个一个取，进度落在按钮上。
   * 名字不认识 / 已经在本机都当场说清楚，不去发无谓的请求。
   *
   * `fromForm` 只决定回执报在哪张卡片的脚注（补库卡片 vs 清单卡片），不改变取法。
   */
  const fetchPackages = async (name: string, fromForm = false): Promise<void> => {
    const say = fromForm ? setFormNote : setNote
    if (name.length === 0 || busy !== null) return
    say(null)
    if (findPackage(entries, name) === undefined) {
      say(t('pkgUnknown', { name }))
      return
    }
    surface(name)
    const plan = prefetchPlan(entries, name)
    if (plan.length === 0) {
      say(t('pkgNothingToFetch', { name }))
      return
    }
    setBusy({ name, done: 0, total: plan.length })
    for (const [index, target] of plan.entries()) {
      const outcome = await cachePackage(target)
      if (!alive.current) return
      if (!outcome.ok) {
        say(t('pkgFetchFailed', { name: target, error: outcome.error }))
        setBusy(null)
        void refresh()
        return
      }
      // 动作列只剩图标，进度就落到卡片脚注那行小字上（图标上只有悬浮提示）
      setBusy({ name, done: index + 1, total: plan.length })
      say(t('pkgFetchingNote', { name, done: index + 1, total: plan.length }))
    }
    setBusy(null)
    say(t('pkgFetched', { count: plan.length }))
    if (fromForm) setManual('')
    await refresh()
  }

  /** 清掉某个包的本机缓存：它下次被用到会重新取一次。 */
  const clearOne = async (name: string): Promise<void> => {
    if (busy !== null) return
    setNote(null)
    setBusy({ name, done: 0, total: 1 })
    try {
      await clearPackage(name)
      if (!alive.current) return
      setNote(t('pkgCleared', { name }))
    } catch (error) {
      console.error(`[manim-card] 清理 ${name} 失败：`, error)
      if (alive.current) setNote(t('pkgClearFailed', { name, error: error instanceof Error ? error.message : String(error) }))
    }
    if (!alive.current) return
    setBusy(null)
    await refresh()
  }

  return (
    <section className="mr-set-group" aria-label={t('pkgTitle')}>
      <h2 className="mr-set-groupname">{t('pkgTitle')}</h2>
      <div className="mr-set-stack">
        <section className="mr-set-card">
          {/* 头部只放标题（+ 计数）与刷新：存放路径不在页面上摆（它是实现细节，
              要知道在哪儿看 README 就够了），读取出错才在卡片脚注里说一句 */}
          <header className="mr-set-cardhead">
            <div className="mr-set-cardheadtext">
              <h3 className="mr-set-cardtitle">
                {t('pkgCardTitle')}
                {inventory !== null && (
                  <span className="mr-set-cardcount">
                    {t('pkgCountsShort', { cached: counts.cached, bytes: formatBytes(counts.bytes) })}
                  </span>
                )}
              </h3>
            </div>
            <div className="mr-set-cardacts">
              <Tip label={t('pkgRefreshHint')} align="end">
                <button type="button" className="mr-set-act" disabled={busy !== null} onClick={() => { void refresh() }}>
                  <RefreshCw size={14} />
                  {t('pkgRefresh')}
                </button>
              </Tip>
            </div>
          </header>

          {/* 库行 = 状态点 + 名字 + 大小 + 一个有话直说的文字键：没缓存的给「缓存」、
              已缓存的给「删除」、随包自带的「内置」（禁用键，形状与位置跟旁边那列齐） */}
          {inventory !== null && (
            <div className="mr-set-rows is-light">
              {shown.map((entry) => (
                <div key={entry.name} className="mr-set-row">
                  {/* 点在最前面报状态（绿=已缓存 / 灰=内置 / 空心=还没缓存），
                      名字单独一段好截断，后面才是那个键 */}
                  <span className="mr-set-cell is-name">
                    <Dot tone={pkgTone(entry.state)} label={t(pkgStateKey(entry.state))} />
                    <span className="mr-set-name">{entry.name}</span>
                  </span>
                  {/* 大小这一列：不在本机（还没缓存的）没得报——给个破折号。
                      不能显示 0 B，那看着像「占了 0 字节」 */}
                  <span className="mr-set-cell is-size">
                    {entry.bytes === null ? '—' : formatBytes(entry.bytes)}
                  </span>
                  <span className="mr-set-cell is-act">
                    {/* 自带的那几个：用同一个键、只置灰禁用——右列才跟「缓存 / 删除」对齐
                        （文字标签会各宽各的，整个右列就散了） */}
                    {entry.state === 'bundled' && (
                      <button type="button" className="mr-set-act is-sm" disabled>{t('pkgBundled')}</button>
                    )}
                    {entry.state === 'cached' && (
                      <Tip label={t('pkgClearHint')} align="end">
                        <button type="button" className="mr-set-act is-sm" disabled={busy !== null}
                          onClick={() => { void clearOne(entry.name) }}>
                          {t('pkgClear')}
                        </button>
                      </Tip>
                    )}
                    {entry.state === 'absent' && (
                      <Tip label={t('pkgCacheHint')} align="end">
                        <button type="button" className="mr-set-act is-sm" disabled={busy !== null}
                          onClick={() => { void fetchPackages(entry.name) }}>
                          {t('pkgCache')}
                        </button>
                      </Tip>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}

          {failure !== null && (
            <p className="mr-set-cardfoot is-error" role="status">{t('pkgFailed', { message: failure })}</p>
          )}
          {note !== null && <p className="mr-set-cardfoot" role="status">{note}</p>}
        </section>

        {/* 补库也是一张卡片：头部给标题与一行短说明，输入框与按钮进卡片身体 */}
        <section className="mr-set-card">
          <header className="mr-set-cardhead">
            <div className="mr-set-cardheadtext">
              <h3 className="mr-set-cardtitle">{t('pkgAddTitle')}</h3>
              <p className="mr-set-cardsub">{t('pkgAddHint')}</p>
            </div>
          </header>

          <form className="mr-set-addrow" onSubmit={(event) => { event.preventDefault(); void fetchPackages(manual.trim(), true) }}>
            {/* 补全虚影：镜像层在输入框底下，前半段不可见、后半段是淡字——
                看着就像光标后面接着一段灰字。键盘焦点与取值都在 input 上。 */}
            <span className="mr-set-field">
              {ghost !== null && (
                <span className="mr-set-mirror" aria-hidden="true">
                  <span className="mr-set-typed">{manual}</span>
                  <span className="mr-set-ghost">{ghost.suffix}</span>
                </span>
              )}
              <input id={manualId} className="mr-set-fieldinput" type="text" value={manual} spellCheck={false}
                placeholder={t('pkgManual')} aria-label={t('pkgManualLabel')}
                autoComplete="off" autoCapitalize="off" autoCorrect="off"
                onChange={(event) => setManual(event.target.value)}
                onCompositionStart={() => setComposing(true)}
                onCompositionEnd={() => setComposing(false)}
                onKeyDown={acceptGhost} />
            </span>
            <button type="submit" className="mr-btn primary tall" disabled={busy !== null || manual.trim().length === 0}>
              {t('pkgCache')}
            </button>
          </form>

          {formNote !== null && <p className="mr-set-cardfoot" role="status">{formNote}</p>}
        </section>
      </div>
    </section>
  )
}

/**
 * 渲染引擎：web（浏览器内即时）/ ce（本机 manim 渲 mp4）。
 *
 * 选择存在 Host（`GET/PUT /config`），因为 CE 模式要 Host 一起参与；读不到时按 web 降级。
 * CE 未就绪（缺 python3 / manim / ffmpeg…）时选项置灰，并把缺什么写在卡片里——
 * 不让用户选一个注定失败的引擎。
 */
function EngineCard({ t }: { t: Translate }) {
  const [renderer, setRenderer] = useState<Renderer | null>(null)
  const [readiness, setReadiness] = useState<ExportReadiness | null>(null)
  const [health, setHealth] = useState<PluginHealth | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    // 与聊天卡片订阅同一份全局状态：从哪里切都会同步过来。
    const unsubscribe = subscribeRenderer((value) => {
      if (alive) setRenderer(value)
    })
    void loadRenderer()
    loadHealth()
      .then((value) => {
        if (alive) setHealth(value)
      })
      .catch((reason) => {
        console.error('[manim-card] health check failed:', reason)
      })
    loadExportReadiness()
      .then((value) => {
        if (alive) setReadiness(value)
      })
      .catch((reason) => {
        console.error('[manim-card] export readiness failed:', reason)
        if (alive) setReadiness({ ready: false, missing: [] })
      })
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  const ceReady = readiness?.ready === true
  const healthBroken = health !== null && !health.ok

  const choose = (next: Renderer): void => {
    if (renderer === next || saving) return
    if (next === 'ce' && !ceReady) return
    setSaving(true)
    setError(null)
    saveRenderer(next)
      .catch((reason) => {
        console.error('[manim-card] saving renderer failed:', reason)
        setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => setSaving(false))
  }

  const options: Array<{ id: Renderer; title: string; why: string; disabled: boolean }> = [
    { id: 'web', title: t('engineWeb'), why: t('engineWebWhy'), disabled: saving || healthBroken },
    { id: 'ce', title: t('engineCe'), why: t('engineCeWhy'), disabled: saving || healthBroken || !ceReady },
  ]
  const subline = healthBroken
    ? t('engineHealthFailed', { error: health.core })
    : readiness === null
      ? t('engineCeChecking')
      : ceReady
        ? t(renderer === 'ce' ? 'engineCe' : 'engineWeb')
        : t('engineCeNotReady', { missing: missingLabels(readiness.missing, t) })

  return (
    <section className="mr-set-card">
      <header className="mr-set-cardhead">
        <div className="mr-set-cardheadtext">
          <h3 className="mr-set-cardtitle">{t('engineTitle')}</h3>
          <p className={healthBroken ? 'mr-set-cardsub is-error' : 'mr-set-cardsub'} role="status">{subline}</p>
        </div>
        {saving && <span className="mr-set-cardmeta">{t('engineSaving')}</span>}
      </header>
      <div className="mr-engine-options" role="radiogroup" aria-label={t('engineTitle')}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={renderer === option.id}
            className={`mr-engine-option${renderer === option.id ? ' is-on' : ''}`}
            disabled={option.disabled}
            onClick={() => choose(option.id)}
          >
            <span className="mr-engine-name">{option.title}</span>
            <span className="mr-engine-why">{option.why}</span>
          </button>
        ))}
      </div>
      {error !== null && <p className="mr-set-cardsub is-error" role="alert">{t('engineSaveFailed', { error })}</p>}
      {healthBroken && <p className="mr-set-cardsub is-error">{t('engineHealthHint')}</p>}
    </section>
  )
}

/** 配置面正文：环境组两张卡（浏览器运行时 + 本机环境），库组一张卡加一张补库卡。 */
export function ManimPluginConfig({ t }: { t: Translate }) {
  return (
    <section className="mr-set" aria-label={t('sectionTitle')}>
      <section className="mr-set-group" aria-label={t('engineGroup')}>
        <h2 className="mr-set-groupname">{t('engineGroup')}</h2>
        <div className="mr-set-stack">
          <EngineCard t={t} />
        </div>
      </section>
      <section className="mr-set-group" aria-label={t('envGroup')}>
        <h2 className="mr-set-groupname">{t('envGroup')}</h2>
        <div className="mr-set-stack">
          <RuntimeCard t={t} />
          <EnvCard t={t} />
        </div>
      </section>
      <PackagesCard t={t} />
    </section>
  )
}
