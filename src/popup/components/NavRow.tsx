import type { CSSProperties } from "react"
import { Icon } from "~components/Icon"
import { t } from "~lib/i18n"
import { COLOR } from "~lib/theme"

interface Props {
  label: string
  hint?: string
  external?: boolean
  onClick: () => void
  style?: CSSProperties
}

export const NavRow = ({ label, hint, external = false, onClick, style }: Props) => (
  <button
    type="button"
    className="pressable"
    aria-label={external ? t("opens_new_tab", hint ? `${label}, ${hint}` : label) : undefined}
    onClick={onClick}
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      width: "100%",
      minHeight: 48,
      padding: "0 16px",
      border: 0,
      background: COLOR.control,
      fontWeight: 600,
      textAlign: "start",
      ...style,
    }}
  >
    <span>{label}</span>
    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
      {hint && <span style={{ fontSize: 13, fontWeight: 400, color: COLOR.soft }}>{hint}</span>}
      <span style={{ display: "flex", color: COLOR.accent }}>
        <Icon name={external ? "external" : "forward"} />
      </span>
    </span>
  </button>
)
