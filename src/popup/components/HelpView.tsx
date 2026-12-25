import type { CSSProperties } from "react"
import { useState } from "react"
import { REPORT_URL } from "~lib/externalLinks"
import { t } from "~lib/i18n"
import { openTab } from "~lib/tabs"
import { COLOR } from "~lib/theme"
import { NavRow } from "~popup/components/NavRow"

const pill: CSSProperties = {
  minHeight: 44,
  padding: "0 16px",
  border: 0,
  borderRadius: 22,
  fontWeight: 600,
}

interface Props {
  title: string
  text: string
  action: string
  onAction: () => void
  onCopyReport: () => Promise<void>
  onCustomize: () => void
}

export const HelpView = ({ title, text, action, onAction, onCopyReport, onCustomize }: Props) => {
  const [copied, setCopied] = useState<boolean | null>(null)
  const copy = () =>
    onCopyReport().then(
      () => setCopied(true),
      () => setCopied(false),
    )
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: "8px 16px 16px" }}>
      <h2
        data-title
        tabIndex={-1}
        style={{ margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.35 }}
      >
        {title}
      </h2>
      <p style={{ margin: 0, color: COLOR.soft, lineHeight: 1.6 }}>{text}</p>
      <button
        type="button"
        onClick={onAction}
        style={{ ...pill, background: COLOR.accent, color: COLOR.bg }}
      >
        {action}
      </button>
      <button
        type="button"
        className="pressable"
        aria-live="polite"
        onClick={() => void copy()}
        style={{ ...pill, background: COLOR.control }}
      >
        {copied === null ? t("copy_report") : copied ? t("copied") : t("copy_failed")}
      </button>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 1,
          borderRadius: 12,
          overflow: "hidden",
        }}
      >
        <NavRow external label={t("join_report")} onClick={() => openTab(REPORT_URL)} />
        <NavRow external label={t("popup_customize")} onClick={onCustomize} />
      </div>
    </div>
  )
}
