// 预检桥的「整屏重画」审计：把「每步重建整套对象，再 FadeOut 旧的 + FadeIn 新的」
// 这种 PPT 翻页式写法在干跑阶段就拦下来（回 ok:false，模型同轮改成对象持久化 + 局部动画）。
//
// 为什么包在插件这一层、不改 manim-live：与并拍审计（beat-audit.js）同因——干跑桥由插件
// 创建，包一层就能拿到每次 create / method / add / play；核心包不必知道「动画连续性」。
//
// 判据（宁漏勿误，只看图元规模这个结构事实，不猜语义）：
//   图元数（mass）：叶子物体记 1；VGroup / Group 记所有后代叶子之和（构造参数与 .add() 都记）。
//   只拦「整屏」：被淡出、被新增的图元数都 ≥ MIN_MASS（3），且淡出的图元占当前画面
//   图元数一半以上（WIPE_RATIO）——单个公式 / 短标签的接力换字（1 个图元）不拦。
//   两种形态都算整屏重画：
//     1) 同一拍交叉淡入淡出：FadeOut 旧主体 + FadeIn 一批不在画面上的新物体；
//     2) 清场后重建：clear / remove / 淡出把画面主体清掉后，后续一拍（或 add）又把
//        规模相当的新内容放回画面——拆成两拍也还是换页。
//
// 干跑桥是假对象，拿不到真实包围盒；图元数是「画面占比」的代理，能确定的只有
// 「整块旧内容消失、整块新内容出现」这个结构事实。

const HANDLE_KEY = '__handle'

/** 低于这个图元数只算局部元素（公式 / 标签）的接力换字，不算「整屏」。 */
const MIN_MASS = 3
/** 淡出图元占当前画面图元数达到这个比例才算清掉主体。 */
const WIPE_RATIO = 0.5
/** 清场后重建：新内容图元数至少要有被清掉图元数的这个比例，才算「画面又回来了」。 */
const REBUILD_RATIO = 0.5

