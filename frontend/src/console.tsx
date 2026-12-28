import { useEffect, useMemo, useRef, useState } from "react"
import { VercelV0Chat } from "@/components/ui/v0-ai-chat"
import { callBackend, hasTauri, windowMinimize, windowToggleMaximize, windowClose, windowStartDrag } from "@/src/bridge"
import {
  LayoutDashboard,
  BookOpen,
  FolderTree,
  Timer,
  RefreshCw,
  Download,
  Search,
  FileCode,
  Bug,
  MessageSquare,
  Palette,
  CheckCircle2,
  AlertCircle,
  Flame,
  Cloud,
  ExternalLink,
  Settings,
  ChevronLeft,
  ChevronRight,
  Plus,
} from "lucide-react"

export type ThemeId = "christmas" | "hackclub" | "midnight" | "terminal" | "amber"

export const THEMES: { id: ThemeId; name: string; icon: string; accent: string }[] = [
  { id: "christmas", name: "Christmas", icon: "🎄", accent: "#d62839" },
  { id: "hackclub", name: "Hack Club", icon: "🔴", accent: "#ec3750" },
  { id: "midnight", name: "Midnight", icon: "🔵", accent: "#3b82f6" },
  { id: "terminal", name: "Terminal", icon: "🟢", accent: "#10b981" },
  { id: "amber", name: "Amber", icon: "🟡", accent: "#f59e0b" },
]

export type PageId = "mission" | "dashboard" | "docs" | "files" | "ai" | "tracker" | "errors" | "settings"

const NAV: { group: string; items: { id: PageId; label: string; icon: typeof Timer }[] }[] = [
  {
    group: "App",
    items: [
      { id: "dashboard", label: "Overview", icon: LayoutDashboard },
      { id: "settings", label: "Settings", icon: Settings },
    ],
  },
]

const COPY: Record<PageId, { title: string; detail: string }> = {
  mission: { title: "Mission", detail: "Alignment roadmap, file mind map, daily tasks, and 30% AI meter." },
  dashboard: { title: "Overview", detail: "Numbers on this page come from the local sidecar." },
  tracker: { title: "Time", detail: "Stop & log writes a row. The table reads that table back." },
  files: { title: "Workspace", detail: "Files are read and saved on disk through the sidecar." },
  docs: { title: "Docs", detail: "Installed DevDocs packages. Search stays on this machine." },
  errors: { title: "Errors", detail: "A paste is stored immediately. The doc link waits on your matcher." },
  ai: { title: "Mentor", detail: "Questions become tasks. The reply never includes the code." },
  settings: { title: "Settings", detail: "Profile, Hackatime tracking, and appearance." },
}

type ConsoleProps = {
  page: PageId
  onPage: (id: PageId) => void
  chatOpen: boolean
  setChatOpen: (open: boolean) => void
  sidecarLive: boolean
  stats: { hours: number; aiCalls: number }
  installedDocs: string[]
  activeDocSlug: string
  setActiveDocSlug: (slug: string) => void
  docSearchResults: Array<{ name: string; path: string; type?: string }>
  docTypes: Array<{ name: string; count?: number; slug?: string }>
  activeDocType: string
  docQuery: string
  downloadSlug: string
  setDownloadSlug: (value: string) => void
  docHtml: string
  currentDocTitle: string
  docEnhancement?: any
  aiHighlights?: string[]
  enhanceCurrentDoc?: () => Promise<any>
  applyAiActions?: (actions: any[]) => Promise<void>
  aiProviders?: any
  mission?: any
  alignMission?: (message: string) => Promise<any>
  auditMission?: () => Promise<any>
  fileList: string[]
  currentFile: string
  fileContent: string
  setFileContent: (value: string) => void
  fileNote: string
  timerRunning: boolean
  setTimerRunning: (value: boolean) => void
  timerSeconds: number
  sessionNote: string
  sessions: any[]
  storedKeys: number
  liveKeys: number
  typingLogic: any
  rule: any
  tasks: any[]
  errorText: string
  setErrorText: (value: string) => void
  errorNote: string
  errorHistory: any[]
  auditLogs: any[]
  formatTimer: (seconds: number) => string
  refreshDocs: () => void
  refreshFiles: () => void
  handleDownloadDoc: () => void
  handleSearchDocs: (query: string, typeName?: string, slug?: string) => void
  handleOpenDocArticle: (path: string, slug?: string) => void
  handleOpenFile: (filename: string) => void
  handleSaveFile: () => void
  handleCreateFile?: (name: string) => void
  runCurrentFile?: () => void
  runOutput?: { ok: boolean; stdout: string; stderr: string; exit_code?: number } | null
  practiceTemplates?: any[]
  startPracticeProject?: (templateId: string, customName?: string) => Promise<any>
  analyzeErrorText?: (text: string) => void
  openDocPage?: (slug: string, path: string) => void
  stopAndRecord: () => void
  markTask: (id: number, status: "open" | "done") => void
  analyzeError: () => void
  projects: any[]
  project: any
  chooseProject: (project: any) => void
  createProject: (name: string, tags: string) => Promise<any>
  theme: ThemeId
  setTheme: (theme: ThemeId) => void
}

