// 预检桥的「重叠交叉淡化」审计：同一拍里把旧图形 FadeOut、同时把新图形 FadeIn/Create 在
// 重叠位置上，过渡期间新旧两套半透明图形叠在一起——暂停 / 截图就是「残影」。
//
// 为什么包在插件这一层、不改 manim-live：与前两个审计同因——干跑桥由插件创建，包一层就能
// 拿到每次 create / method / play；核心包不必知道「界面连续性」。
//
// 判据只认几何上确定的形态（宁漏勿误）：
//   对象要有可估算的轴对齐包围盒——矩形 / 圆角矩形 / 方框（构造时给了 width/height），
//   或由这些矩形组成的 VGroup（arrange 之后 move_to 到某中心）。纯文字（Text / MathTex）
//   没有图形盒，不参与——同位置的标签换字（FadeOut 旧标签 + FadeIn 新标签）不算残影。
//   同一拍里至少一对「出」图形盒与「入」图形盒相交且交叠面积超过阈值才报。
//
// 位置只追踪 move_to / shift / set_x / set_y；用 next_to / align_to 等相对定位、或没给
// 尺寸的图形会被当作「几何未知」并跳过检查（技能要求绝对坐标 + 显式 width/height，覆盖足够
// 且不误报）。Transform / ReplacementTransform / animate.move_to / 两拍串行的淡出淡入都不拦。

const HANDLE_KEY = '__handle'

/** 坐标 / 尺寸判等容差。 */
const EPS = 1e-4
/** 交叠宽、高都超过这个量才算真的叠在一起（避免擦边误报）。 */
const OVERLAP_MIN = 0.01

const GROUP_KINDS = new Set(['VGroup', 'Group'])
const BOX_KINDS = new Set(['Rectangle', 'RoundedRectangle', 'Square'])
const GROUP_ANIM_KINDS = new Set(['AnimationGroup', 'LaggedStart', 'Succession'])

/** 会把目标放进画面的动画（Transform / ReplacementTransform 是连续变形，不算「新图形进场」）。 */
const ENTRANCE_KINDS = new Set([
  'Add',
  'Create',
  'DrawBorderThenFill',
  'FadeIn',
  'GrowArrow',
  'GrowFromCenter',
  'GrowFromEdge',
  'GrowFromPoint',
  'SpinInFromNothing',
  'SpiralIn',
])

/** 会把目标移出画面的动画。 */
const EXIT_KINDS = new Set([
  'FadeOut',
  'RemoveTextLetterByLetter',
  'ShrinkToCenter',
  'Uncreate',
  'UntypeWithCursor',
  'Unwrite',
])

const isNum = (value) => typeof value === 'number' && Number.isFinite(value)
const isVec = (value) => Array.isArray(value) && value.length >= 2 && isNum(value[0]) && isNum(value[1])

const fmtPoint = (p) => `(${p[0].toFixed(2)}, ${p[1].toFixed(2)})`
const fmtSize = (s) => `${s.w.toFixed(2)}×${s.h.toFixed(2)}`

/** 递归从桥参数里抠出 `{ __handle }` 标记（数组 / 嵌套对象都穿透）。 */
function collectHandles(value, out = []) {
  if (Array.isArray(value)) {
    for (const item of value) collectHandles(item, out)
    return out
  }
  if (value !== null && typeof value === 'object') {
    if (typeof value[HANDLE_KEY] === 'number') {
      out.push(value[HANDLE_KEY])
      return out
    }
    // 组动画的 targets 里是 `{ __animations: [...] }`，对象参数里也可能嵌数组
    for (const item of Object.values(value)) collectHandles(item, out)
  }
  return out
}