/** 会把目标放进画面的动画（Transform / ReplacementTransform / FadeTransform 是连续变形，不算）。 */
const ENTRANCE_KINDS = new Set([
  'Add',
  'AddTextLetterByLetter',
  'AddTextWordByWord',
  'Create',
  'DrawBorderThenFill',
  'FadeIn',
  'GrowArrow',
  'GrowFromCenter',
  'GrowFromEdge',
  'GrowFromPoint',
  'ShowIncreasingSubsets',
  'ShowSubmobjectsOneByOne',
  'SpinInFromNothing',
  'SpiralIn',
  'TypeWithCursor',
  'Write',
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

/** 把若干动画按顺序拼成一拍的组动画。 */
const GROUP_KINDS = new Set(['AnimationGroup', 'LaggedStart', 'Succession'])

/** 子物体按「组」记的类：它们的图元数是所有后代之和。 */
const GROUP_OBJECT_KINDS = new Set(['VGroup', 'Group'])

/** 从桥的参数里抠出所有 `{ __handle: n }` 标记（递归穿透数组）。 */
function collectHandles(value, out = []) {
  if (Array.isArray(value)) {
    for (const item of value) collectHandles(item, out)
    return out
  }
  if (value !== null && typeof value === 'object' && typeof value[HANDLE_KEY] === 'number') {
    out.push(value[HANDLE_KEY])
  }
  return out
}

/**
 * 把一条 AnimationSpec 摊进「进场 / 出场」两个集合。
 * 组动画（AnimationGroup / LaggedStart / Succession）递归进去；LaggedStartMap 看第一参的动画类名。
 */
function collectMembership(spec, entrances, exits) {
  if (spec === null || typeof spec !== 'object') return
  const kind = spec.kind
  if (typeof kind !== 'string') return
  if (GROUP_KINDS.has(kind)) {
    for (const target of spec.targets ?? []) {
      const nested = target !== null && typeof target === 'object' ? target.__animations : undefined
      if (Array.isArray(nested)) {
        for (const item of nested) collectMembership(item, entrances, exits)
      }
    }
    return
  }
  if (kind === 'LaggedStartMap') {
    const animClass = spec.targets?.[0]?.__animClass
    if (typeof animClass !== 'string') return
    const bucket = ENTRANCE_KINDS.has(animClass)
      ? entrances
      : EXIT_KINDS.has(animClass)
        ? exits
        : null
    if (bucket === null) return
    for (const handle of collectHandles(spec.targets?.[1])) bucket.add(handle)
    return
  }
  const bucket = ENTRANCE_KINDS.has(kind)
    ? entrances
    : EXIT_KINDS.has(kind)
      ? exits
      : null
  if (bucket === null) return
  for (const handle of collectHandles(spec.targets)) bucket.add(handle)
}

const fmtRunTime = (runTime) => (runTime === null ? '未写 run_time' : `run_time=${runTime}s`)
const fmtWipe = (redraw) => {
  if (redraw.wipeHow === 'play') return `第 ${redraw.wipePlay} 个 self.play`
  if (redraw.wipeHow === 'clear') return 'self.clear()'
  return 'self.remove(...)'
}

/**
 * 包一层干跑桥：转发全部桥方法，同时累计每次 self.play / add / clear / remove 的「整屏重画」。
 * 返回 { bridge, redraws }——redraws 在 runPython 跑完后读。
 */
export function createRedrawAuditBridge(inner) {
  const kinds = new Map()
  const children = new Map()
  const inScene = new Set()
  const redraws = []
  let playIndex = 0
  let sceneHandle = null
  /** 已经清掉画面主体、还没被新内容填回来的那次清场。 */
  let pendingWipe = null

  const mass = (handle, seen = new Set()) => {
    if (seen.has(handle)) return 0
    seen.add(handle)
    const kids = children.get(handle)
    if (kids === undefined || kids.size === 0) return 1
    let total = 0
    for (const kid of kids) total += mass(kid, seen)
    return total
  }

  const sumMass = (handles) => {
    let total = 0
    for (const handle of handles) total += mass(handle)
    return total
  }

  const rememberChildren = (handle, args) => {
    const handles = collectHandles(args)
    if (handles.length === 0) return
    const set = children.get(handle) ?? new Set()
    for (const child of handles) set.add(child)
    children.set(handle, set)
  }

  const noteWipe = (how, removedMass, sceneMass, runTime) => {
    if (removedMass < MIN_MASS || sceneMass <= 0 || removedMass < sceneMass * WIPE_RATIO) return
    pendingWipe = { how, play: playIndex, exitsMass: removedMass, sceneMass, runTime, rebuildMass: 0 }
  }

  const noteRebuild = (where, addedMass, runTime) => {
    if (pendingWipe === null || addedMass <= 0) return
    pendingWipe.rebuildMass += addedMass
    if (pendingWipe.rebuildMass < MIN_MASS) return
    if (pendingWipe.rebuildMass < pendingWipe.exitsMass * REBUILD_RATIO) return
    redraws.push({
      kind: 'rebuild',
      where,
      play: playIndex,
      runTime,
      wipeHow: pendingWipe.how,
      wipePlay: pendingWipe.play,
      exitsMass: pendingWipe.exitsMass,
      sceneMass: pendingWipe.sceneMass,
      entrancesMass: pendingWipe.rebuildMass,
    })
    pendingWipe = null
  }

  const bridge = {
    create(kind, args, kwargs) {
      const handle = inner.create(kind, args, kwargs)
      if (typeof handle === 'number') {
        kinds.set(handle, kind)
        if (GROUP_OBJECT_KINDS.has(kind)) rememberChildren(handle, args)
      }
      return handle
    },
    method(handle, name, args, kwargs) {
      if (name === 'add' && GROUP_OBJECT_KINDS.has(kinds.get(handle))) {
        rememberChildren(handle, args)
      }
      if (sceneHandle !== null && handle === sceneHandle) {
        if (name === 'clear') {
          const sceneMass = sumMass(inScene)
          noteWipe('clear', sceneMass, sceneMass, null)
          inScene.clear()
        } else if (name === 'remove') {
          const sceneMass = sumMass(inScene)
          const removed = collectHandles(args).filter((item) => inScene.has(item))
          if (removed.length > 0) {
            const removedMass = sumMass(removed)
            for (const item of removed) inScene.delete(item)
            noteWipe('remove', removedMass, sceneMass, null)
          }
        }
      }
      return inner.method(handle, name, args, kwargs)
    },
    getAttr(handle, name) {
      return inner.getAttr(handle, name)
    },
    add(handle, mobjects) {
      if (sceneHandle === null) sceneHandle = handle
      const added = []
      for (const item of mobjects ?? []) {
        const h = typeof item === 'number'
          ? item
          : item !== null && typeof item === 'object'
            ? item[HANDLE_KEY]
            : undefined
        if (typeof h === 'number' && !inScene.has(h)) added.push(h)
      }
      if (added.length > 0) {
        noteRebuild('add', sumMass(added), null)
        for (const h of added) inScene.add(h)
      }
      return inner.add(handle, mobjects)
    },
    async play(handle, animations, kwargs) {
      if (sceneHandle === null) sceneHandle = handle
      playIndex += 1
      const list = Array.isArray(animations) ? animations : []
      const runTime = typeof kwargs?.run_time === 'number' ? kwargs.run_time : null
      const sceneMass = sumMass(inScene)
      const entrances = new Set()
      const exits = new Set()
      for (const spec of list) collectMembership(spec, entrances, exits)
      const exited = [...exits].filter((item) => inScene.has(item))
      const entered = [...entrances].filter((item) => !inScene.has(item) && !exits.has(item))
      const exitsMass = sumMass(exited)
      const entrancesMass = sumMass(entered)
      const crossfade =
        exited.length > 0
        && entered.length > 0
        && exitsMass >= MIN_MASS
        && entrancesMass >= MIN_MASS
        && sceneMass > 0
        && exitsMass >= sceneMass * WIPE_RATIO
      if (crossfade) {
        redraws.push({
          kind: 'crossfade',
          play: playIndex,
          runTime,
          exitsCount: exited.length,
          exitsMass,
          entrancesCount: entered.length,
          entrancesMass,
          sceneMass,
        })
        pendingWipe = null
      } else {
        if (exited.length > 0) noteWipe('play', exitsMass, sceneMass, runTime)
        if (entered.length > 0) noteRebuild('play', entrancesMass, runTime)
      }
      for (const item of exited) inScene.delete(item)
      for (const item of entered) inScene.add(item)
      return inner.play(handle, list, kwargs)
    },
    async wait(handle, duration) {
      return inner.wait(handle, duration)
    },
    async flush() {
      return inner.flush()
    },
  }
  return { bridge, redraws }
}

/** 把整屏重画记录排成给模型看的 error 文案。 */
export function formatRedraws(redraws) {
  const lines = [
    '预检未通过：画面在整屏重画（PPT 式翻页刷新），不是连续动画——旧画面整块消失、新画面整块出现，元素之间没有运动过程。',
  ]
  for (const redraw of redraws.slice(0, 3)) {
    if (redraw.kind === 'crossfade') {
      const pct = Math.round((redraw.exitsMass / redraw.sceneMass) * 100)
      lines.push(
        `- 第 ${redraw.play} 个 self.play（${fmtRunTime(redraw.runTime)}）：把画面上的 ${redraw.exitsCount} 个物体`
        + `（共 ${redraw.exitsMass} 个图元，占当前画面 ${redraw.sceneMass} 个图元的 ${pct}%）淡出，`
        + `同时把 ${redraw.entrancesCount} 个不在画面上的新物体（共 ${redraw.entrancesMass} 个图元）淡入——整屏替换。`,
      )
    } else {
      const back = redraw.where === 'add'
        ? '随后 self.add(...) 瞬间'
        : `第 ${redraw.play} 个 self.play 又`
      const pct = Math.round((redraw.exitsMass / redraw.sceneMass) * 100)
      lines.push(
        `- ${fmtWipe(redraw)} 清掉了画面主体（共 ${redraw.exitsMass} 个图元，占当时画面 ${redraw.sceneMass} 个图元的 ${pct}%），`
        + `${back}把 ${redraw.entrancesMass} 个图元的新内容放回画面——拆成两拍也还是整屏换页。`,
      )
    }
  }
  if (redraws.length > 3) lines.push(`- 另有 ${redraws.length - 3} 处同类整屏重画。`)
  lines.push(
    '这通常是按状态每步 draw_xxx(state) 重建整套对象，再 FadeOut 旧的 + FadeIn 新的——播出来就是 PPT 翻页。',
    '改法：对象只建一次，状态变化只动变化的那部分（不要重建整棵树 / 整张图）：',
    '- 会一直在画面上的结点 / 格 / 边 / 标签各建一次并存进 dict / list，后面按名字引用；',
    '- 新增元素只对那一小块做 FadeIn / GrowFromCenter / Create；同组邻居用 对象.animate.move_to(新位置) 挪开腾位；',
    '- 已有对象的位置 / 颜色 / 拆分用 animate.move_to / set_color / Transform / ReplacementTransform；分裂时保留原结点对象，中位码 animate.move_to 到父结点，边线用 updater 或 Transform 跟着走；',
    '- 只 FadeOut 真正离开的旧对象；要换完全不同的画面（另一节内容）就另起一张卡（再调一次 manim_card），不要在卡内清场重建。',
    '详见技能 manim-card「连续性：禁止整屏重画」。改好后重新调用。',
  )
  return lines.join('\n')
}
