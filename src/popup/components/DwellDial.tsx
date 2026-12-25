import { type PointerEvent, useEffect, useRef } from "react"
import { t } from "~lib/i18n"
import { DWELL_RANGE } from "~lib/settings"
import { COLOR } from "~lib/theme"

const WIDTH = 320
const HEIGHT = 60
const TICK_PX = 10
const WHEEL_STEP_PX = 20
const WHEEL_IDLE_MS = 200
const { min, max, step } = DWELL_RANGE

const xOf = (ms: number) => ((ms - min) / step) * TICK_PX
const TICKS = Array.from({ length: (max - min) / step + 1 }, (_, i) => min + i * step)

const seconds = (ms: number) => (ms / 1000).toFixed(1)
const clamp = (ms: number) => Math.min(max, Math.max(min, Math.round(ms / step) * step))

interface Props {
  value: number
  onChange: (next: number) => void
}

// The scale moves sideways instead of the needle. A transparent range on top leaves keys and screen readers to the browser
export const DwellDial = ({ value, onChange }: Props) => {
  const drag = useRef<{ x: number; ms: number } | null>(null)

  const dial = useRef<HTMLDivElement>(null)
  const latest = useRef({ value, onChange })
  useEffect(() => {
    latest.current = { value, onChange }
  })

  // React's onWheel is passive, so preventDefault has no effect. Register it directly
  useEffect(() => {
    const el = dial.current
    if (!el) return
    let moved = 0
    let lastAt = Number.NEGATIVE_INFINITY
    const onWheel = (e: WheelEvent) => {
      // ctrlKey means pinch to zoom
      if (e.ctrlKey) return
      e.preventDefault()
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (delta === 0) return
      // Distance per notch varies a lot between mice, so the first turn always moves one step
      const starting = e.timeStamp - lastAt > WHEEL_IDLE_MS
      lastAt = e.timeStamp
      moved = starting || Math.sign(delta) !== Math.sign(moved) ? delta : moved + delta
      if (!starting && Math.abs(moved) < WHEEL_STEP_PX) return
      moved = 0
      const next = clamp(latest.current.value + Math.sign(delta) * step)
      if (next === latest.current.value) return
      latest.current.value = next
      latest.current.onChange(next)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [])

  const onPointerDown = (e: PointerEvent<HTMLInputElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, ms: value }
  }
  const onPointerMove = (e: PointerEvent<HTMLInputElement>) => {
    if (!drag.current) return
    const next = clamp(drag.current.ms - ((e.clientX - drag.current.x) / TICK_PX) * step)
    if (next !== value) onChange(next)
  }
  const onPointerEnd = () => {
    drag.current = null
  }

  return (
    <>
      <div
        aria-hidden="true"
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "center",
          gap: 4,
          paddingTop: 18,
        }}
      >
        <strong
          style={{
            fontSize: 56,
            fontWeight: 500,
            lineHeight: "60px",
            letterSpacing: "-0.04em",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {seconds(value)}
        </strong>
        <span style={{ fontSize: 18, color: COLOR.muted }}>s</span>
      </div>
      <div
        ref={dial}
        className="dial"
        style={{ position: "relative", width: WIDTH, height: HEIGHT, overflow: "hidden" }}
      >
        <div className="dial-fade" style={{ position: "absolute", inset: 0 }}>
          <svg
            aria-hidden="true"
            width={xOf(max) + 20}
            height={46}
            viewBox={`-10 0 ${xOf(max) + 20} 46`}
            style={{ position: "absolute", top: 10, left: WIDTH / 2 - 10 - xOf(value) }}
          >
            {TICKS.map((ms) => {
              const whole = ms % 1000 === 0
              return (
                <g key={ms}>
                  <path
                    d={`M${xOf(ms)} ${whole ? 0 : ms % 500 === 0 ? 8 : 12}V24`}
                    stroke="#8b8994"
                    strokeWidth={1.5}
                  />
                  {whole && (
                    <text x={xOf(ms)} y={42} textAnchor="middle" fontSize={12} fill={COLOR.muted}>
                      {ms / 1000}
                    </text>
                  )}
                </g>
              )
            })}
          </svg>
        </div>
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            left: WIDTH / 2 - 1,
            top: 6,
            width: 2,
            height: 28,
            borderRadius: 1,
            background: COLOR.accent,
          }}
        />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={t("popup_dwell")}
          aria-valuetext={t("popup_dwell_value", seconds(value))}
          onChange={(e) => onChange(Number(e.target.value))}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          // Stop the range from jumping to the pressed position, and move only by the drag distance
          onMouseDown={(e) => {
            e.preventDefault()
            e.currentTarget.focus()
          }}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            margin: 0,
            opacity: 0,
            cursor: "ew-resize",
            touchAction: "none",
          }}
        />
      </div>
    </>
  )
}
