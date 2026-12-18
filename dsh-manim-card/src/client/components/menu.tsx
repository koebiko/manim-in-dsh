// 顶栏的小菜单：点一下展开，再点一下 / 点外面 / Escape 收起。
//
// 为什么自绘而不 import 宿主的 Menu：宿主 UI 包（ui-primitives）禁止 import（设计系统硬规则），
// 所以照它的配方抄一份——快照是 `ui-primitives/src/Menu.{tsx,module.css}` +
// `MenuSurface.module.css`（菜单面料 = `--dsw-menu-surface-fill` + `--dsw-menu-backdrop-filter`，
// 阴影 = `--dsw-elevation-prominent`，行 = 13px/20px、圆角 md、hover 用 interactive-bg-hover）。
// 行为也照抄：↑/↓ + Home/End 在可用行之间漫游、Escape 收起并把焦点还给锚点、禁用只降透明度。
//
// 为什么挂到 body（portal + fixed 定位）：卡片长在聊天流里，外层是滚动容器——就地 absolute
// 展开会被滚动容器裁掉，尤其是屏幕最下面那张卡。坐标从锚点的 rect 算，下方放不下就翻到上方。
//
// 二级菜单（2026-10-24 加）：导出有两个维度要选——走哪条路（本机 / Web）+ 出多清楚。
// 一行里塞不下「两条路 × 三四档画质」，所以路留在一级、画质放二级：一级那行带个 ›，
// 指针移上去就展开，键盘按 → 展开、← 或 Esc 退回一级。二级面板与一级面板一起挂，
// 键盘漫游（↑↓）走的是两块面板里的全部行——用户看到的是一个菜单，不是两个。
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

/** 菜单里的一行：标题 + 一行说明（说明既是「这行会做什么」，也是它灰着的原因）。 */
export interface MenuRow {
  id: string
  title: string
  detail?: string
  disabled?: boolean
  /** 叶子行：选中即执行。 */
  onSelect?: () => void
  /** 有子项 = 一级行，展开二级让用户挑；自己不带动作。 */
  children?: MenuRow[]
  /** 二级里当前生效的那一档（打勾）。一级行忽略它。 */
  checked?: boolean
}

/** 菜单面板与视口边缘之间留的余量（照宿主 portal 摆位的 8px）。 */
const MARGIN = 8
/** 面板与锚点之间的缝（宿主菜单 `top: calc(100% + 4px)`）。 */
const GAP = 4

/** 二级面板的位置：优先摆在一级面板左边（菜单贴屏幕右缘），左边放不下才翻到右边。 */
interface SubPlacement {
  id: string
  top: number
  left: number | null
  right: number | null
}

/** 一级面板在视口里的坐标：`right` 贴着锚点右缘。 */
interface PanelPlacement {
  top: number
  right: number
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max))

/**
 * 图标按钮 / 文字胶囊 + 下拉菜单（一级行可展开二级）。
 *
 * - `icon` / `text`：触发器里画什么。默认按图标按钮画（`mr-iconbtn`）；`triggerClassName`
 *   可换成文字胶囊（播放速度用 `.mr-speed-btn`，显示当前 `1×`）。
 * - `busy`：底下那件事正在进行——按钮换成转圈并禁用（这时菜单没必要开）。
 * - 行是否可点由调用方判，本组件只负责「灰着也能看见为什么」。
 */
