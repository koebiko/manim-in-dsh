// 右侧标签体：本会话所有 Manim 卡片按生成顺序竖排成一列（像幻灯片一样往下翻）。
//
// 四条硬约束：
// 1) 右栏收起时宿主仍挂着标签体、只把宽度压到 0（见 dsh-blackboard 的 panel.tsx）——
//    在 0 尺寸容器里建画布会让 canvas 的尺寸落成 0，之后搬回来也是隐形的。
//    所以不可见时**整列都不挂**，回到前台再挂、再渲染。
// 2) 架子里的卡是「同一份数据、另一块画布」：它用自己的渲染队列，不能挤聊天流那一条
//    （那条按 callId 登记，同一张卡两处挂载会互相覆盖槽位）。
// 3) 只有靠近视口的那几页才挂完整卡片：一页卡带着导出、探针、观察者一堆副作用，
//    会话里几十张卡全挂上，架子一开就是几十套开销，而真正在看的只有一两页。
// 4) 聊天卡已经拍下终帧的页直接显示那张图（见 ./final-frames.ts），不再建画布——
//    同一段 Python 不该因为「在两个地方显示」就跑两遍。
import { memo, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowDown, Crosshair } from 'lucide-react'
import { ManimCard } from './components/card'
import { RenderQueue, renderQueue } from './render-queue'
import { useShelfCards, type ShelfCard } from './shelf'
import { useFinalFrame } from './final-frames'
import type { Translate } from './i18n'

/** 标签的展示态：槽位框架随 `useTabInfo` 发下来（只声明用到的两位）。 */
interface TabInfo {
  /** 右栏是否展开——收起时宿主把轨道宽度压到 0。 */
  sidebar: { expanded: boolean }
  /** 这张标签此刻是否在前台可见。 */
  tab: { visible: boolean }
}

/** 标签体的 props：取词由注册时的 `locale: NS` 注入，会话身份由槽位的 session 作用域提供。 */
export interface ShelfPanelProps {
  t: Translate
  useTabInfo: () => TabInfo
  sessionId?: string
}

/**
 * 架子自己的渲染队列：窗口小一点——右栏一次只看得见一两页，没必要在别处预热。
 *
 * `canRun` 是给聊天让路：页面级 Python 执行是串行的，架子先跑会把用户正盯着的聊天卡往后挤。
 * 聊天队列空闲（没有在跑的）之前，架子一张都不发许可。
 */
const shelfQueue = new RenderQueue({
  window: 2,
  cap: 3,
  canRun: () => renderQueue.active === null,
})

/** 每个会话上次滚到哪儿；`atBottom` 记住的是「停在最新」，新卡来了要能继续跟。 */
const scrollMemory = new Map<string, { top: number; atBottom: boolean }>()

function isAtBottom(list: HTMLElement): boolean {
  return list.scrollHeight - list.scrollTop - list.clientHeight < 32
}

/** 视口里第一页的页码（从 1 起）。列表是 position:relative，offsetTop 相对它。 */
function currentPage(list: HTMLElement): number {
  const slides = list.querySelectorAll<HTMLElement>('.mr-shelf-slide')
  if (slides.length === 0) return 1
  const top = list.scrollTop
  for (let index = 0; index < slides.length; index++) {
    if (slides[index].offsetTop + slides[index].offsetHeight > top + 8) return index + 1
  }
  return slides.length
}

/**
 * 回到聊天里对应的那张卡。
 *
 * 聊天记录是全量挂载的（见 components/card.tsx 顶部注），所以按 callId 一定找得到；
 * 架子里的卡片自己也带这个属性，用 `.mr-shelf` 祖先把它们排除掉。
 */
function locateInChat(callId: string): void {
  const nodes = document.querySelectorAll<HTMLElement>('.mr-chatcard[data-mr-call-id]')
  for (const node of nodes) {
    if (node.dataset.mrCallId !== callId || node.closest('.mr-shelf') !== null) continue
    node.scrollIntoView({ behavior: 'smooth', block: 'center' })
    node.classList.add('mr-located')
    window.setTimeout(() => node.classList.remove('mr-located'), 1200)
    return
  }
}

