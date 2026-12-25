import { useEffect, useRef, useState } from "react"
import { t } from "~lib/i18n"
import { POSITIONS, type Position } from "~lib/settings"
import { COLOR } from "~lib/theme"

const WIDTH = 288
const HEIGHT = 162
// Scale of this picture relative to a YouTube home thumbnail (about 360px wide)
const SCALE = 0.8
const RING_SIZE = 44

const ANCHOR: Record<Position, readonly [x: number, y: number]> = {
  "top-left": [0, 0],
  "top-right": [1, 0],
  center: [0.5, 0.5],
  "bottom-left": [0, 1],
  "bottom-right": [1, 1],
}

export const positionLabel = (position: Position): string =>
  ({
    "top-left": t("pos_top_left"),
    "top-right": t("pos_top_right"),
    center: t("pos_center"),
    "bottom-left": t("pos_bottom_left"),
    "bottom-right": t("pos_bottom_right"),
  })[position]

type Phase = "idle" | "dwell" | "play"

interface Props {
  position: Position
  sizePx: number
  dwellMs: number
  onChange: (next: Position) => void
}

// A sample thumbnail. Click a circle to move the spot, or rest on the selected one to try the current delay
export const SpotPicker = ({ position, sizePx, dwellMs, onChange }: Props) => {
  const [phase, setPhase] = useState<Phase>("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const stop = () => {
    clearTimeout(timer.current)
    setPhase("idle")
  }
  const start = () => {
    clearTimeout(timer.current)
    setPhase("dwell")
    timer.current = setTimeout(() => setPhase("play"), dwellMs)
  }

  const playing = phase === "play"
  const status = playing ? t("thumb_play") : phase === "dwell" ? t("thumb_dwell") : t("thumb_idle")

  return (
    <div
      style={{
        position: "relative",
        width: WIDTH,
        height: HEIGHT,
        margin: "0 16px",
        borderRadius: 12,
        background: "#262833",
        overflow: "hidden",
      }}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width={WIDTH}
        height={HEIGHT}
        style={{ position: "absolute", inset: 0 }}
      >
        <g className={playing ? "thumb-playing" : undefined}>
          <circle cx={198} cy={64} r={16} fill="#353847" />
          <path d="M-20 162V120L46 84L92 122L136 98L206 162Z" fill="#353847" />
          <path d="M146 162L228 106L308 146V162Z" fill="#2e303d" />
        </g>
      </svg>
      <span
        aria-live="polite"
        style={{
          position: "absolute",
          insetInline: 0,
          top: 14,
          textAlign: "center",
          fontSize: 12,
          color: playing ? "#fff" : COLOR.muted,
        }}
      >
        {status}
      </span>
      {POSITIONS.map((value) => {
        const selected = value === position
        const size = selected ? sizePx * SCALE : RING_SIZE
        const inset = selected ? 10 : 6
        const [ax, ay] = ANCHOR[value]
        return (
          <button
            key={value}
            type="button"
            className="spot"
            aria-label={positionLabel(value)}
            aria-pressed={selected}
            onClick={() => {
              if (selected) return
              stop()
              onChange(value)
            }}
            onPointerEnter={selected ? start : undefined}
            onPointerLeave={selected ? stop : undefined}
            style={{
              position: "absolute",
              left: inset + (WIDTH - 2 * inset - size) * ax,
              top: inset + (HEIGHT - 2 * inset - size) * ay,
              width: size,
              height: size,
              padding: 0,
              border: 0,
              borderRadius: "50%",
              background: "none",
              // Keep a large selected circle from covering its neighbors
              zIndex: selected ? 0 : 1,
            }}
          >
            {selected ? (
              <svg aria-hidden="true" viewBox="0 0 40 40" style={{ display: "block" }}>
                <circle cx={20} cy={20} r={19} fill={COLOR.accent} />
                <circle
                  cx={20}
                  cy={20}
                  r={14}
                  fill="none"
                  stroke={COLOR.bg}
                  strokeWidth={3.5}
                  pathLength={100}
                  strokeDasharray="100 200"
                  strokeDashoffset={phase === "idle" ? 101 : 0}
                  transform="rotate(-90 20 20)"
                  style={{
                    transition: `stroke-dashoffset ${phase === "dwell" ? dwellMs : 0}ms linear`,
                  }}
                />
                <path d="M16.5 13.5v13l10-6.5Z" fill={COLOR.bg} opacity={playing ? 1 : 0} />
              </svg>
            ) : (
              <svg aria-hidden="true" viewBox="0 0 44 44" style={{ display: "block" }}>
                <circle
                  className="spot-ring"
                  cx={22}
                  cy={22}
                  r={13}
                  fill="rgba(255,255,255,0.07)"
                  stroke={COLOR.soft}
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                />
              </svg>
            )}
          </button>
        )
      })}
    </div>
  )
}