/** 按桥的 AnimationSpec 收集一拍的「进场 / 出场」物体句柄（组动画递归穿透）。 */
function collectMembership(spec, entrances, exits) {
  if (spec === null || typeof spec !== 'object') return
  const kind = spec.kind
  if (typeof kind !== 'string') return
  if (GROUP_ANIM_KINDS.has(kind)) {
    for (const target of spec.targets ?? []) {
      const nested = target !== null && typeof target === 'object' ? target.__animations : undefined
      if (Array.isArray(nested)) {
        for (const item of nested) collectMembership(item, entrances, exits)
      }
    }
    return
  }
  const bucket = ENTRANCE_KINDS.has(kind) ? entrances : EXIT_KINDS.has(kind) ? exits : null
  if (bucket === null) return
  for (const handle of collectHandles(spec.targets)) bucket.add(handle)
}

/** 两条轴对齐盒的交叠宽、高（不相交则为 0）。 */
function overlapOf(a, b) {
  const dx = Math.min(a.cx + a.w / 2, b.cx + b.w / 2) - Math.max(a.cx - a.w / 2, b.cx - b.w / 2)
  const dy = Math.min(a.cy + a.h / 2, b.cy + b.h / 2) - Math.max(a.cy - a.h / 2, b.cy - b.h / 2)
  return { w: Math.max(0, dx), h: Math.max(0, dy) }
}

/** 形状的展示名：报错文案里让模型一眼认出是哪类对象。 */
function kindLabel(kind) {
  if (kind === 'VGroup' || kind === 'Group') return '含矩形框的组'
  if (kind === 'RoundedRectangle') return '圆角矩形框'
  if (kind === 'Square') return '方框'
  return '矩形框'
}

/**
 * 包一层干跑桥：转发全部桥方法，同时累计每拍「出图形的盒」与「入图形的盒」在重叠位置
 * 交叉淡化的记录。返回 { bridge, overlaps }——overlaps 在 runPython 跑完后读。
 */
