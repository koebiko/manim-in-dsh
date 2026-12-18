// Client 入口：默认导出插件对象（产物包装由构建预设的 banner/footer 完成）。
import React, { type ReactNode } from 'react'
import { ManimPluginConfig } from './plugin-config'
import { ShelfPanel, type ShelfPanelProps } from './shelf-panel'
import { ManimCard } from './components/card'
import { ManimFence, type ManimFenceProps } from './fence'
import { definition, type ManimCardData } from './definition'
import { disposeManimRenderer, manimRenderer } from './renderer'
import { DICT, NS, type Translate } from './i18n'
import './styles.css'

/** 配置面座位的 key = 包名（宿主按包名认领这一节），必须与 package.json 的 name 一致。 */
const BUNDLE_ID = 'dsh-manim-card'
/** 右栏标签类型名（宿主标签系统里的 kind，也是引导页入口点开后要开的东西）。 */
const PANEL_KIND = 'manim-cards'

interface HostContext {
  effect(fn: () => (() => void) | void, label?: string): void
  locale: { register(ns: string, dict: unknown): void; bind(ns: string): (key: string) => string }
  uiConversation: { events: { register(definition: unknown): () => void } }
  sidebarRightTabs: {
    /** 注册一类标签的静态面：kind、标签名、引导页入口。 */
    register(definition: Record<string, unknown>): () => void
  }
  slots: {
    inject(name: string, register: () => void): void
    register(options: Record<string, unknown>, component: unknown): void
  }
}

/** 槽位渲染崩溃时原地显示 + 打 Console，禁止静默消失。 */
class SlotErrorBoundary extends React.Component {
  declare props: { children?: ReactNode }
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error('[manim-card] slot render crashed:', error)
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div style={{ color: 'var(--dsw-alias-label-secondary)', fontSize: 13, padding: '8px 16px' }}>
          {`渲染出错：${this.state.error.message}`}
        </div>
      )
    }
    return this.props.children
  }
}

/** 标签条上的 chip：规范要求用插件自己的英文短名（cordis 入口短名），不自起中文名。 */
function ShelfTabTitle({ t: translate }: { t: Translate }): ReactNode {
  return <>{translate('tabTitle')}</>
}

export default {
  inject: ['slots', 'locale', 'uiConversation', 'sidebarRightTabs'],
  apply(ctx: HostContext) {
    ctx.effect(() => ctx.locale.register(NS, DICT), 'manim-card: dictionaries')
    const t = ctx.locale.bind(NS)

    // 本插件**不对外提供 Cordis 服务**（2026-10-16 定）：没有下游依赖它；谁要用 Manim 能力，
    // 直接依赖核心包 `manim-live`（npm）——共享的是那个包，不是插件。
    //
    // 这一句把渲染器建起来（核心包 `manim-live` 的工厂）：**KaTeX 样式与 Pyodide 取数根**
    // 都由它按配置一并登记（见 ./renderer.ts）——配置面的运行时读数就来自这份登记，
    // 所以插件一加载就建，不必等第一张卡。卸载时连渲染器一起释放：它持有 WASM / WebGL
    // 与注入的样式，漏一次就是一次内存泄漏。
    ctx.effect(() => {
      manimRenderer()
      return () => disposeManimRenderer()
    }, 'manim-card: renderer lifecycle')

    // 配置面：宿主「插件」页里本包详情页的那一节（浏览器运行时 + 包缓存）。这是**真功能**
    // （用户要用的），照常注册槽位、常显。不放设置面板——那里已经挤满了宿主自己的分区，
    // 一个插件的配置该在它自己的详情页里。
    //
    // key 只能是**包名**（BUNDLE_ID），不是本插件的 cordis 短名 `manim-card`：详情页按包名
    // 认领这一节，并从注册进来的 key 收集「哪些包自带配置」，对不上就整节不渲染。
    // 宿主只以 view === 'page' 要正文，外面那层 section 由详情页自己画。
    //
    // 落座点**只在这一行**，面板本体（./plugin-config.tsx）只收一个取词函数——不接 close、
    // 不假设容器宽高、不读宿主页面的 store，所以「这块面板摆在哪」是这里一行的事。
    // 不套 ctx.effect：slots.inject 自己就在调用方 fiber 上装 effect 并返回幂等 disposer。
    ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register(
      { name: 'plugins.bundle.config', key: BUNDLE_ID, locale: NS },
      (props: { view: 'summary' | 'page' }) =>
        props.view === 'page'
          ? <SlotErrorBoundary><ManimPluginConfig t={t} /></SlotErrorBoundary>
          : null,
    ))

    // 围栏卡片：最终回答里的 ```manim 围栏（正文 ref:<id>）渲染成 ManimCard。
    // 宿主 ui-chat 的公开槽位，按围栏语言派发（entryKey = lang），不需要改宿主前端。
    ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register(
      { name: 'conversation.chat.markdown.fence', key: 'manim', id: 'dsh-manim-card/fence' },
      (props: Omit<ManimFenceProps, 't'>) => <SlotErrorBoundary><ManimFence {...props} t={t} /></SlotErrorBoundary>,
    ))

    // 旧版工作过程卡片：manim_card 的 tool/call 折叠成一张卡（定义见 ./definition.ts）。
    // 新版 tool/result 带 mode:'fence'，定义把节点保持 hidden，卡片只由上面的围栏路径渲染。
    // 定义的 kind 与槽位的 key 必须一致——那是渲染器认领节点的键。
    // register 返回幂等 disposer，按注册即 effect 的约定交 ctx.effect 托管。
    ctx.effect(() => ctx.uiConversation.events.register(definition), 'manim-card: conversation definition')
    ctx.slots.inject('conversation.chat.node', () => ctx.slots.register(
      { name: 'conversation.chat.node', key: 'manim-card', locale: NS },
      (props: { node: { data: ManimCardData } }) =>
        <SlotErrorBoundary><ManimCard data={props.node.data} t={t} /></SlotErrorBoundary>,
    ))

    // 右侧卡片架：本会话所有 Manim 卡片竖排成一列（像幻灯片一样往下翻）。
    // 先注册标签类型（kind + 标签名 + 引导页入口），再挂标签体与标题两个槽位。
    // 不写 multiple：一类一个标签，重复开是聚焦已有那个。
    ctx.effect(() => ctx.sidebarRightTabs.register({
      id: BUNDLE_ID,
      kind: PANEL_KIND,
      priority: 'extension',
      title: () => t('tabTitle'),
      guide: [{ id: 'shelf', order: 80, title: () => t('guideOpen'), description: () => t('guideHint') }],
    }), 'manim-card: sidebar tab type')

    ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
      { name: 'sidebar.right.pane.tab', key: BUNDLE_ID, locale: NS },
      (props: ShelfPanelProps) => <SlotErrorBoundary><ShelfPanel {...props} /></SlotErrorBoundary>,
    ))

    ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register(
      { name: 'sidebar.right.pane.tab.title', key: BUNDLE_ID, locale: NS },
      ShelfTabTitle,
    ))
  },
}