export function MenuButton({ label, icon, text, busy = false, items, triggerClassName = 'mr-iconbtn' }: {
  label: string
  icon?: ReactNode
  /** 触发器里的文字内容（如速度胶囊的 `1×`）；给了就不画 icon。 */
  text?: ReactNode
  busy?: boolean
  items: MenuRow[]
  /** 触发器按钮的类名（默认是图标按钮）。 */
  triggerClassName?: string
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const subRef = useRef<HTMLDivElement>(null)
  /** 行 id → 那个按钮（二级要贴着它摆，键盘 ← 也要回到它）。 */
  const rowRefs = useRef(new Map<string, HTMLButtonElement>())
  const [open, setOpen] = useState(false)
  /** 一级面板坐标（fixed 定位：`top` 距视口上沿、`right` 距视口右沿）。null = 还没量。 */
  const [pos, setPos] = useState<PanelPlacement | null>(null)
  /** 展开着的是哪一行，以及它二级面板的坐标。null = 没有二级菜单。 */
  const [sub, setSub] = useState<SubPlacement | null>(null)

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false)
    setSub(null)
    if (returnFocus) triggerRef.current?.focus()
  }, [])

  /** 当前可点的行（键盘漫游只在它们之间走——禁用行跳过）。两块面板一起算，顺序按 DOM。 */
  const rows = (): HTMLButtonElement[] => {
    const found: HTMLButtonElement[] = []
    for (const root of [panelRef.current, subRef.current]) {
      if (root === null) continue
      found.push(...root.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)'))
    }
    return found
  }

  const rowById = (id: string): MenuRow | undefined => items.find((item) => item.id === id)

  /**
   * 展开某一行的二级菜单。**幂等**：已经展开的再叫一次不变。
   * 不写成开关：指针移上去就已经展开了，紧跟的那一下点击若再把它关掉，等于「鼠标一停就闪」。
   */
  const openSub = useCallback((row: MenuRow) => {
    if (row.children === undefined || row.disabled === true) return
    setSub((current) => (
      current?.id === row.id ? current : { id: row.id, top: 0, left: null, right: null }
    ))
  }, [])

  // 一级面板摆位：贴锚点下方、右缘对齐（按钮都在顶栏右侧）。下方放不下就翻到上方。
  // 聊天流会滚：跟着锚点重算，而不是收起菜单——滚一下不等于「不要这个菜单了」。
  useLayoutEffect(() => {
    if (!open) {
      setPos(null)
      return
    }
    const place = (): void => {
      const trigger = triggerRef.current
      const panel = panelRef.current
      if (trigger === null || panel === null) return
      const rect = trigger.getBoundingClientRect()
      const height = panel.offsetHeight
      const below = rect.bottom + GAP
      const top = below + height + MARGIN <= window.innerHeight
        ? below
        : Math.max(MARGIN, rect.top - GAP - height)
      setPos({ top, right: Math.max(MARGIN, window.innerWidth - rect.right) })
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open])

  // 二级面板摆位：贴着展开它的那一行（上沿对齐），优先在左侧；左侧放不下就翻到右侧。
  // 竖向夹回视口内，免得靠底部的菜单把二级面板挤出屏幕。
  useLayoutEffect(() => {
    if (!open || sub === null) return
    const place = (): void => {
      const row = rowRefs.current.get(sub.id)
      const panel = subRef.current
      if (row === undefined || panel === null) return
      const rect = row.getBoundingClientRect()
      const width = panel.offsetWidth
      const height = panel.offsetHeight
      const flipRight = rect.left - GAP - width < MARGIN
      const top = clamp(rect.top - 4, MARGIN, window.innerHeight - height - MARGIN)
      setSub((current) => (
        current === null || current.id !== sub.id
          ? current
          : {
              ...current,
              top,
              left: flipRight ? rect.right + GAP : null,
              right: flipRight ? null : window.innerWidth - rect.left + GAP,
            }
      ))
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open, sub?.id])

  // 点外面收起。capture 阶段收：卡片里别的控件也可能吃掉冒泡。
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null
      if (target === null) return
      if (triggerRef.current?.contains(target) === true) return
      if (panelRef.current?.contains(target) === true) return
      if (subRef.current?.contains(target) === true) return
      setOpen(false)
      setSub(null)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [open])

  // 开的时候把焦点放到第一行可用项：键盘用户展开之后直接能按 ↑↓。
  useEffect(() => {
    if (!open) return
    rows()[0]?.focus()
  }, [open])

  // 展开二级之后把焦点送进二级（键盘 → 的效果）。
  useEffect(() => {
    if (sub === null) return
    subRef.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')?.focus()
  }, [sub?.id])

  /** 键盘漫游：两块面板当成一个列表走。→ 展开、← 退回。 */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const focused = document.activeElement as HTMLElement | null
    const focusedId = focused?.dataset.menuRow

    if (event.key === 'Escape') {
      event.stopPropagation()
      if (sub !== null) {
        // 焦点此刻在二级里（那一行马上就卸载了），退回一级的**父行**，不要拿 focusedId——
        // 那是刚要消失的那一项，focus() 会落到 body 上，键盘用户就丢位置了。
        const parent = sub.id
        setSub(null)
        rowRefs.current.get(parent)?.focus()
        return
      }
      close(true)
      return
    }

    if (event.key === 'ArrowRight') {
      const row = focusedId === undefined ? undefined : rowById(focusedId)
      if (row?.children === undefined || row.disabled === true) return
      event.preventDefault()
      if (sub?.id !== row.id) openSub(row)
      return
    }

    if (event.key === 'ArrowLeft') {
      if (focusedId === undefined || subRef.current?.contains(focused) !== true) return
      event.preventDefault()
      const id = sub?.id
      setSub(null)
      if (id !== undefined) rowRefs.current.get(id)?.focus()
      return
    }

    const list = rows()
    if (list.length === 0) return
    const current = list.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      list[(current + 1) % list.length]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      list[(current - 1 + list.length) % list.length]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      list[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      list[list.length - 1]?.focus()
    }
  }

  const renderRow = (item: MenuRow): ReactNode => {
    const hasChildren = item.children !== undefined && item.children.length > 0
    const expanded = sub?.id === item.id
    return (
      <button
        key={item.id}
        ref={(node) => {
          if (node === null) rowRefs.current.delete(item.id)
          else rowRefs.current.set(item.id, node)
        }}
        type="button"
        role="menuitem"
        data-menu-row={item.id}
        className="mr-menu-row"
        disabled={item.disabled === true}
        aria-haspopup={hasChildren ? 'menu' : undefined}
        aria-expanded={hasChildren ? expanded : undefined}
        // 指针移上去就展开二级：菜单里换档不该要两下（点一下也能开/收）。
        onPointerEnter={() => {
          if (hasChildren) openSub(item)
        }}
        onClick={() => {
          if (hasChildren) {
            openSub(item)
            return
          }
          close(true)
          item.onSelect?.()
        }}
      >
        <span className="mr-menu-line">
          <span className="mr-menu-title">{item.title}</span>
          {hasChildren && <span className="mr-menu-mark" aria-hidden="true">›</span>}
          {item.checked === true && <span className="mr-menu-mark mr-menu-mark--on" aria-hidden="true">✓</span>}
        </span>
        {item.detail !== undefined && <span className="mr-menu-detail">{item.detail}</span>}
      </button>
    )
  }

  return (
    <>
      <button
        ref={triggerRef}
        className={triggerClassName}
        type="button"
        disabled={busy}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {busy ? <span className="mr-spinner" aria-hidden="true" /> : (text ?? icon)}
      </button>
      {open && createPortal(
        <div className="mr-menu-layer" onKeyDown={onKeyDown}>
          <div
            ref={panelRef}
            className="mr-menu"
            role="menu"
            aria-label={label}
            style={{
              top: pos?.top ?? 0,
              right: pos?.right ?? 0,
              // 先挂进 DOM 再量（量完那一趟在 layout effect 里同步重画，用户看不到中间态）。
              // 用 opacity 而不是 visibility：visibility:hidden 的元素拿不到焦点。
              opacity: pos === null ? 0 : 1,
              pointerEvents: pos === null ? 'none' : undefined,
            }}
          >
            {items.map((item) => renderRow(item))}
          </div>
          {sub !== null && createPortal(
            <div
              ref={subRef}
              className="mr-menu mr-menu--sub"
              role="menu"
              aria-label={rowById(sub.id)?.title ?? label}
              style={{
                top: sub.top,
                left: sub.left ?? undefined,
                right: sub.right ?? undefined,
                opacity: sub.left === null && sub.right === null ? 0 : 1,
                pointerEvents: sub.left === null && sub.right === null ? 'none' : undefined,
              }}
            >
              {(rowById(sub.id)?.children ?? []).map((child) => renderRow(child))}
            </div>,
            document.body,
          )}
        </div>,
        document.body,
      )}
    </>
  )
}
