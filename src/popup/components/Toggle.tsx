import { COLOR } from "~lib/theme"

interface Props {
  checked: boolean
  label: string
  disabled?: boolean
  onChange: (next: boolean) => void
}

export const Toggle = ({ checked, label, disabled = false, onChange }: Props) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    style={{ height: 44, padding: 0, border: 0, background: "none" }}
  >
    <span
      style={{
        display: "block",
        boxSizing: "border-box",
        width: 44,
        height: 26,
        padding: 3,
        borderRadius: 13,
        background: checked ? COLOR.accent : "#7d7b86",
      }}
    >
      <span
        style={{
          display: "block",
          width: 20,
          height: 20,
          borderRadius: 10,
          background: COLOR.bg,
          marginInlineStart: checked ? 18 : 0,
          transition: "margin 0.15s",
        }}
      />
    </span>
  </button>
)