function LocateButton({ callId, t }: { callId: string; t: Translate }): ReactNode {
  return (
    <button
      className="mr-iconbtn"
      type="button"
      aria-label={t('shelfLocate')}
      title={t('shelfLocate')}
      onClick={() => locateInChat(callId)}
    >
      <Crosshair size={15} strokeWidth={1.6} />
    </button>
  )
}

/** 已有终帧的页：只显示那张图，不建画布、不跑解释器。 */
function ShelfFrame({ card, index, frame, t }: {
  card: ShelfCard
  index: number
  frame: string
  t: Translate
}): ReactNode {
  return (
    <div className="mr-chatcard">
      <div className="mr-chatcard-head">
        <span className="mr-chatcard-label">{card.scene ?? t('shelfSlide', { index: index + 1 })}</span>
        <span className="mr-chatcard-spacer" />
        <LocateButton callId={card.callId} t={t} />
      </div>
      <div className="mr-chatcard-body">
        <div className="mr-shelf-frame">
          <img src={frame} alt="" loading="lazy" decoding="async" />
        </div>
      </div>
    </div>
  )
}

/**
 * 一页：离视口还有一段距离就先摆占位盒，靠近了才处理内容。
 * 已有终帧的页直接显示图；没有才挂真正的卡片去渲染（渲完会把终帧共享出来，随后切回图）。
 *
 * `memo` 按 card 对象比较——登记处内容不变时保留旧对象，于是流式重放不会刷整列。
 */