function NavButton({
  active,
  label,
  icon: Icon,
  badge,
  onClick,
}: {
  active: boolean
  label: string
  icon: typeof Timer
  badge?: number
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm text-left ${
        active ? "bg-[#ec3750] text-white font-medium" : "text-[#a1a1aa] hover:bg-[#18181b] hover:text-white"
      }`}
    >
      <Icon className="w-4 h-4 shrink-0" />
      <span className="flex-1">{label}</span>
      {badge ? <span className="text-[11px] font-mono text-white/80">{badge}</span> : null}
    </button>
  )
}

export function Console(props: ConsoleProps) {
  const {
    page, onPage, chatOpen, setChatOpen, sidecarLive, stats, installedDocs,
  } = props
  const [locked, setLocked] = useState(false)
  const [fullScreen, setFullScreen] = useState(false)
  const focus = page === "docs" && locked
  const hint = props.currentDocTitle || props.activeDocSlug || "the page you have open"
  const chatClass = focus
    ? "relative flex h-[42vh] min-h-0 w-full shrink-0 flex-col border-t border-white/10 bg-[#10141c] lg:h-full lg:w-[min(380px,36vw)] lg:border-l lg:border-t-0"
    : chatOpen && page !== "files" && page !== "ai"
      ? "fixed bottom-4 right-4 z-40 flex h-[min(560px,70vh)] w-[min(400px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#161a22] shadow-xl"
      : "hidden"
  const ruleNote = !props.rule
    ? "Waiting for the sidecar."
    : props.rule.decision?.logic === "pending"
      ? "Cap decision is still your function."
      : props.rule.decision?.result?.allowed
        ? "Your logic says help is inside one third."
        : "Your logic says the cap is used up."

  const theme = props.theme
  const setTheme = props.setTheme
  const [hackclubModal, setHackclubModal] = useState(false)
  const [hackclubConfig, setHackclubConfig] = useState<{
    connected: boolean
    username: string
    slack_id: string
    profile: any
  }>({ connected: false, username: "", slack_id: "", profile: {} })

  const [cloudThemeModal, setCloudThemeModal] = useState(false)
  const [customThemeJson, setCustomThemeJson] = useState("")

  const applyCustomTheme = (themeObj: Record<string, string>) => {
    const root = document.documentElement
    const mapping: Record<string, string> = {
      accent: "--accent",
      accentHover: "--accent-hover",
      accentGlow: "--accent-glow",
      bg: "--bg",
      bgSurface: "--bg-surface",
      bgCard: "--bg-card",
      border: "--border",
      bgGradient: "--bg-gradient",
      badgeBg: "--badge-bg",
      badgeText: "--badge-text",
      text: "--text",
      textBright: "--text-bright",
      textMuted: "--text-muted",
    }
    for (const [k, v] of Object.entries(themeObj)) {
      if (typeof v === "string") {
        const varName = mapping[k] || (k.startsWith("--") ? k : `--${k}`)
        root.style.setProperty(varName, v)
      }
    }
  }

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme)
    localStorage.setItem("rot_theme", theme)
    // Check for cached or pushed cloud theme
    const savedCustom = localStorage.getItem("rule_of_thumb_custom_theme")
    if (savedCustom) {
      try { applyCustomTheme(JSON.parse(savedCustom)) } catch {}
    }
  }, [theme])

  useEffect(() => {
    void callBackend("hackclub_get_config").then((res) => {
      if (res && !res.error && res.connected) {
        setHackclubConfig(res)
      }
    })
    void callBackend("cloud_theme_get").then((res) => {
      if (res && res.active && res.theme) {
        applyCustomTheme(res.theme)
      }
    })
    const remoteUrl = localStorage.getItem("rot_theme_server_url")?.trim()
    if (remoteUrl) {
      void fetch(remoteUrl)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && typeof data === "object") {
            const payload = data.theme && typeof data.theme === "object" ? data.theme : data
            if (payload.id && THEMES.some((t) => t.id === payload.id)) {
              setTheme(payload.id as ThemeId)
            }
            applyCustomTheme(payload)
            localStorage.setItem("rule_of_thumb_custom_theme", JSON.stringify(payload))
            void callBackend("cloud_theme_set", {
              theme_id: String(payload.id || "remote_theme"),
              name: String(payload.name || "Remote Theme"),
              theme_data: payload,
            })
          }
        })
        .catch(() => {})
    }
  }, [])

  const auto = useAutoCoding()
  const pages = NAV.flatMap((group) => group.items)
  const toggleFull = async () => {
    const next = !fullScreen
    setFullScreen(next)
    if (document.fullscreenElement && !next) await document.exitFullscreen()
    else if (next && !document.fullscreenElement) await document.documentElement.requestFullscreen().catch(() => {})
    if (hasTauri) {
      void window.__TAURI__?.core?.invoke("plugin:window|set_fullscreen", { fullscreen: next })
    }
  }

  return (
    <div
      className="relative h-screen overflow-hidden text-[#d4d4d4] transition-colors duration-300"
      style={{ background: "var(--bg-gradient)" }}
    >
      {theme === "christmas" && <div className="xmas-snow" aria-hidden="true" />}
      <div className="relative z-10 flex h-full flex-col">
        <div
          data-tauri-drag-region
          onMouseDown={(e) => {
            if (e.button === 0 && !(e.target as HTMLElement).closest("button") && !(e.target as HTMLElement).closest("select")) {
              void windowStartDrag()
            }
          }}
          onDoubleClick={(e) => {
            if (!(e.target as HTMLElement).closest("button") && !(e.target as HTMLElement).closest("select")) {
              void windowToggleMaximize()
            }
          }}
          className="flex h-9 shrink-0 select-none items-center justify-between px-3 text-[11px] text-white/50"
        >
          <div data-tauri-drag-region className="flex items-center gap-2">
            <span data-tauri-drag-region className="font-semibold text-white/90">{props.project?.name || "The Rule of Thumb"}</span>
          </div>

          <div data-tauri-drag-region className="flex items-center gap-2">
            {props.sidecarLive ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#10b981]/15 px-2 py-0.5 text-[10px] text-[#34d399]">
                Engine ready
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-300">
                Engine offline
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {props.project && (
              <>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-mono ${
                  (props.rule?.decision?.result?.allowed ?? true)
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-amber-500/20 text-amber-300"
                }`}>
                  AI {props.rule?.decision?.result?.percent ?? 0}% / 30%
                </span>
                <button type="button" onClick={() => onPage("tracker")} className={`rounded-full border px-2.5 py-1 text-[11px] ${page === "tracker" ? "border-[var(--accent,#ec3750)] bg-[var(--accent,#ec3750)] text-white" : "border-white/10 bg-white/5 text-white/80 hover:bg-white/10"}`}>Time</button>
                <button type="button" onClick={() => onPage("errors")} className={`rounded-full border px-2.5 py-1 text-[11px] ${page === "errors" ? "border-[var(--accent,#ec3750)] bg-[var(--accent,#ec3750)] text-white" : "border-white/10 bg-white/5 text-white/80 hover:bg-white/10"}`}>Errors</button>
              </>
            )}
            <button type="button" onClick={() => onPage("settings")} className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] text-white/80 hover:bg-white/10">Settings</button>

            <div className={`flex items-center gap-0.5 ${hasTauri ? "" : "invisible"}`}>
              <button
                type="button"
                className="rounded px-2.5 py-1 text-xs text-white/60 hover:bg-white/10 hover:text-white transition-colors"
                title="Minimize Window"
                onClick={() => { void windowMinimize() }}
              >
                −
              </button>
              <button
                type="button"
                className="rounded px-2.5 py-1 text-xs text-white/60 hover:bg-white/10 hover:text-white transition-colors"
                title="Maximize / Restore"
                onClick={() => { void windowToggleMaximize() }}
              >
                □
              </button>
              <button
                type="button"
                className="rounded px-2.5 py-1 text-xs text-white/60 hover:bg-[#ec3750] hover:text-white transition-colors"
                title="Close App"
                onClick={() => { void windowClose() }}
              >
                ×
              </button>
            </div>
          </div>
        </div>
        <header className={`z-30 flex justify-center px-3 ${focus ? "hidden" : ""}`}>
          <nav className="flex max-w-full items-center gap-1 overflow-x-auto rounded-full bg-[#161a22] px-1.5 py-1.5">
            {(props.project ? [
              { id: "mission" as PageId, label: "Mission", icon: LayoutDashboard },
              { id: "files" as PageId, label: "Code & AI", icon: FolderTree },
              { id: "docs" as PageId, label: "Docs", icon: BookOpen },
            ] : pages).map((item) => (
              <button
                key={item.id}
                onClick={() => onPage(item.id)}
                className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium ${
                  page === item.id || (item.id === "files" && page === "ai") ? "bg-[var(--accent,#ec3750)] text-white" : "text-white/75 hover:bg-white/10 hover:text-white"
                }`}
              >
                {item.label}
              </button>
            ))}
            {props.project && (
              <button onClick={() => { props.chooseProject(null); onPage("dashboard") }} className="rounded-full px-3 py-1.5 text-xs text-white/70 hover:bg-white/10">Close project</button>
            )}
          </nav>
        </header>

        {focus && (
          <div className="flex items-center gap-2 px-3 py-2">
            <button onClick={() => setLocked(false)} className="rounded-full bg-white/10 px-3 py-1 text-xs text-white">Exit lock</button>
            <button onClick={() => { void toggleFull() }} className="rounded-full bg-[#8eb7ff] px-3 py-1 text-xs text-black">{fullScreen ? "Window" : "Full screen"}</button>
            <span className="text-xs text-white/50">{props.project?.name || "No project"} · {props.activeDocSlug || "pick a language"}</span>
          </div>
        )}
        <div className={`flex min-h-0 flex-1 flex-col lg:flex-row ${focus ? "" : "px-2 pb-2 pt-2 md:px-3"}`}>
          <div className={`min-h-0 min-w-0 flex-1 ${page === "docs" || page === "files" || page === "ai" ? "overflow-hidden" : "overflow-y-auto"}`}>
              {page === "mission" && <MissionView {...props} ruleNote={ruleNote} hackclubConfig={hackclubConfig} onConnectHackclub={() => setHackclubModal(true)} />}
              {page === "docs" && <Docs {...props} locked={focus} onLock={() => setLocked(true)} onAsk={() => setChatOpen(!chatOpen)} />}
              {page === "dashboard" && <Overview {...props} ruleNote={ruleNote} onOpenProject={(item) => { props.chooseProject(item); onPage("mission") }} />}
              {page === "tracker" && <Tracker {...props} autoSeconds={auto.seconds} codingNow={auto.coding} />}
              {(page === "files" || page === "ai") && <Workspace {...props} />}
              {page === "errors" && <Errors {...props} onAsk={() => onPage("files")} />}
              {page === "settings" && <SettingsPage {...props} theme={theme} setTheme={setTheme} hackclubConfig={hackclubConfig} onConnectHackclub={() => setHackclubModal(true)} onOpenCloudTheme={() => setCloudThemeModal(true)} onApplyRemoteTheme={applyCustomTheme} />}
          </div>
          {!focus && page === "errors" && <ErrorDock {...props} />}
          <div className={chatClass}>
            <VercelV0Chat
              hint={focus ? `${props.activeDocSlug || "docs"} in ${props.project?.name || "this project"}` : props.project?.name || hint}
              projectName={props.project?.name || ""}
              folder={props.project?.folder || ""}
              docSlug={props.activeDocSlug}
              docPath={props.currentDocTitle}
              onNavigate={page === "ai" ? onPage : undefined}
              onActions={props.applyAiActions}
              variant={page === "ai" || focus ? "screen" : "ask"}
              onClose={() => setChatOpen(false)}
            />
          </div>
        </div>

        {/* Legacy Hack Club identity settings */}
        {hackclubModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4">
            <div className="w-full max-w-md rounded-3xl border border-[var(--border,rgba(255,255,255,0.15))] bg-[var(--bg-card,#1a1f2c)] p-6 shadow-2xl text-[var(--text,#d4d4d8)] animate-in fade-in duration-200">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Flame className="w-5 h-5 text-[var(--accent,#ec3750)]" />
                  <h3 className="text-base font-bold text-white">Connect to Hack Club</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setHackclubModal(false)}
                  className="rounded-full px-2 py-0.5 text-xs text-white/50 hover:bg-white/10 hover:text-white transition-colors"
                >
                  ✕
                </button>
              </div>

              <p className="text-xs text-white/70 leading-relaxed mb-4">
                Connect your Hack Club identity to fetch your Scrapbook streak, project scraps, and verify Phantom Grant coding progress.
              </p>

              {hackclubConfig.connected && hackclubConfig.username ? (
                <div className="mb-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 flex items-center gap-3">
                  {hackclubConfig.profile?.avatar ? (
                    <img src={hackclubConfig.profile.avatar} className="w-10 h-10 rounded-full border border-white/20 object-cover" alt="" />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-[var(--accent,#ec3750)] flex items-center justify-center font-bold text-white">
                      {hackclubConfig.username.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-white">@{hackclubConfig.username}</div>
                    <div className="text-[11px] text-emerald-400">
                      Streak: {hackclubConfig.profile?.streak_count || 0} days · {hackclubConfig.profile?.posts_count || 0} scraps
                    </div>
                    <div className="text-[10px] text-white/50 mt-0.5">
                      {hackclubConfig.profile?.hours_logged != null
                        ? `Hackatime: ${hackclubConfig.profile.hours_logged}h public`
                        : "Hackatime public stats are off or unavailable"}
                    </div>
                  </div>
                </div>
              ) : null}

              <form
                onSubmit={async (e) => {
                  e.preventDefault()
                  const form = e.currentTarget
                  const username = (form.elements.namedItem("hc_user") as HTMLInputElement).value
                  const slackId = (form.elements.namedItem("hc_slack") as HTMLInputElement).value
                  const res = await callBackend("hackclub_connect", { username, slack_id: slackId })
                  if (res && res.connected) {
                    setHackclubConfig({
                      connected: true,
                      username: res.username,
                      slack_id: slackId,
                      profile: res.profile,
                    })
                    setHackclubModal(false)
                  }
                }}
                className="space-y-3"
              >
                <div>
                  <label className="block text-[11px] font-medium text-white/70 mb-1">Scrapbook Username / Handle</label>
                  <input
                    name="hc_user"
                    defaultValue={hackclubConfig.username}
                    placeholder="e.g. youri or orpheus"
                    className="w-full rounded-xl border border-[var(--border,rgba(255,255,255,0.1))] bg-[var(--bg-surface,#141822)] px-3 py-2 text-xs text-white outline-none focus:border-[var(--accent,#ec3750)]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-white/70 mb-1">Slack Member ID (Optional)</label>
                  <input
                    name="hc_slack"
                    defaultValue={hackclubConfig.slack_id}
                    placeholder="e.g. U0123456789"
                    className="w-full rounded-xl border border-[var(--border,rgba(255,255,255,0.1))] bg-[var(--bg-surface,#141822)] px-3 py-2 text-xs text-white outline-none focus:border-[var(--accent,#ec3750)]"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setHackclubModal(false)}
                    className="rounded-full px-4 py-1.5 text-xs text-white/60 hover:bg-white/10 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-full bg-[var(--accent,#ec3750)] hover:opacity-90 px-4 py-1.5 text-xs font-semibold text-white transition-opacity shadow-md"
                  >
                    {hackclubConfig.connected ? "Re-sync Details" : "Connect & Fetch Details"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Cloud Theme Push / Import Modal */}
        {cloudThemeModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4">
            <div className="w-full max-w-lg rounded-3xl border border-[var(--border,rgba(255,255,255,0.15))] bg-[var(--bg-card,#1a1f2c)] p-6 shadow-2xl text-[var(--text,#d4d4d8)] animate-in fade-in duration-200">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Cloud className="w-5 h-5 text-[var(--accent,#ec3750)]" />
                  <h3 className="text-base font-bold text-white">Push & Import Cloud Theme</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCloudThemeModal(false)}
                  className="rounded-full px-2 py-0.5 text-xs text-white/50 hover:bg-white/10 hover:text-white transition-colors"
                >
                  ✕
                </button>
              </div>

              <p className="text-xs text-white/70 leading-relaxed mb-3">
                Push a theme from the cloud or paste a JSON theme schema. It updates CSS variables across 100% of components immediately without rebuilding the application.
              </p>

              <form
                onSubmit={async (e) => {
                  e.preventDefault()
                  try {
                    const parsed = JSON.parse(customThemeJson)
                    applyCustomTheme(parsed)
                    localStorage.setItem("rule_of_thumb_custom_theme", JSON.stringify(parsed))
                    await callBackend("cloud_theme_set", {
                      theme_id: "custom_cloud",
                      name: parsed.name || "Cloud Custom",
                      theme_data: parsed,
                    })
                    setCloudThemeModal(false)
                  } catch (err) {
                    alert("Invalid JSON format: " + String(err))
                  }
                }}
                className="space-y-3"
              >
                <textarea
                  value={customThemeJson}
                  onChange={(e) => setCustomThemeJson(e.target.value)}
                  placeholder={`{\n  "name": "Hack Club Nebula",\n  "accent": "#ec3750",\n  "bg": "#0d0f14",\n  "bgSurface": "#141822",\n  "bgCard": "#1a1f2c",\n  "border": "rgba(236, 55, 80, 0.25)",\n  "bgGradient": "radial-gradient(circle at 50% 0%, #3d0c18 0%, #10131a 50%, #08090d 100%)",\n  "text": "#d4d4d8"\n}`}
                  rows={8}
                  className="w-full rounded-2xl border border-[var(--border,rgba(255,255,255,0.1))] bg-[var(--bg-surface,#141822)] p-3 font-mono text-xs text-white outline-none focus:border-[var(--accent,#ec3750)]"
                  required
                />

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const sample = {
                        name: "Hack Club Crimson Nebula",
                        accent: "#ec3750",
                        accentHover: "#ff4760",
                        accentGlow: "rgba(236, 55, 80, 0.35)",
                        bg: "#0d0f14",
                        bgSurface: "#141822",
                        bgCard: "#1a1f2c",
                        border: "rgba(236, 55, 80, 0.25)",
                        bgGradient: "radial-gradient(circle at 50% 0%, #4a0d1e 0%, #12141c 50%, #08090d 100%)",
                        text: "#d4d4d8",
                        textBright: "#ffffff"
                      }
                      setCustomThemeJson(JSON.stringify(sample, null, 2))
                    }}
                    className="text-[11px] text-[var(--accent,#ec3750)] hover:underline"
                  >
                    Insert Sample Theme
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCloudThemeModal(false)}
                      className="rounded-full px-4 py-1.5 text-xs text-white/60 hover:bg-white/10 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-full bg-[var(--accent,#ec3750)] hover:opacity-90 px-4 py-1.5 text-xs font-semibold text-white transition-opacity shadow-md"
                    >
                      Apply Cloud Theme
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function Card({ title, value, detail }: { title: string; value: string; detail: string }) {
  return (
    <div className="rounded-lg border border-[#262626] bg-[#121214] p-4">
      <div className="text-xs text-[#71717a]">{title}</div>
      <div className="mt-2 text-2xl font-mono text-white">{value}</div>
      <p className="mt-2 text-xs leading-relaxed text-[#a1a1aa]">{detail}</p>
    </div>
  )
}

type HackSlice = { name?: string; total_seconds?: number; percent?: number; text?: string }

function ProjectGate({ projects, onCreate, onOpen }: { projects: any[]; onCreate: (name: string, tags: string) => Promise<any>; onOpen: (project: any) => void }) {
  const [name, setName] = useState("")
  const [tags, setTags] = useState("python")
  const [note, setNote] = useState("")
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col justify-center px-6">
      <p className="text-sm text-[#8eb7ff]">Hack Club</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight text-white">Start a project</h1>
      <p className="mt-3 text-sm leading-6 text-white/60">The mentor opens after a project exists. The workspace and its git status follow that folder.</p>
      <form className="mt-6 space-y-3" onSubmit={(event) => {
        event.preventDefault()
        if (!name.trim()) return
        void onCreate(name.trim(), tags).then((res) => setNote(res?.error ? String(res.error) : ""))
      }}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Project name" className="w-full rounded-full border border-white/15 bg-white/10 px-4 py-3 text-sm text-white outline-none" />
        <select value={tags} onChange={(event) => setTags(event.target.value)} className="w-full rounded-full border border-white/15 bg-black/30 px-4 py-3 text-sm text-white outline-none">
          {["python", "javascript", "typescript", "rust", "sqlite", "html", "css", "react"].map((lang) => (
            <option key={lang} value={lang}>{lang}</option>
          ))}
        </select>
        <button className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm text-white">Create project</button>
      </form>
      {note && <p className="mt-3 text-xs text-[var(--accent)]">{note}</p>}
      <div className="mt-8 space-y-2">
        {projects.map((item) => (
          <button key={item.id} onClick={() => onOpen(item)} className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-left text-sm text-white">
            <span>{item.name}</span>
            <span className="text-xs text-white/40">{item.folder}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function Overview(props: ConsoleProps & { ruleNote: string; onOpenProject: (project: any) => void }) {
  const [draft, setDraft] = useState("")
  const [note, setNote] = useState("")
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-2 pb-12 pt-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-white">Projects</h1>
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={(event) => {
        event.preventDefault()
        if (!draft.trim()) return
        void props.createProject(draft.trim(), "").then((res) => {
          setNote(res?.error ? String(res.error) : "")
          if (!res?.error) setDraft("")
        })
      }}>
        <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="New project" className="min-w-52 flex-1 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm text-white outline-none" />
        <button className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm text-white">Create</button>
      </form>
      {note && <p className="text-xs text-white/50">{note}</p>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {props.projects.map((item) => <button key={item.id} onClick={() => props.onOpenProject(item)} className="rounded-2xl border border-white/10 bg-white/5 p-4 text-left hover:border-[var(--accent)]"><div className="font-medium text-white">{item.name}</div><div className="mt-1 truncate text-xs text-white/45">{item.folder}</div><div className="mt-4 text-xs text-[var(--accent)]">Open mission</div></button>)}
        {props.projects.length === 0 && <p className="rounded-2xl border border-dashed border-white/20 p-4 text-sm text-white/50">Create a project, then the Mission tab opens to align your roadmap.</p>}
      </div>

      {/* Offline Practice Projects to Learn Coding */}
      <section className="space-y-3 pt-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Learn &amp; Practice Offline</h2>
          <p className="text-xs text-white/55">Pick a starter project to practice coding without internet—includes starter code, roadmap steps, AI_DECLARATION.md, and matching docs.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {(props.practiceTemplates || []).map((tpl: any) => (
            <div key={tpl.id} className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#141822] p-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white">{tpl.title}</span>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-white/75">{tpl.difficulty}</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-white/60">{tpl.summary}</p>
              </div>
              <div className="mt-4 flex items-center justify-between">
                <span className="font-mono text-[10px] text-[#9ec5ff]">{tpl.doc_slug}</span>
                <button
                  type="button"
                  onClick={() => { if (props.startPracticeProject) void props.startPracticeProject(tpl.id) }}
                  className="rounded-full bg-[var(--accent,#ec3750)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90"
                >
                  Start Offline Practice
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function MissionView(props: ConsoleProps & { ruleNote: string; hackclubConfig?: any; onConnectHackclub?: () => void }) {
  const [ideaInput, setIdeaInput] = useState("")
  const [busy, setBusy] = useState(false)
  const [auditing, setAuditing] = useState(false)
  const [hcCheck, setHcCheck] = useState<any>(null)
  const mission = props.mission || {}
  const alignment: Array<{ role: string; text: string }> = Array.isArray(mission.alignment) ? mission.alignment : []
  const roadmap: Array<{ phase: string; title: string; status: string; tasks?: string[] }> = Array.isArray(mission.roadmap) ? mission.roadmap : []
  const mindmap: Array<{ path: string; purpose: string; status: string }> = Array.isArray(mission.mindmap) ? mission.mindmap : []
  const aiPercent = Number(props.rule?.decision?.result?.percent ?? 0)
  const allowed = props.rule?.decision?.result?.allowed ?? true

  const refreshHcCheck = () => {
    if (!props.project?.folder) return
    void callBackend("project_hackclub_check", { folder: props.project.folder }).then((res) => {
      if (res && !res.error) setHcCheck(res)
    })
  }

  useEffect(() => {
    refreshHcCheck()
  }, [props.project?.folder, props.hackclubConfig?.connected, props.rule?.ai_count])

  const submitAlign = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ideaInput.trim() || !props.alignMission) return
    const text = ideaInput.trim()
    setIdeaInput("")
    setBusy(true)
    await props.alignMission(text)
    setBusy(false)
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-2 pb-12 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-white/10 bg-[#141822] p-5">
        <div>
          <div className="text-xs text-white/50">MISSION CONTROL · {props.project?.name || "Project"}</div>
          <h1 className="mt-1 text-2xl font-semibold text-white">
            {mission.aligned ? "Roadmap Aligned & Live" : "Align Your Project Idea"}
          </h1>
          <p className="mt-1 text-xs text-white/60">
            {mission.audit_summary || "Audits run automatically on project open/close, or click Audit Now."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={auditing}
            onClick={() => {
              if (!props.auditMission) return
              setAuditing(true)
              void props.auditMission().finally(() => setAuditing(false))
            }}
            className="rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs text-white hover:bg-white/10 disabled:opacity-50"
          >
            {auditing ? "Auditing..." : "Audit Progress"}
          </button>
          <button
            type="button"
            onClick={() => props.onPage("docs")}
            className="rounded-full bg-[var(--accent,#ec3750)] px-4 py-2 text-xs font-medium text-white hover:opacity-90"
          >
            Open Docs
          </button>
        </div>
      </div>

      {/* 30% Hack Club AI Usage Monitor */}
      <div className="rounded-3xl border border-white/10 bg-white/5 p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-white">Hack Club 30% AI Usage Cap</span>
          <span className={`font-mono ${allowed ? "text-emerald-400" : "text-amber-300"}`}>
            {aiPercent}% / 30% {allowed ? "· Guidance Active" : "· Docs-Only Guide Mode"}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
          <div
            className={`h-full rounded-full transition-all ${allowed ? "bg-emerald-500" : "bg-amber-400"}`}
            style={{ width: `${Math.min(100, (aiPercent / 30) * 100)}%` }}
          />
        </div>
        <p className="mt-2 text-[11px] text-white/55">
          {props.ruleNote} · Provider: <span className="font-mono text-white/80">{props.aiProviders?.primary || "detecting..."}</span>
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Left: Alignment & Mission AI Chat */}
        <section className="flex flex-col rounded-3xl border border-white/10 bg-[#141822] p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Mission Alignment Chat</h2>
            <span className={`rounded-full px-2.5 py-0.5 text-[10px] ${mission.aligned ? "bg-emerald-500/15 text-emerald-300" : "bg-white/10 text-white/60"}`}>
              {mission.aligned ? "100% Aligned" : "Interviewing"}
            </span>
          </div>
          <div className="mt-3 max-h-72 flex-1 space-y-2.5 overflow-y-auto pr-1">
            {alignment.length === 0 && (
              <p className="text-xs leading-relaxed text-white/50">
                Describe what you want to build. Your local CLI (`agy` / `claude`) or backup Gemini will ask targeted questions until aligned, then generate your Roadmap and File Mind Map.
              </p>
            )}
            {alignment.map((msg, idx) => (
              <div key={idx} className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${msg.role === "user" ? "ml-8 bg-[var(--accent,#ec3750)]/20 text-white" : "mr-6 bg-white/5 text-white/85"}`}>
                <div className="mb-1 text-[10px] font-mono uppercase text-white/40">{msg.role === "user" ? "You" : "Architect"}</div>
                <div className="whitespace-pre-wrap">{msg.text}</div>
              </div>
            ))}
          </div>
          <form onSubmit={submitAlign} className="mt-3 flex gap-2">
            <input
              value={ideaInput}
              onChange={(e) => setIdeaInput(e.target.value)}
              placeholder={mission.aligned ? "Ask for today's tasks or refine the plan..." : "Describe your project idea..."}
              className="flex-1 rounded-full border border-white/15 bg-black/30 px-4 py-2 text-xs text-white outline-none focus:border-[var(--accent,#ec3750)]"
            />
            <button disabled={busy} className="rounded-full bg-[var(--accent,#ec3750)] px-4 py-2 text-xs font-medium text-white disabled:opacity-50">
              {busy ? "Thinking..." : "Send"}
            </button>
          </form>
        </section>

        {/* Right: Roadmap Timeline */}
        <section className="rounded-3xl border border-white/10 bg-[#141822] p-5">
          <h2 className="text-sm font-semibold text-white">Roadmap Timeline</h2>
          <div className="mt-3 max-h-80 space-y-3 overflow-y-auto pr-1">
            {roadmap.length === 0 && <p className="text-xs text-white/45">Complete alignment on the left to generate your phase-by-phase roadmap.</p>}
            {roadmap.map((item, idx) => (
              <div key={idx} className="rounded-2xl border border-white/10 bg-white/5 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">{item.phase}: {item.title}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-mono ${
                    item.status === "done" ? "bg-emerald-500/20 text-emerald-300" : item.status === "in_progress" ? "bg-[var(--accent,#ec3750)]/20 text-white" : "bg-white/10 text-white/50"
                  }`}>{item.status}</span>
                </div>
                {Array.isArray(item.tasks) && item.tasks.length > 0 && (
                  <ul className="mt-2 space-y-1 text-[11px] text-white/70">
                    {item.tasks.map((t, ti) => <li key={ti}>• {t}</li>)}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* File Mind Map & Daily Tasks */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-3xl border border-white/10 bg-white/5 p-5">
          <h2 className="text-sm font-semibold text-white">File Mind Map</h2>
          <div className="mt-3 space-y-2">
            {mindmap.length === 0 && <p className="text-xs text-white/45">No file map generated yet.</p>}
            {mindmap.map((node, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-mono text-white">{node.path}</div>
                  <div className="truncate text-[11px] text-white/55">{node.purpose}</div>
                </div>
                <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-mono text-white/75">{node.status}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-3xl border border-white/10 bg-white/5 p-5">
          <h2 className="text-sm font-semibold text-white">Daily Tasks</h2>
          <div className="mt-3 space-y-2">
            {props.tasks.length === 0 && <p className="text-xs text-white/45">No tasks yet. Ask Mission or Docs AI to assign today's work.</p>}
            {props.tasks.slice(0, 8).map((task) => (
              <div key={task.id} className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-xs">
                <span className={task.status === "done" ? "line-through text-white/40" : "text-white"}>{task.title}</span>
                <button
                  type="button"
                  onClick={() => props.markTask(task.id, task.status === "done" ? "open" : "done")}
                  className="shrink-0 rounded-full border border-white/15 px-2.5 py-0.5 text-[10px] text-white/80 hover:bg-white/10"
                >
                  {task.status === "done" ? "Reopen" : "Done"}
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Hack Club Phantom Setup & Project Monitor */}
      <section className="rounded-3xl border border-white/10 bg-[#141822] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Hack Club Setup &amp; Project Monitor</h2>
            <p className="mt-0.5 text-xs text-white/55">
              {props.hackclubConfig?.connected
                ? `Connected as @${props.hackclubConfig.username} · Streak: ${props.hackclubConfig.profile?.streak_count || 0}d`
                : "Connect your Hack Club Scrapbook account to track streaks & Phantom readiness."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refreshHcCheck}
              className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white hover:bg-white/10"
            >
              Refresh Check
            </button>
            <button
              type="button"
              onClick={props.onConnectHackclub}
              className="rounded-full bg-[var(--accent,#ec3750)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90"
            >
              {props.hackclubConfig?.connected ? "Re-sync Hack Club" : "Connect Hack Club"}
            </button>
          </div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(hcCheck?.checks || []).map((c: any) => (
            <div key={c.id} className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2.5 text-xs">
              <div className={`font-medium ${c.ok ? "text-emerald-300" : "text-amber-300"}`}>
                {c.ok ? "✓" : "○"} {c.label}
              </div>
              {!c.ok && <div className="mt-1 text-[11px] text-white/50">{c.hint}</div>}
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function SettingsPage(props: ConsoleProps & {
  theme: ThemeId
  setTheme: (theme: ThemeId) => void
  hackclubConfig?: any
  onConnectHackclub?: () => void
  onOpenCloudTheme?: () => void
  onApplyRemoteTheme?: (themeObj: Record<string, string>) => void
}) {
  const [username, setUsername] = useState(() => localStorage.getItem("hackatime_user") || "")
  const [apiKey, setApiKey] = useState(() => localStorage.getItem("hackatime_api_key") || "")
  const [profile, setProfile] = useState(() => localStorage.getItem("profile_name") || "")
  const [message, setMessage] = useState("")
  const [localModel, setLocalModel] = useState(() => localStorage.getItem("local_llm_model") || "")
  const [themeServerUrl, setThemeServerUrl] = useState(() => localStorage.getItem("rot_theme_server_url") || "")
  const [themeStatus, setThemeStatus] = useState("")
  const save = () => {
    localStorage.setItem("hackatime_user", username.trim())
    localStorage.setItem("hackatime_api_key", apiKey.trim())
    localStorage.setItem("profile_name", profile.trim())
    localStorage.setItem("local_llm_model", localModel.trim())
    localStorage.setItem("rot_theme_server_url", themeServerUrl.trim())
    setMessage("Settings saved on this device.")
  }
  const syncRemoteTheme = async () => {
    const url = themeServerUrl.trim()
    if (!url) {
      setThemeStatus("Enter a theme JSON endpoint URL first.")
      return
    }
    localStorage.setItem("rot_theme_server_url", url)
    setThemeStatus("Syncing theme from server…")
    try {
      const res = await fetch(url)
      if (!res.ok) {
        setThemeStatus(`Server returned HTTP ${res.status}`)
        return
      }
      const data = await res.json()
      const payload = data.theme && typeof data.theme === "object" ? data.theme : data
      if (payload.id && THEMES.some((t) => t.id === payload.id)) {
        props.setTheme(payload.id as ThemeId)
      }
      props.onApplyRemoteTheme?.(payload)
      localStorage.setItem("rule_of_thumb_custom_theme", JSON.stringify(payload))
      await callBackend("cloud_theme_set", {
        theme_id: String(payload.id || "remote_theme"),
        name: String(payload.name || "Remote Theme"),
        theme_data: payload,
      })
      setThemeStatus(`Synced: ${payload.name || payload.id || "Remote Theme"}`)
    } catch (e: any) {
      setThemeStatus(`Could not reach theme server: ${String(e?.message || e)}`)
    }
  }
  return <div className="mx-auto max-w-3xl space-y-5 pb-10">
    <div><h1 className="text-2xl font-semibold text-white">Settings</h1><p className="mt-1 text-sm text-white/50">Your profile, Hackatime connection, local AI CLI / LLM, and appearance.</p></div>
    <section className="space-y-3 rounded-3xl border border-white/10 bg-white/5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-medium text-white">Hack Club Account</h2>
          <p className="text-xs text-white/55">
            {props.hackclubConfig?.connected
              ? `Connected as @${props.hackclubConfig.username}`
              : "Link your Scrapbook handle & Slack ID to monitor your projects and streaks."}
          </p>
        </div>
        <button
          type="button"
          onClick={props.onConnectHackclub}
          className="rounded-full bg-[var(--accent,#ec3750)] px-4 py-1.5 text-xs font-medium text-white hover:opacity-90"
        >
          {props.hackclubConfig?.connected ? "Manage / Re-sync" : "Connect Hack Club"}
        </button>
      </div>
    </section>
    <section className="space-y-2 rounded-3xl border border-white/10 bg-white/5 p-5">
      <h2 className="font-medium text-white">Detected Local AI Providers</h2>
      <div className="flex flex-wrap gap-2 text-xs font-mono">
        <span className={`rounded-full px-3 py-1 ${props.aiProviders?.agy ? "bg-emerald-500/20 text-emerald-300" : "bg-white/10 text-white/45"}`}>agy CLI: {props.aiProviders?.agy ? "Ready" : "Not found"}</span>
        <span className={`rounded-full px-3 py-1 ${props.aiProviders?.claude ? "bg-emerald-500/20 text-emerald-300" : "bg-white/10 text-white/45"}`}>claude CLI: {props.aiProviders?.claude ? "Ready" : "Not found"}</span>
        <span className={`rounded-full px-3 py-1 ${props.aiProviders?.ollama ? "bg-emerald-500/20 text-emerald-300" : "bg-white/10 text-white/45"}`}>Ollama: {props.aiProviders?.ollama ? "Running" : "Offline"}</span>
      </div>
      <label className="block pt-2 text-xs text-white/55">Optional Local LLM Model (Ollama)
        <input value={localModel} onChange={(e) => setLocalModel(e.target.value)} placeholder="e.g. llama3.2 or qwen2.5-coder" className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 font-mono text-sm text-white" />
      </label>
    </section>
    <section className="space-y-3 rounded-3xl border border-white/10 bg-white/5 p-5"><h2 className="font-medium text-white">Profile</h2><label className="block text-xs text-white/55">Display name<input value={profile} onChange={e => setProfile(e.target.value)} placeholder="Your name" className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white" /></label><label className="block text-xs text-white/55">Hackatime username<input value={username} onChange={e => setUsername(e.target.value)} placeholder="Your Hackatime username" className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white" /></label></section>
    <section className="space-y-3 rounded-3xl border border-white/10 bg-white/5 p-5"><h2 className="font-medium text-white">Hackatime time tracking</h2><p className="text-xs leading-relaxed text-white/55">A username can read public stats, but sending coding time requires your Hackatime API key. Heartbeats send file name, language, project, and activity time only. Your source code stays on this device.</p><label className="block text-xs text-white/55">API key<input type="password" value={apiKey} onChange={e => setApiKey(e.target.value)} autoComplete="new-password" placeholder="Paste your Hackatime API key" className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 font-mono text-sm text-white" /></label><a className="text-xs text-[var(--accent)] underline" href="https://hackatime.hackclub.com/" target="_blank" rel="noreferrer">Find your API key in Hackatime</a></section>
    <section className="space-y-3 rounded-3xl border border-white/10 bg-[#141820] p-5"><h2 className="font-medium text-white">Gemini</h2><p className="text-xs leading-relaxed text-white/55">Assist and file notes work on this machine with no key. Paste a Gemini key and, when you are online, Gemini writes the same notes. It does not change your files. The key stays on this device.</p><label className="block text-xs text-white/55">Gemini API key<input type="password" defaultValue={localStorage.getItem("ai_token") || ""} onBlur={(event) => localStorage.setItem("ai_token", event.target.value.trim())} autoComplete="new-password" placeholder="Optional" className="mt-1 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 font-mono text-sm text-white" /></label></section>
    <section className="space-y-3 rounded-3xl border border-white/10 bg-[#141820] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium text-white">Appearance &amp; Wireless Theme Sync</h2>
        <button type="button" onClick={props.onOpenCloudTheme} className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-white hover:bg-white/10">Import JSON Theme</button>
      </div>
      <select value={props.theme} onChange={e => {
        localStorage.removeItem("rule_of_thumb_custom_theme")
        props.setTheme(e.target.value as ThemeId)
      }} className="rounded-xl border border-white/10 bg-[var(--bg-surface)] px-3 py-2 text-sm text-white">
        {THEMES.map(t => <option key={t.id} value={t.id}>{t.icon} {t.name}</option>)}
      </select>
      <div className="pt-2">
        <label className="block text-xs text-white/55">Remote Theme Server URL (optional — syncs wirelessly on launch)
          <div className="mt-1 flex gap-2">
            <input value={themeServerUrl} onChange={e => setThemeServerUrl(e.target.value)} placeholder="https://your-server.example/theme.json" className="flex-1 rounded-xl border border-white/10 bg-black/20 px-3 py-2 font-mono text-xs text-white" />
            <button type="button" onClick={() => { void syncRemoteTheme() }} className="rounded-xl bg-[var(--accent,#d62839)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90">Sync Theme</button>
          </div>
        </label>
        {themeStatus && <p className="mt-1.5 text-[11px] text-white/60">{themeStatus}</p>}
      </div>
    </section>
    <button onClick={save} className="rounded-full bg-[var(--accent)] px-5 py-2 text-sm font-medium text-white">Save settings</button>{message && <span className="ml-3 text-xs text-white/60">{message}</span>}
  </div>
}

function StatWidget({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-3xl border border-white/10 bg-white/5 p-4">
      <div className="text-xs text-white/45">{label}</div>
      <div className="mt-2 font-mono text-2xl text-white">{value}</div>
      <p className="mt-1 text-xs text-white/50">{detail}</p>
    </div>
  )
}

function BarWidget({ title, rows }: { title: string; rows: HackSlice[] }) {
  const top = rows.slice(0, 6)
  return (
    <div className="rounded-3xl border border-white/10 bg-white/5 p-4">
      <div className="text-sm text-white">{title}</div>
      {top.length === 0 && <p className="mt-3 text-xs text-white/40">Nothing in this section yet.</p>}
      <div className="mt-3 space-y-2">
        {top.map((row) => (
          <div key={row.name}>
            <div className="flex justify-between text-xs text-white/70">
              <span>{row.name}</span>
              <span>{row.text || (row.total_seconds != null ? `${Math.round(row.total_seconds / 60)}m` : "")}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-[#ec3750]" style={{ width: `${Math.min(100, row.percent || 0)}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function useAutoCoding() {
  const [seconds, setSeconds] = useState(0)
  const [coding, setCoding] = useState(false)
  useEffect(() => {
    let last = 0
    let bucket = 0
    const onKey = () => { last = Date.now() }
    window.addEventListener("keydown", onKey)
    const id = window.setInterval(() => {
      const active = document.visibilityState === "visible" && Date.now() - last < 20000 && last > 0
      setCoding(active)
      if (!active) return
      setSeconds((value) => value + 1)
      bucket += 1
      if (bucket >= 60) {
        bucket = 0
        void callBackend("session_record", { durationSeconds: 60, projectName: "Hack Club project" })
      }
    }, 1000)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.clearInterval(id)
    }
  }, [])
  return { seconds, coding }
}

function Tracker(props: ConsoleProps & { autoSeconds: number; codingNow: boolean }) {
  const pct = Math.min(100, (props.stats.hours / 40) * 100)
  const [username, setUsername] = useState(() => localStorage.getItem("hackatime_user") || "")
  const [hack, setHack] = useState<any>(null)
  const [hackNote, setHackNote] = useState("")

  const loadHackatime = async (name: string) => {
    const user = name.trim()
    if (!user) return
    localStorage.setItem("hackatime_user", user)
    setHackNote("Reading Hackatime…")
    try {
      const response = await fetch(
        `https://hackatime.hackclub.com/api/v1/users/${encodeURIComponent(user)}/stats?features=languages,projects`
      )
      if (!response.ok) {
        setHack(null)
        setHackNote(response.status === 403 ? "That user has not turned on public stats." : `Hackatime returned ${response.status}.`)
        return
      }
      const payload = await response.json()
      setHack(payload?.data ?? payload)
      setHackNote("")
    } catch {
      setHackNote("Could not reach Hackatime.")
    }
  }

  useEffect(() => {
    if (username) void loadHackatime(username)
  }, [])

  const seconds = typeof hack?.total_seconds === "number" ? hack.total_seconds : null
  const languages: HackSlice[] = Array.isArray(hack?.languages) ? hack.languages : []
  const hackProjects: HackSlice[] = Array.isArray(hack?.projects) ? hack.projects : []

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-2 pb-12 pt-4">
      <div className="rounded-3xl border border-white/10 bg-[#141822] p-6">
        <div className="text-xs text-white/60">This window</div>
        <div className="mt-2 font-mono text-5xl text-white">{props.formatTimer(props.autoSeconds)}</div>
        <p className="mt-2 text-sm text-white/70">
          {props.codingNow ? "Counting while you type in this window." : "Also logging while VS Code has this project open and a file just changed."}
        </p>
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void loadHackatime(username) }}>
        <input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Hackatime username" className="min-w-64 flex-1 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm text-white outline-none" />
        <button className="rounded-full bg-white/10 px-4 py-2 text-sm text-white">Refresh Hackatime</button>
      </form>
      {hackNote && <p className="text-xs text-white/50">{hackNote}</p>}
      <div className="grid gap-3 md:grid-cols-4">
        <StatWidget label="Hackatime coding time" value={seconds == null ? "—" : `${(seconds / 3600).toFixed(1)}h`} detail={hack?.human_readable_total || "Public total, when the username is set."} />
        <StatWidget label="Daily average" value={hack?.human_readable_daily_average || (hack?.daily_average ? `${Math.round(hack.daily_average / 60)}m` : "—")} detail="From the stats API" />
        <StatWidget label="Streak" value={hack?.streak != null ? String(hack.streak) : "—"} detail="Days, when Hackatime sends it" />
        <StatWidget label="This app" value={`${props.stats.hours.toFixed(2)}h`} detail={`${pct.toFixed(1)}% of 40h · ${props.storedKeys} keys`} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <BarWidget title="Languages" rows={languages} />
        <BarWidget title="Projects" rows={hackProjects} />
      </div>
      <div className="overflow-hidden rounded-3xl border border-white/10">
        <div className="border-b border-white/10 px-4 py-3 text-sm text-white">Latest sessions</div>
        <SessionTable sessions={props.sessions} />
      </div>
    </div>
  )
}