export function createGhostAuditBridge(inner) {
  const kinds = new Map()
  const boxSizes = new Map()
  const children = new Map()
  const arranged = new Map()
  const positions = new Map()
  const overlaps = []
  let playIndex = 0

  const rememberChildren = (handle, args) => {
    const handles = collectHandles(args)
    if (handles.length === 0) return
    const set = children.get(handle) ?? new Set()
    for (const child of handles) set.add(child)
    children.set(handle, set)
  }

  const boxSizeOf = (kind, kwargs) => {
    if (!BOX_KINDS.has(kind)) return null
    if (kind === 'Square') {
      const side = isNum(kwargs?.side_length) ? kwargs.side_length : isNum(kwargs?.width) ? kwargs.width : null
      if (side === null || side <= 0) return null
      return { w: side, h: isNum(kwargs?.height) ? kwargs.height : side }
    }
    const w = kwargs?.width
    const h = kwargs?.height
    if (!isNum(w) || !isNum(h) || w <= 0 || h <= 0) return null
    return { w, h }
  }

  /** 只算尺寸（中心不一定知道——组里的子物体可能在别处挪过）。 */
  const sizeOf = (handle, seen = new Set()) => {
    if (seen.has(handle)) return null
    seen.add(handle)
    const box = boxSizes.get(handle)
    if (box !== undefined) return box
    const kids = children.get(handle)
    if (kids === undefined || kids.size === 0) return null
    const sizes = []
    for (const kid of kids) {
      const s = sizeOf(kid, seen)
      if (s !== null) sizes.push(s)
    }
    if (sizes.length === 0) return null
    const layout = arranged.get(handle)
    const buff = layout?.buff ?? 0.25
    if (layout?.axis === 'x') {
      return {
        w: sizes.reduce((sum, s) => sum + s.w, 0) + buff * (sizes.length - 1),
        h: Math.max(...sizes.map((s) => s.h)),
      }
    }
    if (layout?.axis === 'y') {
      return {
        w: Math.max(...sizes.map((s) => s.w)),
        h: sizes.reduce((sum, s) => sum + s.h, 0) + buff * (sizes.length - 1),
      }
    }
    return { w: Math.max(...sizes.map((s) => s.w)), h: Math.max(...sizes.map((s) => s.h)) }
  }

  /** 估算一个句柄的轴对齐包围盒；拿不到确定几何就返回 null（跳过，不猜）。 */
  const bboxOf = (handle, seen = new Set()) => {
    if (seen.has(handle)) return null
    seen.add(handle)
    const pos = positions.get(handle)
    const size = sizeOf(handle)
    if (pos !== undefined && size !== null) {
      return { cx: pos[0], cy: pos[1], w: size.w, h: size.h, kind: kinds.get(handle) ?? 'Rectangle' }
    }
    const kids = children.get(handle)
    if (kids === undefined) return null
    let box = null
    for (const kid of kids) {
      const k = bboxOf(kid, seen)
      if (k === null) continue
      if (box === null) {
        box = { ...k }
      } else {
        const x1 = Math.min(box.cx - box.w / 2, k.cx - k.w / 2)
        const x2 = Math.max(box.cx + box.w / 2, k.cx + k.w / 2)
        const y1 = Math.min(box.cy - box.h / 2, k.cy - k.h / 2)
        const y2 = Math.max(box.cy + box.h / 2, k.cy + k.h / 2)
        box = { cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, w: x2 - x1, h: y2 - y1, kind: kinds.get(handle) ?? 'VGroup' }
      }
    }
    return box
  }

  const bridge = {
    create(kind, args, kwargs) {
      const handle = inner.create(kind, args, kwargs)
      if (typeof handle === 'number') {
        kinds.set(handle, kind)
        const size = boxSizeOf(kind, kwargs)
        if (size !== null) boxSizes.set(handle, size)
        if (GROUP_KINDS.has(kind)) rememberChildren(handle, args)
      }
      return handle
    },
    method(handle, name, args, kwargs) {
      if (name === 'move_to' && isVec(args?.[0])) {
        positions.set(handle, args[0])
      } else if (name === 'shift' && isVec(args?.[0])) {
        const p = positions.get(handle)
        if (p !== undefined) positions.set(handle, [p[0] + args[0][0], p[1] + args[0][1], p[2] + args[0][2]])
      } else if (name === 'set_x' && isNum(args?.[0])) {
        const p = positions.get(handle)
        if (p !== undefined) positions.set(handle, [args[0], p[1], p[2]])
      } else if (name === 'set_y' && isNum(args?.[0])) {
        const p = positions.get(handle)
        if (p !== undefined) positions.set(handle, [p[0], args[0], p[2]])
      } else if (name === 'arrange' && GROUP_KINDS.has(kinds.get(handle))) {
        const dir = isVec(args?.[0]) ? args[0] : isVec(kwargs?.direction) ? kwargs.direction : null
        const buff = isNum(kwargs?.buff) ? kwargs.buff : 0.25
        if (dir !== null && Math.abs(dir[0]) > 0) arranged.set(handle, { axis: 'x', buff })
        else if (dir !== null && Math.abs(dir[1]) > 0) arranged.set(handle, { axis: 'y', buff })
      } else if (name === 'add' && GROUP_KINDS.has(kinds.get(handle))) {
        rememberChildren(handle, args)
      }
      return inner.method(handle, name, args, kwargs)
    },
    getAttr(handle, name) {
      return inner.getAttr(handle, name)
    },
    add(handle, mobjects) {
      return inner.add(handle, mobjects)
    },
    async play(handle, animations, kwargs) {
      playIndex += 1
      const list = Array.isArray(animations) ? animations : []
      const runTime = typeof kwargs?.run_time === 'number' ? kwargs.run_time : null
      const entrances = new Set()
      const exits = new Set()
      for (const spec of list) collectMembership(spec, entrances, exits)
      const pairs = []
      for (const exitHandle of exits) {
        const exitBox = bboxOf(exitHandle)
        if (exitBox === null) continue
        for (const enterHandle of entrances) {
          if (enterHandle === exitHandle) continue
          const enterBox = bboxOf(enterHandle)
          if (enterBox === null) continue
          const overlap = overlapOf(exitBox, enterBox)
          if (overlap.w <= OVERLAP_MIN || overlap.h <= OVERLAP_MIN) continue
          // 同一对（可能从组里多个子图元各算一次）只记一条
          if (pairs.some((p) => p.exitHandle === exitHandle && p.enterHandle === enterHandle)) continue
          pairs.push({
            exitHandle,
            enterHandle,
            exit: { kind: exitBox.kind, cx: exitBox.cx, cy: exitBox.cy, w: exitBox.w, h: exitBox.h },
            enter: { kind: enterBox.kind, cx: enterBox.cx, cy: enterBox.cy, w: enterBox.w, h: enterBox.h },
            overlapW: overlap.w,
            overlapH: overlap.h,
          })
        }
      }
      if (pairs.length > 0) overlaps.push({ play: playIndex, runTime, pairs })
      return inner.play(handle, list, kwargs)
    },
    async wait(handle, duration) {
      return inner.wait(handle, duration)
    },
    async flush() {
      return inner.flush()
    },
  }
  return { bridge, overlaps }
}

