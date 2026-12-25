import type { CSSProperties } from "react"
import { useEffect, useState } from "react"
import { Icon } from "~components/Icon"
import { Wordmark } from "~components/Wordmark"
import { useResolvedProfile } from "~hooks/useResolvedProfile"
import { BUNDLED_PROFILE } from "~lib/bundledProfile"
import { REPO_URL, REPORT_URL, SHARED_SETTINGS_URL, shareSettingsUrl } from "~lib/externalLinks"
import { extensionName, t } from "~lib/i18n"
import { applyEdit, editableValues, officialProfile, parseLocalText } from "~lib/profile"
import { HEALTH_KEY, LOCAL_PROFILE_KEY } from "~lib/storageKeys"
import { COLOR } from "~lib/theme"

import "~styles/options.css"

const pill: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  minHeight: 40,
  padding: "0 16px",
  border: 0,
  borderRadius: 20,
  background: COLOR.control,
  color: COLOR.text,
  fontWeight: 600,
  textDecoration: "none",
}
const heading: CSSProperties = { margin: 0, fontSize: 18, fontWeight: 600, lineHeight: 1.4 }
const sectionText: CSSProperties = { margin: "6px 0 14px", color: COLOR.soft }

const LinkRow = ({ href, title, hint }: { href: string; title: string; hint: string }) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer noopener"
    className="pressable"
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 16,
      padding: "12px 16px",
      background: COLOR.control,
      color: COLOR.text,
      textDecoration: "none",
      lineHeight: 1.5,
    }}
  >
    <span>
      <span style={{ display: "block", fontWeight: 600 }}>{title}</span>
      <span style={{ display: "block", fontSize: 13, color: "#c2c0c9" }}>{hint}</span>
    </span>
    <span style={{ display: "flex", color: COLOR.accent }}>
      <Icon name="external" />
    </span>
  </a>
)

interface Status {
  text: string
  details?: string[]
}

const JoinTitle = () => {
  const [before, after] = t("join_title", "|").split("|")
  return (
    <h2 id="join" style={heading}>
      {before}
      <Wordmark capHeight={13} />
      {after}
    </h2>
  )
}

