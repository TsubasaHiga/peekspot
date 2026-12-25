import symbol from "url:../components/symbol.svg"
import type { CSSProperties } from "react"
import { useEffect, useRef, useState } from "react"
import { Icon } from "~components/Icon"
import { Wordmark } from "~components/Wordmark"
import { useResolvedProfile } from "~hooks/useResolvedProfile"
import { DEVELOPER_URL, RELEASES_URL } from "~lib/externalLinks"
import { readHealth } from "~lib/health"
import { extensionName, t } from "~lib/i18n"
import { DEFAULT_SETTINGS, type Settings } from "~lib/settings"
import { HEALTH_KEY, UPDATED_KEY } from "~lib/storageKeys"
import { connectActiveTab, findStaleTab, openTab, probeActiveTab, resumeAll } from "~lib/tabs"
import { COLOR } from "~lib/theme"
import { DwellDial } from "~popup/components/DwellDial"
import { HelpView } from "~popup/components/HelpView"
import { NavRow } from "~popup/components/NavRow"
import { positionLabel, SpotPicker } from "~popup/components/SpotPicker"
import { Toggle } from "~popup/components/Toggle"
import { useLocalValue } from "~popup/hooks/useLocalValue"
import { useSettings } from "~popup/hooks/useSettings"
import { useView } from "~popup/hooks/useView"

import "~styles/globals.css"

const version = (): string => {
  const m = chrome.runtime.getManifest()
  return m.version_name ?? m.version
}

const openCustomize = () => void chrome.runtime.openOptionsPage()

const settingRow: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  minHeight: 44,
}

type Update = ReturnType<typeof useSettings>["update"]