/** 把重叠交叉淡化记录排成给模型看的 error 文案。 */
export function formatOverlaps(overlaps) {
  const lines = [
    '预检未通过：同一拍里在重叠位置交叉淡化（FadeOut 旧图形 + FadeIn/Create 新图形）——过渡期间新旧两套图形同时半透明叠在一起，暂停或截图就会看到「残影」。',
  ]
  let shown = 0
  for (const entry of overlaps) {
    if (shown >= 3) break
    const time = entry.runTime === null ? '未写 run_time' : `run_time=${entry.runTime}s`
    for (const pair of entry.pairs) {
      if (shown >= 3) break
      lines.push(
        `- 第 ${entry.play} 个 self.play（${time}）：淡出（FadeOut 等）的 ${kindLabel(pair.exit.kind)}`
        + `（中心 ${fmtPoint([pair.exit.cx, pair.exit.cy])}，尺寸 ${fmtSize(pair.exit)}）`
        + ` 与进场（FadeIn / Create 等）的 ${kindLabel(pair.enter.kind)}`
        + `（中心 ${fmtPoint([pair.enter.cx, pair.enter.cy])}，尺寸 ${fmtSize(pair.enter)}）位置重叠。`,
      )
      shown += 1
    }
  }
  const total = overlaps.reduce((sum, entry) => sum + entry.pairs.length, 0)
  if (total > shown) lines.push(`- 另有 ${total - shown} 对同类重叠。`)
  lines.push(
    '改法（重叠位置不要用 FadeOut 旧的 + FadeIn 新的）：',
    '- 合并 / 移动 / 变形：保留原对象，用 animate.move_to / Transform / ReplacementTransform 让它连续变成新位置或新形状'
    + '（例：合并结点时把父分界码的 Text 移到叶结点、兄弟结点的框 Transform 成更宽的合并框、父结点框 Transform 成单码框）；',
    '- 确实要换对象：先让旧的完全退场（单独一拍 FadeOut），下一拍再 FadeIn / Create 新对象，两套图形不要在同一时刻重叠；',
    '- 纯文字标签换字（Text / MathTex 之间、不含矩形等图形）不受此限；高亮框跟着目标走用 animate.move_to，不要新建一个再把旧框淡出；',
    '- 一个结点画成一个外框（多 key 用框内分隔线），不要每个 key 一个带描边的 Rectangle 拼在一起。',
    '详见技能 manim-card「连续性：禁止整屏重画」（含「重叠位置禁止交叉淡化」）。改好后重新调用。',
  )
  return lines.join('\n')
}
