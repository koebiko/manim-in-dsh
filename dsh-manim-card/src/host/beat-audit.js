// 预检桥的「并拍冲突」审计：把「指针/高亮就位」与「交换/移入」挤进同一个 self.play 的写法
// 在干跑阶段就拦下来（回 ok:false，模型同轮拆拍）。
//
// 为什么包在插件这一层、不改 manim-live：干跑桥是传进 core.runPython 的普通对象，本来就由
// 插件创建；包一层就能拿到每次 create / method / play，核心包不必知道「节拍」这件事。
//
// 判据只认几何上确定的形态（宁漏勿误）：
//   同一拍里，两簇「来源位置不同」的物体同时飞向同一落点 P，且 P 上原有的物体也在这一拍离开 P。
// 这正是「指针/高亮从上一格飞来」与「交换/移入的数据从另一格飞来」争同一个落点。
// 不误伤的形态：纯互换（A→B、B→A，两簇互为起终点）；同源同终点的随动（如 pivot 与它的环
// 一起走，视为同一簇）；单来源的平移 / 循环移位（每个落点只有一个来源）。
//
// 位置只追踪 move_to / shift / set_x / set_y；用 next_to / align_to 等相对定位的物体会被
// 标成「位置未知」并跳过检查（技能要求格子布局用 move_to 绝对坐标，覆盖足够且不误报）。

const HANDLE_KEY = '__handle'

/** 坐标判等容差：Python 浮点算出来的同一格坐标可能有 1e-15 级抖动，也可能来自 .1+.2 这类算式。 */
const EPS = 1e-4

/** 会让「已知绝对位置」失效的顶层方法（相对定位后不再猜位置，跳过而不是猜错）。 */
const POSITION_RESETS = new Set([
  'next_to',
  'align_to',
  'to_edge',
  'to_corner',
  'arrange',
  'arrange_in_grid',
  'center',
])

const isVec = (value) =>
  Array.isArray(value) && value.length >= 2
  && typeof value[0] === 'number' && typeof value[1] === 'number'

const samePoint = (a, b) => Math.abs(a[0] - b[0]) < EPS && Math.abs(a[1] - b[1]) < EPS

const fmtPoint = (p) => `(${p[0].toFixed(2)}, ${p[1].toFixed(2)})`

const fmtKinds = (kinds) => [...new Set(kinds.filter(Boolean))].join(' / ') || '对象'

/** 记录顶层方法调用带来的位置变化（只认能算出绝对位置的那几个）。 */
function trackMethod(positions, handle, name, args) {
  if (typeof handle !== 'number') return
  if (name === 'move_to' && isVec(args?.[0])) {
    positions.set(handle, args[0])
    return
  }
  if (name === 'shift' && isVec(args?.[0])) {
    const p = positions.get(handle)
    if (p !== undefined) positions.set(handle, [p[0] + args[0][0], p[1] + args[0][1], p[2] + args[0][2]])
    return
  }
  if (name === 'set_x' && typeof args?.[0] === 'number') {
    const p = positions.get(handle)
    if (p !== undefined) positions.set(handle, [args[0], p[1], p[2]])
    return
  }
  if (name === 'set_y' && typeof args?.[0] === 'number') {
    const p = positions.get(handle)
    if (p !== undefined) positions.set(handle, [p[0], args[0], p[2]])
    return
  }
  if (POSITION_RESETS.has(name)) positions.delete(handle)
}

/**
 * 从一组 AnimationSpec 里摊平出所有「带 moveTo 落点的 animate 移动」。
 * 嵌套组动画（AnimationGroup / LaggedStart / Succession）的 targets 里是 `{ __animations: [...] }`。
 * 返回 { handle, kind, src, dst }：src 取调用前的位置快照（同一拍里多个 moveTo 不会互相串位）。
 */
function collectMovers(animations, snapshot, kinds, out = []) {
  for (const animation of animations) {
    if (animation === null || typeof animation !== 'object') continue
    if (animation.kind === 'animate') {
      const target = Array.isArray(animation.targets) ? animation.targets[0] : undefined
      const handle = target !== null && typeof target === 'object' ? target[HANDLE_KEY] : undefined
      if (typeof handle !== 'number') continue
      const calls = Array.isArray(animation.calls) ? animation.calls : []
      // 一条 animate 链里可能链了多个方法（.move_to(...).rotate(...)），落点取最后一个 moveTo。
      const move = [...calls].reverse().find((call) => call?.name === 'moveTo' && isVec(call.args?.[0]))
      if (move === undefined) continue
      const src = snapshot.get(handle)
      if (src === undefined) continue
      out.push({ handle, kind: kinds.get(handle), src, dst: move.args[0] })
      continue
    }
    for (const target of animation.targets ?? []) {
      if (target !== null && typeof target === 'object' && Array.isArray(target.__animations)) {
        collectMovers(target.__animations, snapshot, kinds, out)
      }
    }
  }
  return out
}