const Presets = ({ value, update }: { value: number; update: Update }) => {
  const presets = [
    { label: t("preset_faster"), ms: 400 },
    { label: t("preset_recommended"), ms: DEFAULT_SETTINGS.dwellMs },
    { label: t("preset_slower"), ms: 1200 },
  ]
  return (
    <fieldset
      aria-label={t("preset_group")}
      style={{ display: "flex", justifyContent: "center", gap: 8, padding: "14px 0 12px" }}
    >
      {presets.map(({ label, ms }) => {
        const active = ms === value
        return (
          <button
            key={ms}
            type="button"
            className={active ? undefined : "pressable"}
            aria-pressed={active}
            onClick={() => update({ dwellMs: ms }, { immediate: true })}
            style={{
              height: 36,
              padding: "0 14px",
              border: 0,
              borderRadius: 18,
              background: active ? COLOR.accent : COLOR.control,
              color: active ? COLOR.bg : COLOR.text,
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {label}
          </button>
        )
      })}
    </fieldset>
  )
}

const SizePicker = ({ value, update }: { value: number; update: Update }) => {
  const sizes = [
    { label: t("size_small"), px: 40, dot: 12 },
    { label: t("size_medium"), px: DEFAULT_SETTINGS.sizePx, dot: 18 },
    { label: t("size_large"), px: 80, dot: 26 },
  ]
  return (
    <fieldset aria-label={t("popup_size")} style={{ display: "flex" }}>
      {sizes.map(({ label, px, dot }) => {
        const active = px === value
        return (
          <button
            key={px}
            type="button"
            className="pressable"
            aria-label={label}
            aria-pressed={active}
            onClick={() => update({ sizePx: px }, { immediate: true })}
            style={{
              display: "grid",
              placeItems: "center",
              width: 44,
              height: 44,
              padding: 0,
              border: 0,
              borderRadius: 22,
              background: active ? COLOR.control : "transparent",
            }}
          >
            <span
              style={{
                width: dot,
                height: dot,
                borderRadius: "50%",
                background: active ? COLOR.accent : COLOR.muted,
              }}
            />
          </button>
        )
      })}
    </fieldset>
  )
}

const CheckRow = ({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (next: boolean) => void
}) => (
  <label style={{ ...settingRow, borderTop: `1px solid ${COLOR.control}`, cursor: "pointer" }}>
    <span>{label}</span>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      style={{ width: 20, height: 20, margin: 0, accentColor: COLOR.accent }}
    />
  </label>
)

const focusTitle = () => document.querySelector<HTMLElement>("[data-title]")?.focus()

const isDefault = (s: Settings): boolean =>
  (Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]).every(
    (key) => key === "enabled" || s[key] === DEFAULT_SETTINGS[key],
  )

const IndexPopup = () => {
  useEffect(() => {
    document.documentElement.lang = "en"
  }, [])
  useEffect(connectActiveTab, [])
  const { settings, update, isLoading } = useSettings()
  const health = readHealth(useLocalValue(HEALTH_KEY))
  const { resolved, local } = useResolvedProfile()
  const [view, setView] = useView()

  // One failure record covers all tabs, so ask the active tab directly whether it has stopped
  const [tabStopped, setTabStopped] = useState(false)
  useEffect(() => {
    void probeActiveTab()
      .then((probe) => setTabStopped(probe?.failOpen === true))
      .catch(() => undefined)
  }, [])
  const retry = () => {
    setTabStopped(false)
    void resumeAll()
  }
  const [staleTab, setStaleTab] = useState<number>()
  useEffect(() => {
    void findStaleTab()
      .then(setStaleTab)
      .catch(() => undefined)
  }, [])
  const reloadTab = () => {
    if (staleTab !== undefined) void chrome.tabs.reload(staleTab).catch(() => undefined)
    setStaleTab(undefined)
  }
  // Opening the popup clears the badge, but the notice stays until it closes
  const [updated, setUpdated] = useState(false)
  useEffect(() => {
    void chrome.storage.local
      .get(UPDATED_KEY)
      .then((v) => {
        if (!v[UPDATED_KEY]) return
        setUpdated(true)
        return chrome.storage.local.remove(UPDATED_KEY)
      })
      .catch(() => undefined)
  }, [])
  const news = (updated || staleTab !== undefined) && (
    <div
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        margin: "0 16px 12px",
        padding: "10px 12px",
        borderRadius: 12,
        background: COLOR.panel,
        fontSize: 13,
      }}
    >
      <span style={{ flex: 1 }}>
        {updated ? (
          <>
            {t("updated_text")}{" "}
            <a href={RELEASES_URL} target="_blank" rel="noreferrer noopener">
              {t("updated_link")}
            </a>
            {staleTab !== undefined && (
              <span style={{ display: "block" }}>{t("updated_reload")}</span>
            )}
          </>
        ) : (
          t("reload_text")
        )}
      </span>
      {staleTab !== undefined && (
        <button
          type="button"
          onClick={reloadTab}
          style={{
            flex: "none",
            minHeight: 36,
            padding: "0 14px",
            border: 0,
            borderRadius: 18,
            background: COLOR.accent,
            color: COLOR.bg,
            fontWeight: 600,
          }}
        >
          {t("reload_button")}
        </button>
      )}
    </div>
  )
  const broken = tabStopped || health?.status === "broken"

  // Changing screens removes the clicked button, which would leave focus nowhere
  const screen = broken ? "broken" : view
  const shownScreen = useRef(screen)
  useEffect(() => {
    if (shownScreen.current === screen) return
    shownScreen.current = screen
    focusTitle()
  }, [screen])

  const notice = resolved.profile.notice
  const disabled = !settings.enabled || isLoading
  const formStyle: CSSProperties = {
    opacity: settings.enabled ? 1 : 0.6,
    pointerEvents: disabled ? "none" : undefined,
  }

  // Details for a report. Never includes the current URL or any video information
  const copyReport = async () => {
    const probe = await probeActiveTab()
    const lines = [
      `${extensionName()} v${version()}`,
      `profile: ${resolved.profile.revision} (official ${resolved.officialRevision})`,
      `local edits: ${local?.value ? "yes" : "no"}`,
      `health: ${health ? `${health.status} (failures ${health.failures})` : "-"}`,
      `browser: ${navigator.userAgent}`,
    ]
    if (probe) {
      lines.push(`state: ${probe.state}, previewFound: ${probe.previewFound}`)
      lines.push(`this tab: failures ${probe.failures}, stopped: ${probe.failOpen}`)
      for (const h of probe.hits) lines.push(`  ${h.key} ${h.selector} → ${h.count}`)
    }
    await navigator.clipboard.writeText(lines.join("\n"))
  }

  if (!broken && view === "more") {
    const { enabled: _enabled, ...defaults } = DEFAULT_SETTINGS
    return (
      <main>
        <header style={{ display: "flex", alignItems: "center", height: 56, padding: "0 8px" }}>
          <button
            type="button"
            className="pressable"
            aria-label={t("popup_back")}
            onClick={() => setView("main")}
            style={{
              display: "grid",
              placeItems: "center",
              width: 40,
              height: 40,
              padding: 0,
              border: 0,
              borderRadius: 20,
              background: COLOR.control,
              color: COLOR.accent,
            }}
          >
            <Icon name="back" />
          </button>
          <h1
            data-title
            tabIndex={-1}
            style={{ margin: "0 0 0 12px", fontSize: 16, fontWeight: 700 }}
          >
            {t("popup_more")}
          </h1>
        </header>
        {news}
        <fieldset disabled={disabled} style={{ ...formStyle, padding: "0 16px" }}>
          <div style={{ ...settingRow, minHeight: 48 }}>
            <span>{t("popup_size")}</span>
            <SizePicker value={settings.sizePx} update={update} />
          </div>
          <CheckRow
            label={t("popup_marker")}
            checked={settings.showMarker}
            onChange={(showMarker) => update({ showMarker }, { immediate: true })}
          />
          <CheckRow
            label={t("popup_scroll")}
            checked={settings.suppressAfterScroll}
            onChange={(suppressAfterScroll) => update({ suppressAfterScroll }, { immediate: true })}
          />
        </fieldset>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "12px 16px" }}>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 1,
              borderRadius: 12,
              overflow: "hidden",
            }}
          >
            <NavRow external label={t("popup_customize")} onClick={openCustomize} />
            <NavRow label={t("popup_help")} onClick={() => setView("help")} />
            <NavRow
              external
              label={t("popup_whats_new")}
              hint={`v${version()}`}
              onClick={() => openTab(RELEASES_URL)}
            />
          </div>
          {!isLoading && !isDefault(settings) && (
            <button
              type="button"
              className="pressable"
              onClick={() => {
                update(defaults, { immediate: true })
                focusTitle()
              }}
              style={{
                minHeight: 44,
                border: 0,
                borderRadius: 22,
                background: COLOR.control,
                fontWeight: 600,
              }}
            >
              {t("popup_reset")}
            </button>
          )}
          <a
            href={DEVELOPER_URL}
            target="_blank"
            rel="noreferrer noopener"
            style={{ alignSelf: "center", padding: "4px 8px", fontSize: 13, color: COLOR.muted }}
          >
            {t("popup_developer")}
          </a>
        </div>
      </main>
    )
  }

  return (
    <main>
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: 56,
          padding: "0 16px",
        }}
      >
        <h1
          data-title={screen === "main" || undefined}
          tabIndex={-1}
          style={{ display: "flex", alignItems: "center", gap: 5, margin: 0 }}
        >
          <img src={symbol} alt="" width={22} height={22} />
          <Wordmark capHeight={13} />
        </h1>
        <Toggle
          checked={settings.enabled}
          label={t("popup_enabled")}
          disabled={isLoading}
          onChange={(enabled) => update({ enabled }, { immediate: true })}
        />
      </header>

      {notice && (
        <p
          role="status"
          style={{
            margin: "0 16px 12px",
            padding: "10px 12px",
            borderRadius: 12,
            background: COLOR.panel,
            fontSize: 13,
          }}
        >
          {notice.message.en}{" "}
          {notice.url && (
            <a href={notice.url} target="_blank" rel="noreferrer noopener">
              {t("notice_more")}
            </a>
          )}
        </p>
      )}

      {news}

      {broken ? (
        <HelpView
          key="broken"
          title={t("broken_title")}
          text={t("broken_text")}
          action={t("broken_retry")}
          onAction={retry}
          onCopyReport={copyReport}
          onCustomize={openCustomize}
        />
      ) : view === "help" ? (
        <HelpView
          key="help"
          title={t("popup_help")}
          text={t("help_text")}
          action={t("help_back")}
          onAction={() => setView("more")}
          onCopyReport={copyReport}
          onCustomize={openCustomize}
        />
      ) : (
        <>
          <fieldset disabled={disabled} style={formStyle}>
            <SpotPicker
              position={settings.position}
              sizePx={settings.sizePx}
              dwellMs={settings.dwellMs}
              onChange={(position) => update({ position }, { immediate: true })}
            />
            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                justifyContent: "space-between",
                padding: "10px 16px 0",
                color: COLOR.muted,
              }}
            >
              <span>
                {t("popup_position")}{" "}
                <strong aria-live="polite" style={{ color: COLOR.text }}>
                  {positionLabel(settings.position)}
                </strong>
              </span>
              <span style={{ fontSize: 13 }}>{t("popup_position_hint")}</span>
            </div>
            <DwellDial value={settings.dwellMs} onChange={(dwellMs) => update({ dwellMs })} />
            <Presets value={settings.dwellMs} update={update} />
          </fieldset>
          <div style={{ padding: "4px 16px 16px" }}>
            <NavRow
              label={t("popup_more")}
              onClick={() => setView("more")}
              style={{ borderRadius: 12 }}
            />
          </div>
        </>
      )}
    </main>
  )
}

export default IndexPopup
