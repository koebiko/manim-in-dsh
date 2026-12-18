// 最终回答里的围栏卡片：把模型复制进回答的 ```manim 围栏渲染成 ManimCard。
//
// 分工（见 Host 侧 src/host/cards.js）：
//  - manim_card 工具只做预检并登记代码，回执里给一个 fence（正文是 ref:<id>）；
//  - 这里通过宿主公开的 `conversation.chat.markdown.fence` 槽位接住该语言围栏，
//    凭 ref 向 Host 取回源码，再渲染成普通 ManimCard（播放 / 代码 / 导出全部复用）；
//  - 流式期间围栏正文还不完整，先原样显示代码（宿主默认 children），落定后才建卡；
//  - 围栏出现在最终回答里，而回答行不在整轮工作过程折叠内，所以卡片不再被收起。
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CARD_ROUTE } from '../routes.js'
import type { ManimCardData } from './definition'
import type { Translate } from './i18n'
import { acquireFenceIdentity, parseFenceRef } from './fence-rules'
import { FootRow, ManimCard } from './components/card'

interface FenceRecord {
  ref: string
  seq: number
  python: string
  scene?: string
}

export interface ManimFenceProps {
  lang: string
  code: string
  streaming: boolean
  meta?: string
  children?: ReactNode
  t: Translate
}

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; record: FenceRecord }
  | { status: 'missing' }
  | { status: 'error'; message: string }

/** 已取回的记录按 ref 缓存（内容不可变：一条 ref 对应一次工具登记）。 */
const records = new Map<string, FenceRecord>()
const pending = new Map<string, Promise<FenceRecord | null>>()

/** 凭 ref 取回 Host 登记的源码；并发请求共用同一趟，404 回 null。 */
function loadFenceRecord(ref: string): Promise<FenceRecord | null> {
  const cached = records.get(ref)
  if (cached !== undefined) return Promise.resolve(cached)
  const running = pending.get(ref)
  if (running !== undefined) return running
  const task = fetch(`${CARD_ROUTE}/${ref}`, { headers: { accept: 'application/json' } })
    .then(async (response) => {
      if (response.status === 404) return null
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const value = await response.json() as { seq?: unknown; python?: unknown; scene?: unknown }
      if (typeof value.python !== 'string' || typeof value.seq !== 'number') {
        throw new Error('卡片记录格式不对')
      }
      const record: FenceRecord = {
        ref,
        seq: value.seq,
        python: value.python,
        ...(typeof value.scene === 'string' && value.scene !== '' ? { scene: value.scene } : {}),
      }
      records.set(ref, record)
      return record
    })
    .finally(() => {
      pending.delete(ref)
    })
  pending.set(ref, task)
  return task
}

/**
 * 这一页里「在流式过程中出现过完整 ref」的卡片引用。
 * 流式结束后 Markdown 可能重挂围栏组件，组件内的 sawStreaming 会丢；这里按 ref 留一份，
 * 保证刚生成出来的卡仍然只会自动播一次（老会话回放时页面里没有流式过程，不会误标）。
 */
const streamedRefs = new Set<string>()

/** 围栏位置的占位 / 报错行：与卡片同样的外框，布局间距交给 Markdown 围栏块。 */
function FenceMessage({ tone, role, text }: {
  tone: 'busy' | 'error'
  role: 'status' | 'alert'
  text: string
}): ReactNode {
  return (
    <div className="mr-fence">
      <div className="mr-chatcard">
        <div className="mr-chatcard-foot">
          <FootRow tone={tone} role={role}>{text}</FootRow>
        </div>
      </div>
    </div>
  )
}

/**
 * 一张围栏卡片：身份在挂载时分配（同一 ref 重复出现时依次编号），
 * 源码、seq、scene 都来自 Host 记录，live 由「这条围栏是否见过 streaming=true」判断——
 * 新生成的卡自动播一次，历史会话 / 刷新后回填的卡直接落末帧。
 */
function FenceCard({ record, live, t }: { record: FenceRecord; live: boolean; t: Translate }): ReactNode {
  const [identity, setIdentity] = useState<{ callId: string; release: () => void } | null>(null)

  useEffect(() => {
    const acquired = acquireFenceIdentity(record.ref)
    setIdentity(acquired)
    return () => {
      acquired.release()
    }
  }, [record.ref])

  if (identity === null) {
    return <FenceMessage tone="busy" role="status" text={t('fenceLoading')} />
  }

  const data: ManimCardData = {
    python: record.python,
    callId: identity.callId,
    // 每条围栏卡片自成一“批”（stepKey 即卡片身份）：最终回答里放几张就按顺序各播一次。
    stepKey: identity.callId,
    seq: record.seq,
    ...(record.scene === undefined ? {} : { scene: record.scene }),
    ...(live ? { live: true as const } : {}),
  }

  return (
    <div className="mr-fence">
      <ManimCard data={data} t={t} />
    </div>
  )
}

/**
 * 槽位组件：注册在 `conversation.chat.markdown.fence` 的 `manim` key 上。
 * 非卡片围栏（正文不是 ref:<id>）与流式中的围栏都原样返回 children（普通代码块）。
 */
export function ManimFence({ code, streaming, children, t }: ManimFenceProps): ReactNode {
  const parsed = parseFenceRef(code)
  const ref = parsed.kind === 'ref' ? parsed.id : null
  const sawStreaming = useRef(false)
  if (streaming) {
    sawStreaming.current = true
    if (ref !== null) streamedRefs.add(ref)
  }
  const [state, setState] = useState<LoadState>({ status: 'loading' })

  useEffect(() => {
    if (streaming || ref === null) return
    let alive = true
    loadFenceRecord(ref)
      .then((record) => {
        if (!alive) return
        setState(record === null ? { status: 'missing' } : { status: 'ready', record })
      })
      .catch((error) => {
        if (!alive) return
        console.error('[manim-card] 读取围栏卡片失败:', error)
        setState({ status: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return () => {
      alive = false
    }
  }, [streaming, ref])

  if (streaming) return <>{children}</>
  if (parsed.kind === 'plain') return <>{children}</>
  if (parsed.kind === 'malformed') {
    return <FenceMessage tone="error" role="alert" text={t('fenceMalformed')} />
  }
  if (state.status === 'ready') {
    return <FenceCard key={state.record.ref} record={state.record} live={sawStreaming.current || streamedRefs.has(state.record.ref)} t={t} />
  }
  if (state.status === 'missing') {
    return <FenceMessage tone="error" role="alert" text={t('fenceMissing')} />
  }
  if (state.status === 'error') {
    return <FenceMessage tone="error" role="alert" text={t('fenceFailed', { error: state.message })} />
  }
  return <FenceMessage tone="busy" role="status" text={t('fenceLoading')} />
}