/** 把一拍的移动列表切成冲突记录（同一落点只报一次）。 */
function findConflicts(playIndex, runTime, movers) {
  const conflicts = []
  const groups = []
  for (const mover of movers) {
    if (samePoint(mover.src, mover.dst)) continue // 原地不动（或落到原处）不参与
    let group = groups.find((g) => samePoint(g.dst, mover.dst))
    if (group === undefined) {
      group = { dst: mover.dst, movers: [] }
      groups.push(group)
    }
    group.movers.push(mover)
  }
  for (const group of groups) {
    // 按来源位置分簇：同一来源、同一落点的是「一起走的一簇」（如元素的矩形 + 文字）。
    const origins = []
    for (const mover of group.movers) {
      const origin = origins.find((o) => samePoint(o.src, mover.src))
      if (origin === undefined) origins.push({ src: mover.src, movers: [mover] })
      else origin.movers.push(mover)
    }
    if (origins.length < 2) continue // 只有一个来源簇：纯交换/平移/循环移位，不报
    const vacater = movers.find(
      (y) => samePoint(y.src, group.dst) && !group.movers.some((x) => x.handle === y.handle),
    )
    if (vacater === undefined) continue
    conflicts.push({
      play: playIndex,
      runTime,
      dst: group.dst,
      arrivals: origins.map((o) => ({ src: o.src, kinds: o.movers.map((m) => m.kind) })),
      vacatedBy: { kind: vacater.kind, dst: vacater.dst },
    })
  }
  return conflicts
}

/**
 * 包一层干跑桥：转发全部桥方法，同时累计每次 self.play 的并拍冲突。
 * 返回 { bridge, conflicts }——conflicts 在 runPython 跑完后读。
 */
export function createBeatAuditBridge(inner) {
  const kinds = new Map()
  const positions = new Map()
  const conflicts = []
  let playIndex = 0

  const bridge = {
    create(kind, args, kwargs) {
      const handle = inner.create(kind, args, kwargs)
      if (typeof handle === 'number') kinds.set(handle, kind)
      return handle
    },
    method(handle, name, args, kwargs) {
      trackMethod(positions, handle, name, args)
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
      const snapshot = new Map(positions)
      const movers = collectMovers(list, snapshot, kinds)
      for (const mover of movers) positions.set(mover.handle, mover.dst)
      const runTime = typeof kwargs?.run_time === 'number' ? kwargs.run_time : null
      conflicts.push(...findConflicts(playIndex, runTime, movers))
      return inner.play(handle, list, kwargs)
    },
    async wait(handle, duration) {
      return inner.wait(handle, duration)
    },
    async flush() {
      return inner.flush()
    },
  }
  return { bridge, conflicts }
}

/** 把冲突记录排成给模型看的 error 文案：指出第几个 self.play、哪两簇抢哪个落点、怎么改。 */
export function formatBeatConflicts(conflicts) {
  const lines = [
    '预检未通过：同一个 self.play 里把有先后因果的动作并成了一拍（并拍冲突）——self.play(...) 内的动画是同时发生、同时结束的。',
  ]
  for (const conflict of conflicts.slice(0, 3)) {
    const rt = conflict.runTime === null ? '未写 run_time' : `run_time=${conflict.runTime}s`
    const origins = conflict.arrivals
      .map((arrival) => `${fmtKinds(arrival.kinds)} 从 ${fmtPoint(arrival.src)} 来`)
      .join('、')
    lines.push(
      `- 第 ${conflict.play} 个 self.play（${rt}）：${origins}，同时飞向同一落点 ${fmtPoint(conflict.dst)}；`
      + `而该落点原有的 ${fmtKinds([conflict.vacatedBy.kind])} 也在这一拍离开（去往 ${fmtPoint(conflict.vacatedBy.dst)}）。`,
    )
  }
  if (conflicts.length > 3) lines.push(`- 另有 ${conflicts.length - 3} 处同类冲突。`)
  lines.push(
    '这通常是把两个有先后的动作写进了同一拍，例如算法/流程动画里「指针/高亮先移到位置 i」与「下一拍再交换/移入元素」。',
    '改法：把这两个动作拆成两次 self.play——先单独写指针/高亮的移动（可后接 self.wait(0.1~0.2) 留出“看”的节拍），再写交换/移动的那次 self.play；若确实是同时发生，请让随动的标注与被跟随物体同源同终点（当成一簇一起移动）。改好后重新调用。',
  )
  return lines.join('\n')
}