const ShelfSlide = memo(function ShelfSlide({ card, index, t }: {
  card: ShelfCard
  index: number
  t: Translate
}) {
  const host = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const frame = useFinalFrame(card.callId)

  useEffect(() => {
    const node = host.current
    if (node === null) return
    const observer = new IntersectionObserver(
      (entries) => setNear(entries.some((entry) => entry.isIntersecting)),
      // 可见范围外再留大半屏：滚回去时不至于先看到占位盒。
      { rootMargin: '60% 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  return (
    <div className="mr-shelf-slide" ref={host}>
      {!near ? (
        // 占位盒按卡片的真实版式摆（内距 + 32px 头 + 16:9 画布），滚动高度不跳。
        <div className="mr-shelf-placeholder" aria-hidden="true">
          <span className="mr-shelf-placeholder-head" />
          <span className="mr-shelf-placeholder-stage" />
        </div>
      ) : frame !== undefined ? (
        <ShelfFrame card={card} index={index} frame={frame} t={t} />
      ) : (
        <ManimCard
          data={{
            python: card.python,
            callId: card.callId,
            stepKey: card.stepKey,
            seq: card.seq,
            ...(card.scene === undefined ? {} : { scene: card.scene }),
            ...(card.feedback === undefined ? {} : { feedback: card.feedback }),
            ...(card.interrupted === true ? { interrupted: true as const } : {}),
          }}
          t={t}
          label={card.scene ?? t('shelfSlide', { index: index + 1 })}
          queue={shelfQueue}
          shelf
          actions={<LocateButton callId={card.callId} t={t} />}
        />
      )}
    </div>
  )
})

export function ShelfPanel({ t, useTabInfo, sessionId }: ShelfPanelProps): ReactNode {
  const info = useTabInfo()
  const visible = info.sidebar.expanded && info.tab.visible
  const cards = useShelfCards()
  const sessionKey = sessionId ?? ''

  const listRef = useRef<HTMLDivElement | null>(null)
  /** 用户此刻是不是停在最新一页：是就跟随新卡，不是就只数着、等他点提示。 */
  const following = useRef(true)
  const previousCount = useRef(0)
  /** 这一轮可见是否已经恢复过位置（避免每次列表变化都把它拽回记忆点）。 */
  const restored = useRef(false)
  const sessionRef = useRef(sessionKey)
  const [pendingNew, setPendingNew] = useState(0)
  const [page, setPage] = useState(1)

  const scrollToBottom = (behavior: ScrollBehavior): void => {
    const list = listRef.current
    if (list === null) return
    list.scrollTo({ top: list.scrollHeight, behavior })
  }

  // 可见 / 会话 / 卡片数量变化时的滚动策略：
  // 第一次可见 → 恢复上次位置（从没看过就落到最新）；之后有新卡 → 在底部就跟随，不在底部就计数。
  useEffect(() => {
    if (sessionRef.current !== sessionKey) {
      sessionRef.current = sessionKey
      restored.current = false
    }
    if (!visible) {
      restored.current = false
      previousCount.current = 0
      return
    }
    const list = listRef.current
    if (list === null) return
    if (!restored.current) {
      restored.current = true
      const saved = scrollMemory.get(sessionKey)
      if (saved === undefined || saved.atBottom) list.scrollTop = list.scrollHeight
      else list.scrollTop = saved.top
      following.current = isAtBottom(list)
      previousCount.current = cards.length
      setPendingNew(0)
      setPage(currentPage(list))
      return
    }
    const previous = previousCount.current
    if (cards.length === previous) return
    previousCount.current = cards.length
    if (cards.length < previous) {
      setPage(currentPage(list))
      return
    }
    if (following.current) {
      list.scrollTop = list.scrollHeight
      setPage(cards.length)
    } else {
      setPendingNew((count) => count + (cards.length - previous))
    }
  }, [visible, sessionKey, cards.length])

  const onScroll = (): void => {
    const list = listRef.current
    if (list === null) return
    const bottom = isAtBottom(list)
    scrollMemory.set(sessionKey, { top: list.scrollTop, atBottom: bottom })
    following.current = bottom
    if (bottom) setPendingNew(0)
    setPage(currentPage(list))
  }

  /** 右栏内的 ↑/↓（以及 PageUp/PageDown）：一页一页翻，而不是像素级滚动。 */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'PageDown' && event.key !== 'PageUp') return
    const list = listRef.current
    if (list === null) return
    const slides = list.querySelectorAll<HTMLElement>('.mr-shelf-slide')
    if (slides.length === 0) return
    event.preventDefault()
    const step = event.key === 'ArrowDown' || event.key === 'PageDown' ? 1 : -1
    const next = Math.min(Math.max(currentPage(list) - 1 + step, 0), slides.length - 1)
    list.scrollTo({ top: slides[next].offsetTop, behavior: 'smooth' })
  }

  // 不可见时不挂内容：0 尺寸里建的画布活不过来，收起再展开要能重新建。
  if (!visible) return <div className="mr-shelf" />

  const shownPage = Math.min(Math.max(page, 1), Math.max(cards.length, 1))

  return (
    <div className="mr-shelf">
      <div className="mr-shelf-head">
        <span className="mr-shelf-title">{t('shelfTitle')}</span>
        {cards.length === 0 ? (
          <span className="mr-shelf-pagecount">{t('shelfCount', { count: 0 })}</span>
        ) : (
          <button
            className="mr-shelf-page"
            type="button"
            title={t('shelfLocate')}
            onClick={() => {
              const card = cards[shownPage - 1]
              if (card !== undefined) locateInChat(card.callId)
            }}
          >
            {t('shelfPage', { current: shownPage, total: cards.length })}
          </button>
        )}
      </div>
      {pendingNew > 0 && (
        <button
          className="mr-btn outline mr-shelf-new"
          type="button"
          onClick={() => {
            scrollToBottom('smooth')
            setPendingNew(0)
          }}
        >
          <ArrowDown size={14} strokeWidth={1.8} aria-hidden="true" />
          {t('shelfNewCards', { count: pendingNew })}
        </button>
      )}
      {cards.length === 0 ? (
        <div className="mr-shelf-empty">
          <p className="mr-shelf-empty-line">{t('shelfEmpty')}</p>
          <p className="mr-shelf-empty-line">{t('shelfEmptyHint')}</p>
        </div>
      ) : (
        <div
          className="mr-shelf-list"
          ref={listRef}
          onScroll={onScroll}
          onKeyDown={onKeyDown}
          tabIndex={0}
        >
          {cards.map((card, index) => (
            <ShelfSlide key={card.callId} card={card} index={index} t={t} />
          ))}
        </div>
      )}
    </div>
  )
}
