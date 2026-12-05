import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * 与 useTVFocusRefresh 的区别（v1.9.33 性能修复）：
 *
 * useTVFocusRefresh 每次调用 refresh() 都会让调用组件 setState → 整个页面重渲染。
 * 队列页里 bindQueueRef 是在**每一行 ref 挂载时**触发的，配合 removeClippedSubviews
 * 后滚动会不断挂载新行 → 不断 setState → 全页重渲染 → 又触发新行挂载，
 * 形成正反馈循环，这是「播放列表上下移动很卡」的根因。
 *
 * 本 hook 的用途不同：
 * - 焦点句柄本身存在 useRef 里，读的时候不需要重渲染；
 * - 只有确实需要让 FlatList 重算 nextFocus（例如首屏句柄一次性就位）时才读 tick，
 *   且 tick 只通过 extraData 传给 FlatList，不触发整页 setState 级联。
 *
 * 因此调用方应当：把 tick 传给 FlatList 的 extraData，而不是放在组件顶层做条件渲染。
 */
export const useTVFocusHandleRefresh = () => {
  const tickRef = useRef(0)
  const [tick, setTick] = useState(0)
  const queuedRef = useRef(false)

  const refresh = useCallback(() => {
    if (queuedRef.current) return
    queuedRef.current = true
    requestAnimationFrame(() => {
      queuedRef.current = false
      tickRef.current += 1
      setTick(tickRef.current)
    })
  }, [])

  useEffect(() => {
    return () => {
      queuedRef.current = false
    }
  }, [])

  return { refresh, tick }
}

export default useTVFocusHandleRefresh