const OptionsPage = () => {
  useEffect(() => {
    document.documentElement.lang = "en"
    document.title = `${t("options_title")} – ${extensionName()}`
  }, [])
  const { resolved, overridden, local, remote, isLoading } = useResolvedProfile()
  // While null, show the settings currently in effect
  const [draft, setDraft] = useState<string | null>(null)
  const [status, setStatus] = useState<Status | null>(null)

  const layers = { bundled: BUNDLED_PROFILE, remote: remote?.profile, local: local?.value }
  const applied = applyEdit(layers, {})
  const edits = applied.ok ? applied.edits : null
  const editsText = edits ? JSON.stringify(edits, null, 2) : ""

  const save = async () => {
    // Keep anything typed while the save was in progress
    const clearDraft = () => setDraft((now) => (now === draft ? null : now))
    const parsed = parseLocalText(draft ?? "")
    if (!parsed.ok) {
      setStatus({ text: t("options_parse_error"), details: [parsed.message] })
      return
    }
    const result = applyEdit(layers, parsed.value ?? {})
    if (!result.ok) {
      setStatus({ text: t("options_value_error"), details: result.errors })
      return
    }
    if (JSON.stringify(result.edits) === JSON.stringify(edits)) {
      setDraft(null)
      setStatus({ text: t("options_unchanged") })
      return
    }
    try {
      if (result.edits) {
        const text = JSON.stringify(result.edits, null, 2)
        await chrome.storage.local.set({
          [LOCAL_PROFILE_KEY]: {
            text,
            value: result.edits,
            savedAt: Date.now(),
            base: editableValues(officialProfile(layers)),
          },
        })
      } else {
        await chrome.storage.local.remove(LOCAL_PROFILE_KEY)
      }
      // The new settings get a fresh try, so clear the failure recorded with the old ones
      await chrome.storage.local.remove(HEALTH_KEY)
      clearDraft()
      setStatus({ text: t("options_saved") })
    } catch {
      setStatus({ text: t("options_save_failed") })
    }
  }

  const reset = async () => {
    try {
      await chrome.storage.local.remove([LOCAL_PROFILE_KEY, HEALTH_KEY])
      setDraft(null)
      setStatus({ text: t("options_was_reset") })
    } catch {
      setStatus({ text: t("options_save_failed") })
    }
  }

  const copy = () =>
    navigator.clipboard.writeText(editsText).then(
      () => setStatus({ text: t("options_copied") }),
      () => setStatus({ text: t("options_copy_failed") }),
    )

  const shown = status ?? (edits ? { text: t("options_active") } : null)

  return (
    <main
      style={{
        maxWidth: 640,
        margin: "0 auto",
        padding: "32px 24px 64px",
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: "-0.01em" }}>
        {t("options_title")}
      </h1>
      <p style={{ margin: 0, color: COLOR.soft }}>{t("options_lead")}</p>
      {overridden.length > 0 && (
        <p
          role="status"
          style={{ margin: 0, padding: "12px 16px", borderRadius: 12, background: COLOR.panel }}
        >
          {t("options_overridden", overridden.join(", "))}
        </p>
      )}
      <label htmlFor="settings" style={{ fontWeight: 600 }}>
        {t("options_label")}
      </label>
      <textarea
        id="settings"
        value={draft ?? JSON.stringify(editableValues(resolved.profile), null, 2)}
        spellCheck={false}
        // Saving before loading finishes would erase earlier edits
        readOnly={isLoading}
        onChange={(e) => {
          setDraft(e.target.value)
          setStatus(null)
        }}
        style={{
          boxSizing: "border-box",
          width: "100%",
          height: 360,
          padding: 14,
          border: "1px solid #6e7082",
          borderRadius: 12,
          background: COLOR.field,
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          fontSize: 13,
          lineHeight: 1.6,
          resize: "vertical",
        }}
      />
      <div role="status" style={{ minHeight: 26, color: COLOR.soft }}>
        {shown?.text}
        {shown?.details && (
          <ul style={{ margin: 0, paddingInlineStart: 20, color: COLOR.accent, fontSize: 13 }}>
            {shown.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        )}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <button
          type="button"
          disabled={isLoading}
          onClick={() => void save()}
          style={{ ...pill, background: COLOR.accent, color: COLOR.bg }}
        >
          {t("options_save")}
        </button>
        {local && (
          <button type="button" className="pressable" onClick={() => void reset()} style={pill}>
            {t("options_reset")}
          </button>
        )}
      </div>

      {edits && (
        <section
          aria-labelledby="share"
          style={{ marginTop: 6, padding: 20, borderRadius: 12, background: COLOR.panel }}
        >
          <h2 id="share" style={heading}>
            {t("share_title")}
          </h2>
          <p style={sectionText}>{t("share_text")}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <a
              href={shareSettingsUrl(editsText)}
              target="_blank"
              rel="noreferrer noopener"
              style={{ ...pill, background: COLOR.text, color: COLOR.bg }}
            >
              {t("share_button")}
              <Icon name="external" />
            </a>
            <button
              type="button"
              className="pressable"
              onClick={() => void copy()}
              style={{ ...pill, background: "#383a46" }}
            >
              {t("options_copy")}
            </button>
          </div>
          <p style={{ margin: "12px 0 0", fontSize: 13, color: COLOR.muted }}>{t("share_note")}</p>
        </section>
      )}

      <section
        aria-labelledby="join"
        style={{ marginTop: 18, paddingTop: 26, borderTop: `1px solid ${COLOR.control}` }}
      >
        <JoinTitle />
        <p style={sectionText}>{t("join_text")}</p>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 1,
            borderRadius: 12,
            overflow: "hidden",
          }}
        >
          <LinkRow
            href={SHARED_SETTINGS_URL}
            title={t("join_browse")}
            hint={t("join_browse_hint")}
          />
          <LinkRow href={REPORT_URL} title={t("join_report")} hint={t("join_report_hint")} />
          <LinkRow href={REPO_URL} title={t("join_contribute")} hint={t("join_contribute_hint")} />
        </div>
      </section>
    </main>
  )
}

export default OptionsPage
