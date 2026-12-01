import { useEffect, useState, type RefObject } from 'react'

/** The pupils follow the pointer: how far (up to 5) and which way, from the middle of the element `ref`. */
export function useLook(ref: RefObject<HTMLElement | null>) {
  const [look, setLook] = useState({ x: 0, y: 0 })
  useEffect(() => {
    let raf = 0
    const move = (e: MouseEvent) => {
      if (raf || !ref.current) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const r = ref.current?.getBoundingClientRect()
        if (!r) return
        const dx = e.clientX - (r.left + r.width / 2)
        const dy = e.clientY - (r.top + r.height * 0.45)
        const d = Math.max(Math.hypot(dx, dy), 1)
        const k = Math.min(d / 180, 1) * 5
        setLook({ x: +((dx / d) * k).toFixed(1), y: +((dy / d) * k).toFixed(1) })
      })
    }
    window.addEventListener('mousemove', move)
    return () => {
      window.removeEventListener('mousemove', move)
      cancelAnimationFrame(raf)
    }
  }, [ref])
  return look
}