function SessionTable({ sessions }: { sessions: any[] }) {
  return (
    <table className="w-full text-left text-xs">
      <thead className="text-[#71717a] bg-[#101012]">
        <tr>
          <th className="px-3 py-2 font-medium">Start</th>
          <th className="px-3 py-2 font-medium">End</th>
          <th className="px-3 py-2 font-medium">Seconds</th>
          <th className="px-3 py-2 font-medium">Project</th>
        </tr>
      </thead>
      <tbody>
        {sessions.length === 0 && (
          <tr><td colSpan={4} className="px-3 py-6 text-[#71717a]">No sessions in SQLite yet. Stop and log writes the first one.</td></tr>
        )}
        {sessions.map((session) => (
          <tr key={session.id} className="border-t border-[#262626]">
            <td className="px-3 py-2 font-mono">{session.start_time}</td>
            <td className="px-3 py-2 font-mono">{session.end_time}</td>
            <td className="px-3 py-2 font-mono text-white">{session.duration_seconds}</td>
            <td className="px-3 py-2">{session.project_name}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function paintCode(body: string) {
  return body.replace(
    /(#[A-Za-z_]\w*|\b(?:typedef|unsigned|signed|long|int|void|const|struct|else|return|if|for|while)\b|\b[A-Za-z_]\w*\b)/g,
    (token: string) => {
      if (token.startsWith("#")) return `<span class="tok-dir">${token}</span>`
      if (/^(typedef|unsigned|signed|long|int|void|const|struct|else|return|if|for|while)$/.test(token)) {
        return `<span class="tok-key">${token}</span>`
      }
      if (/[A-Z]/.test(token) || token.includes("_")) return `<span class="tok-type">${token}</span>`
      return token
    }
  )
}

function paintDoc(html: string, highlights: string[] = []) {
  let painted = html.split(/(<pre[\s\S]*?<\/pre>)/g).map((part) => {
    if (part.startsWith("<pre")) {
      return part.replace(/<pre([^>]*)>([\s\S]*?)<\/pre>/, (_full, attrs, body) => `<pre${attrs}>${paintCode(body)}</pre>`)
    }
    return part.replace(/>([^<]+)</g, (_full, text: string) => {
      const next = text
        .replace(/\b([A-Za-z_][A-Za-z0-9]*_[A-Za-z0-9_]+)\b/g, '<code class="tok-name">$1</code>')
        .replace(/(^|[^\w])(-?\d{6,})(?![\w])/g, '$1<span class="tok-num">$2</span>')
      return `>${next}<`
    })
  }).join("")

  for (const phrase of highlights) {
    const clean = String(phrase || "").trim()
    if (clean.length < 3 || clean.length > 120) continue
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const re = new RegExp(`(>[^<]*)(${escaped})([^<]*<)`, "gi")
    painted = painted.replace(re, '$1<mark class="ai-highlight">$2</mark>$3')
  }
  return painted
}

function fileFolder(path: string) {
  const parts = path.split(/[/\\]/)
  return parts.length > 1 ? parts[0] : "root"
}

type GitFile = { code: string; path: string }
type GitState = { branch: string; ahead: number; behind: number; remote: string; files: GitFile[]; note: string; diff: string }

function SourceControl({ folder }: { folder: string }) {
  const [git, setGit] = useState<GitState>({ branch: "", ahead: 0, behind: 0, remote: "", files: [], note: "", diff: "" })
  const [selected, setSelected] = useState("")
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState("")

  const refresh = async () => {
    if (!folder) {
      setGit((current) => ({ ...current, note: "Open a project to use source control.", files: [] }))
      return
    }
    const res = await callBackend("git", { folder, action: "status" })
    if (res?.error) {
      setGit((current) => ({ ...current, note: String(res.error), files: [] }))
      return
    }
    setGit((current) => ({
      ...current,
      branch: res.branch || "",
      ahead: res.ahead || 0,
      behind: res.behind || 0,
      remote: res.remote || "",
      files: Array.isArray(res.files) ? res.files : [],
      note: res.remote ? "" : "No remote yet. Pull and push need one already set on this folder.",
    }))
  }

  useEffect(() => { void refresh() }, [folder])

  const run = async (action: string, path = "", commitMessage = "") => {
    setBusy(action)
    const res = await callBackend("git", { folder, action, path, message: commitMessage })
    setBusy("")
    if (res?.error) {
      setGit((current) => ({ ...current, note: String(res.error) }))
      return res
    }
    if (action === "diff") setGit((current) => ({ ...current, diff: res.diff || "No changes in this file.", note: "" }))
    else {
      if (res?.text) setGit((current) => ({ ...current, note: String(res.text).slice(0, 240) }))
      await refresh()
    }
    return res
  }

  return (
    <aside className="pane-fade hidden min-h-0 w-72 shrink-0 flex-col overflow-hidden rounded-2xl lg:flex">
      <div className="flex items-center gap-2 px-3 pb-2 pt-4">
        <div className="min-w-0 flex-1">
          <div className="text-xs text-white/50">Source control</div>
          <div className="truncate text-sm text-white">{git.branch || "No branch"}{git.ahead ? ` ↑${git.ahead}` : ""}{git.behind ? ` ↓${git.behind}` : ""}</div>
        </div>
        <button type="button" disabled={!!busy} onClick={() => { void run("pull") }} className="rounded-full bg-white/10 px-2 py-1 text-[11px] text-white">Pull</button>
        <button type="button" disabled={!!busy} onClick={() => { void run("push") }} className="rounded-full bg-white/10 px-2 py-1 text-[11px] text-white">Push</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {git.files.length === 0 && <p className="px-3 py-3 text-xs text-white/40">No changes.</p>}
        {git.files.map((file) => (
          <button
            key={`${file.code}-${file.path}`}
            type="button"
            onClick={() => { setSelected(file.path); void run("diff", file.path) }}
            className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] ${selected === file.path ? "bg-white/10 text-white" : "text-white/70 hover:bg-white/5"}`}
          >
            <span className="w-6 shrink-0 font-mono text-[#ec3750]">{file.code}</span>
            <span className="truncate">{file.path}</span>
          </button>
        ))}
        {git.diff && <pre className="mx-2 mb-2 max-h-48 overflow-auto rounded-xl bg-black/30 p-2 font-mono text-[10px] leading-4 text-[#d6e6ff]">{git.diff}</pre>}
      </div>
      <form className="space-y-2 border-t border-white/10 p-3" onSubmit={(event) => {
        event.preventDefault()
        if (!selected) return
        void (async () => {
          const added = await run("add", selected)
          if (added?.error) return
          const committed = await run("commit", "", message)
          if (!committed?.error) setMessage("")
        })()
      }}>
        <input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Commit message" className="w-full rounded-xl border border-white/10 bg-black/20 px-2 py-1.5 text-xs text-white outline-none" />
        <button disabled={!selected || !message.trim() || !!busy} className="w-full rounded-full bg-[#ec3750] px-3 py-1.5 text-xs text-white disabled:opacity-40">Commit selected</button>
      </form>
      {git.note && <p className="px-3 pb-3 text-[11px] leading-4 text-white/45">{git.note}</p>}
    </aside>
  )
}

function Workspace(props: ConsoleProps) {
  const [sidebarWidth, setSidebarWidth] = useState(240)
  const [newFileName, setNewFileName] = useState("")
  const [showNewFile, setShowNewFile] = useState(false)
  const [openTabs, setOpenTabs] = useState<string[]>([])
  const [summary, setSummary] = useState("")
  const folders = new Map<string, string[]>()
  useEffect(() => {
    if (props.currentFile && !openTabs.includes(props.currentFile)) {
      setOpenTabs((prev) => [...prev, props.currentFile].slice(-8))
    }
  }, [props.currentFile])
  useEffect(() => {
    const file = props.currentFile
    if (!file) {
      setSummary("")
      return
    }
    if (!props.fileContent.trim()) {
      setSummary("Empty file.")
      return
    }
    let cancel = false
    setSummary("Writing a short note…")
    void callBackend("file_summary", {
      path: file,
      token: localStorage.getItem("ai_token") || "",
      local_model: localStorage.getItem("local_llm_model") || "",
      folder: props.project?.folder || "",
    }).then((res) => {
      if (cancel) return
      const text = String(res?.markdown || res?.error || "").replace(/^# .+\n+/, "").trim()
      setSummary(text.split("\n").filter((line) => line.trim() && !line.startsWith("#")).slice(0, 3).join(" ") || "No summary.")
    })
    return () => { cancel = true }
  }, [props.currentFile])
  for (const file of props.fileList) {
    const folder = fileFolder(file)
    folders.set(folder, [...(folders.get(folder) ?? []), file])
  }

  return (
    <div className="flex h-full min-h-0 gap-1.5">
        <aside
          style={{ width: sidebarWidth }}
          className="pane-fade flex shrink-0 min-h-0 flex-col overflow-hidden rounded-2xl"
        >
          <div className="flex items-center justify-between px-3 pb-2 pt-4">
            <span className="text-xs text-white/50 font-medium">{props.fileList.length} files</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowNewFile((v) => !v)}
                className="text-white/60 hover:text-white transition-colors"
                title="New file"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button onClick={props.refreshFiles} className="text-white/50 hover:text-white transition-colors" title="Refresh files">
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {showNewFile && (
            <form
              className="flex gap-1 px-2 pb-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (!newFileName.trim() || !props.handleCreateFile) return
                props.handleCreateFile(newFileName.trim())
                setNewFileName("")
                setShowNewFile(false)
              }}
            >
              <input
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                placeholder="app.py"
                className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 px-2 py-1 font-mono text-[11px] text-white outline-none"
                autoFocus
              />
              <button type="submit" className="rounded-lg bg-[var(--accent,#ec3750)] px-2 py-1 text-[10px] text-white">Add</button>
            </form>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto py-1">
            {[...folders.entries()].map(([folder, files]) => (
              <div key={folder} className="mb-1">
                <div className="px-3 py-1 text-[10px] uppercase tracking-wide text-white/35 font-mono">{folder}</div>
                {files.map((file) => (
                  <button
                    key={file}
                    onClick={() => { props.handleOpenFile(file) }}
                    className={`flex w-full items-center gap-2 truncate px-3 py-1 text-left font-mono text-[11px] transition-colors ${
                      props.currentFile === file
                        ? "bg-[var(--accent,#ec3750)]/20 text-white font-medium border-l-2 border-[var(--accent,#ec3750)]"
                        : "text-white/60 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    <FileCode className="h-3 w-3 shrink-0" />
                    <span className="truncate">{file.split(/[/\\]/).slice(1).join("/") || file}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </aside>

        <div
          role="separator"
          aria-orientation="vertical"
          className="w-1.5 shrink-0 cursor-col-resize rounded-full bg-white/10 hover:bg-[var(--accent,#ec3750)] transition-colors"
          onMouseDown={(event) => {
            event.preventDefault()
            const startX = event.clientX
            const startW = sidebarWidth
            const move = (ev: MouseEvent) => setSidebarWidth(Math.min(500, Math.max(160, startW + ev.clientX - startX)))
            const up = () => {
              window.removeEventListener("mousemove", move)
              window.removeEventListener("mouseup", up)
            }
            window.addEventListener("mousemove", move)
            window.addEventListener("mouseup", up)
          }}
        />

        <div className="pane-fade flex min-w-0 flex-1 min-h-0 flex-col overflow-hidden rounded-2xl">
          <div className="flex min-h-0 flex-[1.2] flex-col px-4 pb-2 pt-3">
            {openTabs.length > 0 && (
              <div className="mb-2 flex items-center gap-1 overflow-x-auto pb-1">
                {openTabs.map((tab) => {
                  const label = tab.split(/[/\\]/).pop() || tab
                  const active = props.currentFile === tab
                  return (
                    <span
                      key={tab}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-t-lg border px-2.5 py-1 font-mono text-[11px] ${
                        active
                          ? "border-[var(--accent,#d62839)]/60 bg-[#0b0f17] text-white"
                          : "border-white/10 bg-white/5 text-white/60 hover:text-white"
                      }`}
                    >
                      <button type="button" onClick={() => props.handleOpenFile(tab)}>{label}</button>
                      <button
                        type="button"
                        aria-label={`Close ${label}`}
                        onClick={() => {
                          setOpenTabs((prev) => prev.filter((t) => t !== tab))
                          if (active) {
                            const fallback = openTabs.find((t) => t !== tab)
                            if (fallback) props.handleOpenFile(fallback)
                          }
                        }}
                        className="text-white/40 hover:text-white"
                      >×</button>
                    </span>
                  )
                })}
              </div>
            )}
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="truncate font-mono text-xs text-white/75">{props.currentFile || "Choose or create a file to start coding"}</div>
              <div className="flex items-center gap-2">
                {props.fileNote && <span className="text-[10px] text-emerald-300">{props.fileNote}</span>}
                <button
                  type="button"
                  disabled={!props.currentFile}
                  onClick={props.handleSaveFile}
                  className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] text-white hover:bg-white/20 disabled:opacity-40"
                >
                  Save (Ctrl+S)
                </button>
                <button
                  type="button"
                  disabled={!props.currentFile}
                  onClick={() => { if (props.runCurrentFile) props.runCurrentFile() }}
                  className="rounded-full bg-[var(--accent,#ec3750)] px-3 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-40"
                >
                  ▶ Run
                </button>
              </div>
            </div>
            <textarea
              value={props.currentFile ? props.fileContent : ""}
              disabled={!props.currentFile}
              placeholder={props.currentFile ? "Write your code here..." : "Select a file on the left or click + to create one."}
              onChange={(e) => {
                props.setFileContent(e.target.value)
                window.dispatchEvent(new CustomEvent("hackatime-editor-activity", { detail: props.currentFile }))
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                  e.preventDefault()
                  props.handleSaveFile()
                  return
                }
                if (e.key === "Tab") {
                  e.preventDefault()
                  const el = e.currentTarget
                  const start = el.selectionStart
                  const end = el.selectionEnd
                  const next = props.fileContent.slice(0, start) + "  " + props.fileContent.slice(end)
                  props.setFileContent(next)
                  requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = start + 2 })
                }
              }}
              spellCheck={false}
              className="min-h-0 flex-1 w-full resize-none rounded-xl border border-white/10 bg-[#0b0f17] p-3 font-mono text-[12px] leading-5 text-[#e2ecf8] outline-none focus:border-[var(--accent,#ec3750)] disabled:opacity-50"
            />
            {props.runOutput && (
              <div className="mt-2 max-h-32 overflow-auto rounded-xl border border-white/10 bg-black/50 p-2.5 font-mono text-[11px]">
                <div className="mb-1 flex items-center justify-between">
                  <span className={props.runOutput.ok ? "text-emerald-400" : "text-amber-300"}>
                    {props.runOutput.ok ? "✓ Ran cleanly" : `Exit ${props.runOutput.exit_code ?? "error"}`}
                  </span>
                  {props.runOutput.stderr && props.analyzeErrorText && (
                    <button
                      type="button"
                      onClick={() => props.analyzeErrorText?.(props.runOutput?.stderr || "")}
                      className="rounded-full bg-[var(--accent,#ec3750)] px-2.5 py-0.5 text-[10px] text-white"
                    >
                      Analyze Error Offline
                    </button>
                  )}
                </div>
                {props.runOutput.stdout && <pre className="whitespace-pre-wrap text-white/85">{props.runOutput.stdout}</pre>}
                {props.runOutput.stderr && <pre className="whitespace-pre-wrap text-[#ff8597]">{props.runOutput.stderr}</pre>}
              </div>
            )}
            {props.currentFile && summary && <p className="mt-1.5 line-clamp-2 text-[11px] leading-4 text-white/55">{summary}</p>}
          </div>
          <div className="min-h-0 flex-1 border-t border-white/10">
            <VercelV0Chat
              hint={props.currentFile || props.project?.name || "this project"}
              projectName={props.project?.name || ""}
              folder={props.project?.folder || ""}
              docSlug={props.activeDocSlug}
              docPath={props.currentDocTitle}
              onActions={props.applyAiActions}
              variant="screen"
            />
          </div>
        </div>
        <SourceControl folder={props.project?.folder || ""} />
    </div>
  )
}

const DOC_LANGUAGES = ["sqlite", "python~3.13", "javascript", "typescript", "rust", "html", "css", "react"]

function Docs(props: ConsoleProps & { onAsk: () => void; locked?: boolean; onLock?: () => void }) {
  const [note, setNote] = useState("")
  const [downloading, setDownloading] = useState<string | null>(null)
  const [loadingArticle, setLoadingArticle] = useState(false)
  const [localQuery, setLocalQuery] = useState(props.docQuery)
  const skipQuerySearch = useRef(false)
  const [width, setWidth] = useState(300)
  const [trail, setTrail] = useState<string[]>([])
  const [trailAt, setTrailAt] = useState(-1)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [openMenu, setOpenMenu] = useState<"" | "lang" | "topic">("")
  const [enhancing, setEnhancing] = useState(false)
  const [hoverCard, setHoverCard] = useState<{ title: string; summary: string; tags: string[] } | null>(null)
  const hoverCacheRef = useRef<Map<string, any>>(new Map())
  const hoverTimerRef = useRef<number | null>(null)
  const sheetRef = useRef<HTMLElement | null>(null)
  const projectSlugs: string[] = props.project?.slugs || []
  const languages = [...new Set([...projectSlugs, ...props.installedDocs, ...DOC_LANGUAGES])]

  const paintedHtml = useMemo(
    () => (props.docHtml ? paintDoc(props.docHtml, props.aiHighlights || []) : ""),
    [props.docHtml, props.aiHighlights]
  )

  useEffect(() => {
    const hash = props.currentDocTitle.split("#")[1]
    if (hash && sheetRef.current) {
      sheetRef.current.querySelector(`#${CSS.escape(hash)}`)?.scrollIntoView()
      return
    }
    if (props.aiHighlights && props.aiHighlights.length > 0 && sheetRef.current) {
      sheetRef.current.querySelector("mark.ai-highlight")?.scrollIntoView({ behavior: "smooth", block: "center" })
    }
  }, [paintedHtml, props.currentDocTitle, props.aiHighlights])

  const previewEntry = (entry: { name: string; path: string }) => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current)
    const key = `${props.activeDocSlug}:${entry.path}`
    const cached = hoverCacheRef.current.get(key)
    if (cached) {
      setHoverCard({ title: entry.name, summary: cached.summary || "", tags: cached.tags || [] })
      return
    }
    hoverTimerRef.current = window.setTimeout(() => {
      void callBackend("docs_hover_preview", { slug: props.activeDocSlug, doc_path: entry.path }).then((res) => {
        if (res && !res.error && res.summary) {
          hoverCacheRef.current.set(key, res)
          setHoverCard({ title: entry.name, summary: res.summary, tags: Array.isArray(res.tags) ? res.tags : [] })
        }
      })
    }, 120)
  }

  useEffect(() => {
    if (skipQuerySearch.current) {
      skipQuerySearch.current = false
      return
    }
    const timer = setTimeout(() => {
      props.handleSearchDocs(localQuery, "", props.activeDocSlug)
    }, 180)
    return () => clearTimeout(timer)
  }, [localQuery])

  const changeTopic = (typeName: string) => {
    skipQuerySearch.current = true
    setLocalQuery("")
    props.handleSearchDocs("", typeName, props.activeDocSlug)
  }

  const openArticle = async (path: string, record = true) => {
    setLoadingArticle(true)
    try {
      await props.handleOpenDocArticle(path, props.activeDocSlug)
    } finally {
      setLoadingArticle(false)
    }
    if (!record) return
    setTrail((current) => {
      const next = current.slice(0, trailAt + 1)
      if (next[next.length - 1] === path) return current
      next.push(path)
      setTrailAt(next.length - 1)
      return next
    })
  }

  const addLanguage = async (slug: string) => {
    skipQuerySearch.current = true
    setLocalQuery("")
    if (props.installedDocs.includes(slug)) {
      props.setActiveDocSlug(slug)
      props.handleSearchDocs("", "", slug)
      return
    }
    setDownloading(slug)
    setNote(`Downloading ${slug}... DevDocs packages are being cached offline.`)
    try {
      const res = await callBackend("docs_download", { slug })
      if (res && !res.error) {
        props.setActiveDocSlug(slug)
        props.refreshDocs()
        props.handleSearchDocs("", "", slug)
        setNote(`✓ ${slug} downloaded and ready offline`)
      } else {
        setNote(res?.error ? String(res.error) : "Download failed")
      }
    } catch (err: any) {
      setNote(`Download failed: ${err.message}`)
    } finally {
      setDownloading(null)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 md:flex-row">
      {sidebarOpen && <aside style={{ width }} className="flex shrink-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/5 text-[#f6e9ed] backdrop-blur-xl">
        <div className="border-b border-white/10 px-3 py-2.5">
          <div className="flex h-8 items-center justify-between gap-2">
            <div className="text-sm font-semibold leading-none text-white">Docs</div>
            {!props.locked && (
              <button onClick={props.onLock} className="inline-flex h-7 items-center rounded-full bg-[#8eb7ff] px-3 text-[11px] leading-none text-black">Lock in</button>
            )}
          </div>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setOpenMenu(openMenu === "lang" ? "" : "lang")} className="rounded-xl bg-[#1c2430] px-3 py-2 text-left text-xs text-white">
              {props.activeDocSlug || "Language"}
            </button>
            <button type="button" onClick={() => setOpenMenu(openMenu === "topic" ? "" : "topic")} className="min-w-0 flex-1 truncate rounded-xl bg-[#1c2430] px-3 py-2 text-left text-xs text-white">
              {props.activeDocType || "Topic"}
            </button>
          </div>
          {openMenu === "lang" && (
            <div className="mt-2 max-h-40 overflow-y-auto rounded-xl bg-[#10141c] p-1">
              {languages.map((slug) => (
                <button key={slug} type="button" disabled={downloading !== null} onClick={() => { setOpenMenu(""); void addLanguage(slug) }} className="block w-full rounded-lg px-2 py-1.5 text-left text-xs text-white hover:bg-white/10">
                  {slug}{props.installedDocs.includes(slug) ? "" : " · download"}
                </button>
              ))}
            </div>
          )}
          {openMenu === "topic" && (
            <div className="mt-2 max-h-40 overflow-y-auto rounded-xl bg-[#10141c] p-1">
              {props.docTypes.map((type) => (
                <button key={type.name} type="button" onClick={() => { setOpenMenu(""); changeTopic(type.name) }} className="block w-full rounded-lg px-2 py-1.5 text-left text-xs text-white hover:bg-white/10">
                  {type.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex gap-1 overflow-x-auto border-b border-white/10 px-2 py-2">
          {props.docTypes.map((type) => (
            <button
              key={type.name}
              onClick={() => changeTopic(type.name)}
              className={`shrink-0 rounded-full px-2 py-1 text-[10px] ${
                props.activeDocType === type.name ? "bg-white text-black" : "bg-white/10 text-white/70"
              }`}
            >
              {type.name}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="sticky top-0 border-b border-white/10 bg-[#12161e] px-2 py-2">
            <div className="relative">
              <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-white/35" />
              <input
                value={localQuery}
                onChange={(event) => setLocalQuery(event.target.value)}
                placeholder="Search this list"
                className="w-full bg-transparent py-1 pl-7 pr-2 text-xs text-white outline-none"
              />
            </div>
          </div>
          {props.docSearchResults.length === 0 && (
            <p className="px-3 py-4 text-xs leading-relaxed text-[#c7a8b1]">
              No pages loaded. Add a language and the index fills this column.
            </p>
          )}
          {props.docSearchResults.map((entry, index) => (
            <button
              key={`${entry.path}-${index}`}
              onClick={() => openArticle(entry.path)}
              onMouseEnter={() => previewEntry(entry)}
              onMouseLeave={() => {
                if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current)
                setHoverCard(null)
              }}
              className={`block w-full px-3 py-2.5 text-left text-[13px] leading-5 hover:bg-white/5 ${
                props.currentDocTitle === entry.path ? "bg-white/10 text-white" : "text-white/70"
              }`}
            >
              <span className="block truncate">{entry.name}</span>
              {entry.type && <span className="text-[10px] text-[#e7b7c2]">{entry.type}</span>}
            </button>
          ))}
        </div>
        {hoverCard && (
          <div className="border-t border-white/10 bg-[#0b0f17] px-3 py-2.5 text-[11px] text-white/80">
            <div className="truncate font-semibold text-white">{hoverCard.title}</div>
            <p className="mt-1 line-clamp-3 leading-relaxed text-white/65">{hoverCard.summary}</p>
            {hoverCard.tags.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {hoverCard.tags.slice(0, 4).map((t) => (
                  <span key={t} className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-mono text-[#9ec5ff]">{t}</span>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="border-t border-white/10 p-3">
          {note && <p className="text-[11px] text-[#9ec5ff]">{note}</p>}
          {!note && <p className="text-[11px] text-white/40">A language with ↓ downloads, then opens.</p>}
        </div>
      </aside>}
      {sidebarOpen && <div
        role="separator"
        aria-orientation="vertical"
        className="w-1.5 shrink-0 cursor-col-resize rounded-full bg-white/10 hover:bg-[#ec3750]"
        onMouseDown={(event) => {
          event.preventDefault()
          const startX = event.clientX
          const startW = width
          const move = (ev: MouseEvent) => setWidth(Math.min(560, Math.max(220, startW + ev.clientX - startX)))
          const up = () => {
            window.removeEventListener("mousemove", move)
            window.removeEventListener("mouseup", up)
          }
          window.addEventListener("mousemove", move)
          window.addEventListener("mouseup", up)
        }}
      />}
      <article
        ref={sheetRef}
        className="doc-sheet min-w-0 flex-1 overflow-y-auto rounded-2xl border border-white/10 bg-[#0e1218] px-10 py-8"
        onClick={(event) => {
          const link = (event.target as HTMLElement).closest("a")
          if (!link) return
          const href = link.getAttribute("href") || ""
          if (!href || href.startsWith("http") || href.startsWith("mailto") || href.startsWith("#")) {
            if (href.startsWith("#")) {
              event.preventDefault()
              document.getElementById(href.slice(1))?.scrollIntoView()
            }
            return
          }
          event.preventDefault()
          openArticle(href.replace(/^\.\//, ""))
        }}
      >
        {props.project && (
          <p className="mb-4 text-sm leading-6 text-[#9eb6d4]">
            {props.project.name}: read {props.activeDocSlug || "a language"} here, then open Assist for a plain-English note on each file. You type the change.
          </p>
        )}
        {loadingArticle ? (
          <div className="flex flex-col items-center justify-center pt-28 text-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-[var(--accent,#ec3750)]"></div>
            <p className="mt-4 text-xs font-mono text-white/50">Fetching offline documentation page...</p>
          </div>
        ) : props.docHtml ? (
          <div>
            <div className="mb-4 flex items-center gap-2 font-mono text-xs text-[var(--accent,#ec3750)]">
              <button onClick={() => setSidebarOpen(!sidebarOpen)} className="rounded-full border border-white/10 px-2 py-1 text-white">{sidebarOpen ? "Hide library" : "Show library"}</button>
              <button
                type="button"
                disabled={trailAt <= 0}
                onClick={() => { const path = trail[trailAt - 1]; setTrailAt(trailAt - 1); openArticle(path, false) }}
                className="rounded-full border border-[var(--border,rgba(255,255,255,0.1))] bg-white/10 px-2 py-1 text-white disabled:opacity-30 hover:bg-white/20 transition-colors"
              >‹ Back</button>
              <button
                type="button"
                disabled={trailAt >= trail.length - 1}
                onClick={() => { const path = trail[trailAt + 1]; setTrailAt(trailAt + 1); openArticle(path, false) }}
                className="rounded-full border border-[var(--border,rgba(255,255,255,0.1))] bg-white/10 px-2 py-1 text-white disabled:opacity-30 hover:bg-white/20 transition-colors"
              >Forward ›</button>
              <button
                type="button"
                disabled={enhancing}
                onClick={() => {
                  if (!props.enhanceCurrentDoc) return
                  setEnhancing(true)
                  void props.enhanceCurrentDoc().finally(() => setEnhancing(false))
                }}
                className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-white hover:bg-white/10 disabled:opacity-50"
              >{enhancing ? "Enhancing..." : "Enhance"}</button>
              <button
                type="button"
                onClick={props.onAsk}
                className="rounded-full bg-[var(--accent,#ec3750)] px-2.5 py-1 text-white hover:opacity-90"
              >Docs AI</button>
              <span className="truncate text-white/80">{props.currentDocTitle}</span>
            </div>
            {props.docEnhancement && (
              <div className="mb-5 rounded-2xl border border-white/10 bg-[#141822] p-3.5 text-xs text-white/80">
                {props.docEnhancement.summary && <p className="leading-relaxed text-white/90">{props.docEnhancement.summary}</p>}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(props.docEnhancement.custom_tags || []).map((t: string) => (
                    <span key={t} className="rounded-full bg-[var(--accent,#ec3750)]/20 px-2 py-0.5 font-mono text-[10px] text-white">#{t}</span>
                  ))}
                  {(props.docEnhancement.terms || []).map((t: string) => (
                    <span key={t} className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-[#9ec5ff]">{t}</span>
                  ))}
                </div>
              </div>
            )}
            <div className="doc-read" dangerouslySetInnerHTML={{ __html: paintedHtml }} />
          </div>
        ) : (
          <div className="mx-auto max-w-2xl pt-12">
            <div className="mb-5 flex items-center gap-2"><button onClick={() => setSidebarOpen(!sidebarOpen)} className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-white">{sidebarOpen ? "Hide library" : "Show library"}</button><span className="text-xs text-white/40">OFFLINE DOCS</span></div>
            <h1 className="text-4xl font-semibold text-white">Your docs, ready offline.</h1>
            <p className="mt-3 text-sm leading-relaxed text-[#9eb6d4]">
              {props.locked
                ? "Choose an installed library or search its index. Your documentation stays available without an internet connection."
                : "Choose a library to browse its local documentation. Hide the library list when you want the page to fill your screen."}
            </p>
            <div className="mt-7 grid gap-3 sm:grid-cols-2">{languages.slice(0, 4).map(slug => <button key={slug} onClick={() => { void addLanguage(slug) }} className="rounded-2xl border border-white/10 bg-white/5 p-4 text-left"><div className="font-medium text-white">{slug}</div><div className="mt-1 text-xs text-white/45">{props.installedDocs.includes(slug) ? "Open offline docs" : "Download documentation"}</div></button>)}</div>
          </div>
        )}
      </article>
    </div>
  )
}

function ErrorDock(props: ConsoleProps) {
  const [collapsed, setCollapsed] = useState(false)

  if (collapsed) {
    return (
      <div className="fixed bottom-4 right-4 z-40">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="flex items-center gap-2 rounded-full border border-[var(--border,rgba(255,255,255,0.2))] bg-[var(--bg-card,#1a1f2c)] px-4 py-2 text-xs font-medium text-white shadow-2xl hover:border-[var(--accent,#ec3750)] transition-all backdrop-blur-xl"
        >
          <span className="h-2 w-2 rounded-full bg-[var(--accent,#ec3750)] animate-pulse" />
          <span>Error Matcher</span>
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/60">Expand</span>
        </button>
      </div>
    )
  }

  return (
    <form
      className="fixed bottom-4 right-4 z-40 w-[min(640px,calc(100%-22rem))] rounded-3xl border border-[var(--border,rgba(255,255,255,0.15))] bg-[var(--bg-card,#1a1f2c)]/95 p-3.5 shadow-2xl backdrop-blur-xl transition-all"
      onSubmit={(event) => {
        event.preventDefault()
        if (!props.errorText.trim()) return
        void props.analyzeError()
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="text-xs text-white/70">Paste an error. The matching doc opens above.</div>
        <div className="flex items-center gap-2">
          {props.errorNote && <div className="truncate text-xs text-[var(--accent,#ec3750)] font-mono">{props.errorNote}</div>}
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="rounded-full px-2 py-0.5 text-xs text-white/50 hover:bg-white/10 hover:text-white transition-colors"
            title="Minimize Error Dock"
          >
            −
          </button>
        </div>
      </div>
      <div className="flex items-end gap-2">
        <textarea
          value={props.errorText}
          onChange={(event) => props.setErrorText(event.target.value)}
          placeholder="Traceback or compiler error"
          rows={2}
          className="max-h-40 min-h-[52px] flex-1 resize-y rounded-2xl border border-[var(--border,rgba(255,255,255,0.1))] bg-[var(--bg-surface,#141822)] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[var(--accent,#ec3750)]"
        />
        <button className="rounded-full bg-[var(--accent,#ec3750)] hover:opacity-90 px-4 py-2 text-xs font-semibold text-white transition-opacity shadow-md">
          Open doc
        </button>
      </div>
    </form>
  )
}

function Errors(props: ConsoleProps & { onAsk: () => void }) {
  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-44 pt-4">
      <section className="rounded-3xl border border-white/10 bg-[#141822] p-5">
        <h1 className="text-lg font-semibold text-white">Offline Error Analyzer</h1>
        <p className="mt-1 text-xs text-white/55">Paste a Python, Rust, SQLite, JS, or HTML error to match the exact offline DevDocs page and brief fix guide.</p>
        <div className="mt-3 flex flex-col gap-2">
          <textarea
            value={props.errorText}
            onChange={(e) => props.setErrorText(e.target.value)}
            rows={4}
            placeholder="Paste traceback or compiler error..."
            className="w-full rounded-2xl border border-white/10 bg-black/30 p-3 font-mono text-xs text-white outline-none focus:border-[var(--accent,#ec3750)]"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs text-white/60">{props.errorNote}</span>
            <button
              type="button"
              onClick={props.analyzeError}
              className="rounded-full bg-[var(--accent,#ec3750)] px-4 py-1.5 text-xs font-medium text-white hover:opacity-90"
            >
              Analyze &amp; Open Doc
            </button>
          </div>
        </div>
      </section>
      <section className="space-y-2">
        {props.errorHistory.length === 0 && (
          <p className="rounded-3xl border border-white/10 bg-white/5 px-4 py-6 text-sm text-white/50">No errors stored yet.</p>
        )}
        {props.errorHistory.map((item) => {
          const matched = item.match?.result || {}
          return (
            <article key={item.id} className="rounded-3xl border border-white/10 bg-white/5 p-4 backdrop-blur">
              <div className="font-mono text-[11px] text-white/40">{item.timestamp}</div>
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs leading-5 text-[#e6e6e6]">{item.raw_text}</pre>
              <p className="mt-2 text-xs text-white/75">{matched.analysis || item.analysis || matched.guide_summary || matched.title || matched.reason || "No match yet."}</p>
              {matched.guide_snippet && (
                <pre className="mt-2 max-h-28 overflow-auto rounded-xl bg-black/40 p-2 font-mono text-[11px] text-[#9ec5ff]">{matched.guide_snippet}</pre>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {matched.slug && matched.doc_path && props.openDocPage && (
                  <button
                    type="button"
                    onClick={() => props.openDocPage?.(matched.slug, matched.doc_path)}
                    className="rounded-full bg-[var(--accent,#ec3750)] px-3 py-1 text-xs text-white"
                  >
                    Open {matched.slug}: {matched.title || "Doc"}
                  </button>
                )}
                <button onClick={() => {
                  props.setErrorText(item.raw_text || "")
                  props.onAsk()
                  window.setTimeout(() => {
                    window.dispatchEvent(new CustomEvent("rule-of-thumb-ask", { detail: item.raw_text || "" }))
                  }, 40)
                }} className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/80">Ask Assist about this error</button>
              </div>
            </article>
          )
        })}
      </section>
    </div>
  )
}

function MentorDesk(props: ConsoleProps) {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[#262626]">
        <div className="px-3 py-2 border-b border-[#262626] text-sm text-white">Tasks you still have to type</div>
        <div className="divide-y divide-[#262626]">
          {props.tasks.length === 0 && <p className="px-3 py-4 text-xs text-[#71717a]">Ask in the panel. A task lands here.</p>}
          {props.tasks.map((task) => (
            <div key={task.id} className="px-3 py-3 flex gap-3 items-start">
              <div className="flex-1 min-w-0">
                <p className={`text-sm ${task.status === "done" ? "line-through text-[#71717a]" : "text-white"}`}>{task.title}</p>
                <p className="text-xs text-[#71717a] mt-1">{task.detail}</p>
              </div>
              <button
                onClick={() => props.markTask(task.id, task.status === "done" ? "open" : "done")}
                className="px-2 py-1 rounded-md text-[11px] border border-[#262626] text-white"
              >
                {task.status === "done" ? "Reopen" : "I typed it"}
              </button>
            </div>
          ))}
        </div>
      </div>
      <div className="rounded-lg border border-[#262626] overflow-hidden">
        <div className="px-3 py-2 border-b border-[#262626] text-sm text-white">Audit log</div>
        <AuditTable logs={props.auditLogs} />
      </div>
    </div>
  )
}

function AuditTable({ logs }: { logs: any[] }) {
  return (
    <table className="w-full text-left text-xs">
      <thead className="text-[#71717a] bg-[#101012]">
        <tr>
          <th className="px-3 py-2 font-medium">When</th>
          <th className="px-3 py-2 font-medium">Tool</th>
          <th className="px-3 py-2 font-medium">Action</th>
          <th className="px-3 py-2 font-medium">Notes</th>
        </tr>
      </thead>
      <tbody>
        {logs.length === 0 && (
          <tr><td colSpan={4} className="px-3 py-6 text-[#71717a]">No audit rows yet.</td></tr>
        )}
        {logs.map((log) => (
          <tr key={log.id} className="border-t border-[#262626]">
            <td className="px-3 py-2 font-mono text-[#a1a1aa]">{log.timestamp}</td>
            <td className="px-3 py-2">{log.tool_name}</td>
            <td className="px-3 py-2 text-white">{log.action}</td>
            <td className="px-3 py-2 text-[#a1a1aa]">{log.notes}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
