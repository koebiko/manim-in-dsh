/**
 * 版本槽：同 scene 的卡片按 seq 排版本，只有最新版展开。
 *
 * 这条逻辑错了的症状是「旧版没折叠」或「最新版反而被折叠」——用户看到多张同动画，
 * 或者最新那版藏起来了。纯逻辑，直接钉住。
 */
import { describe, expect, it, vi } from 'vitest'
import { registerSceneVersion, sceneVersionInfo, subscribeSceneVersions } from './scene-versions'

describe('版本槽', () => {
  it('没登记的卡回 null（不参与版本槽）', () => {
    expect(sceneVersionInfo('missing')).toBeNull()
  })

  it('同 scene 按 seq 排版本：只有最大 seq 是最新版', () => {
    const scene = 'scene-a'
    const off1 = registerSceneVersion({ scene, callId: 'a1', seq: 1 })
    const off2 = registerSceneVersion({ scene, callId: 'a2', seq: 5 })
    const off3 = registerSceneVersion({ scene, callId: 'a3', seq: 3 })
    expect(sceneVersionInfo('a1')).toEqual({ latest: false, version: 1, latestVersion: 3, total: 3 })
    expect(sceneVersionInfo('a3')).toEqual({ latest: false, version: 2, latestVersion: 3, total: 3 })
    expect(sceneVersionInfo('a2')).toEqual({ latest: true, version: 3, latestVersion: 3, total: 3 })
    off1()
    off2()
    off3()
  })

  it('不同 scene 互不影响', () => {
    const offA = registerSceneVersion({ scene: 'scene-b', callId: 'b1', seq: 1 })
    const offB = registerSceneVersion({ scene: 'scene-c', callId: 'c1', seq: 2 })
    expect(sceneVersionInfo('b1')).toMatchObject({ latest: true, total: 1 })
    expect(sceneVersionInfo('c1')).toMatchObject({ latest: true, total: 1 })
    offA()
    offB()
  })

  it('旧卡卸载后版本号重排（最新版仍是最大 seq）', () => {
    const scene = 'scene-d'
    const off1 = registerSceneVersion({ scene, callId: 'd1', seq: 1 })
    const off2 = registerSceneVersion({ scene, callId: 'd2', seq: 2 })
    off2()
    expect(sceneVersionInfo('d1')).toEqual({ latest: true, version: 1, latestVersion: 1, total: 1 })
    expect(sceneVersionInfo('d2')).toBeNull()
    off1()
  })

  it('登记与注销都会通知订阅者', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeSceneVersions(listener)
    const off = registerSceneVersion({ scene: 'scene-e', callId: 'e1', seq: 1 })
    off()
    unsubscribe()
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
