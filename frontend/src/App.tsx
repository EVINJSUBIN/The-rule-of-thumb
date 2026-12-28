import React, { useState, useEffect, useRef } from "react"
import { callBackend } from "@/src/bridge"
import { Console, type PageId, type ThemeId } from "@/src/console"
import { ErrorBoundary } from "@/src/ErrorBoundary"

export default function App() {
  const [activeTab, setActiveTab] = useState<PageId>(() => {
    try {
      return localStorage.getItem("rot_project") ? "mission" : "dashboard"
    } catch {
      return "dashboard"
    }
  })
  const [theme, setTheme] = useState<ThemeId>(() => (localStorage.getItem("rot_theme") as ThemeId) || "christmas")
  const [chatOpen, setChatOpen] = useState(false)
  
  // Dashboard stats
  const [stats, setStats] = useState({
    hours: 0,
    aiCalls: 0,
    installedDocs: 0,
  })

  // Docs state
  const [installedDocs, setInstalledDocs] = useState<string[]>([])
  const [sidecarLive, setSidecarLive] = useState(false)
  const [fileNote, setFileNote] = useState("")
  const [activeDocSlug, setActiveDocSlug] = useState("sqlite")
  const [docSearchResults, setDocSearchResults] = useState<Array<{ name: string; path: string; type?: string }>>([])
  const [docTypes, setDocTypes] = useState<Array<{ name: string; count?: number; slug?: string }>>([])
  const [activeDocType, setActiveDocType] = useState("")
  const [docQuery, setDocQuery] = useState("")
  const [downloadSlug, setDownloadSlug] = useState("")
  const [docHtml, setDocHtml] = useState("")
  const [currentDocTitle, setCurrentDocTitle] = useState("")
  const [docEnhancement, setDocEnhancement] = useState<any>(null)
  const [aiHighlights, setAiHighlights] = useState<string[]>([])
  const docCacheRef = useRef<Map<string, { html: string; enhancement: any }>>(new Map())
  const [aiProviders, setAiProviders] = useState<any>(null)
  const [mission, setMission] = useState<any>(null)

  // Files state
  const [fileList, setFileList] = useState<string[]>([])
  const [currentFile, setCurrentFile] = useState("")
  const [fileContent, setFileContent] = useState("")

  // Timer state
  const [timerRunning, setTimerRunning] = useState(false)
  const [timerSeconds, setTimerSeconds] = useState(0)
  const [sessionNote, setSessionNote] = useState("")
  const [sessions, setSessions] = useState<any[]>([])
  const [storedKeys, setStoredKeys] = useState(0)
  const [liveKeys, setLiveKeys] = useState(0)
  const [typingLogic, setTypingLogic] = useState<any>(null)
  const [rule, setRule] = useState<any>(null)
  const [tasks, setTasks] = useState<any[]>([])
  const [errorText, setErrorText] = useState("")
  const [errorNote, setErrorNote] = useState("")
  const [errorHistory, setErrorHistory] = useState<any[]>([])
  const keyBuffer = useRef(0)

  // Audit logs state
  const [auditLogs, setAuditLogs] = useState<any[]>([])
  const [projects, setProjects] = useState<any[]>([])
  const [practiceTemplates, setPracticeTemplates] = useState<any[]>([])
  const [runOutput, setRunOutput] = useState<{ ok: boolean; stdout: string; stderr: string; exit_code?: number } | null>(null)
  const [project, setProject] = useState<any>(() => {
    try {
      const saved = localStorage.getItem("rot_project")
      return saved ? JSON.parse(saved) : null
    } catch {
      return null
    }
  })

  // Load initial stats
  useEffect(() => {
    refreshStats()
    refreshDocs()
    refreshFiles()
    refreshSessions()
    refreshTelemetry()
    refreshRule()
    refreshTasks()
    refreshErrors()
    void callBackend("ai_providers_detect").then((res) => {
      if (res && !res.error) setAiProviders(res)
    })
    void callBackend("practice_templates").then((res) => {
      if (res && Array.isArray(res.templates)) setPracticeTemplates(res.templates)
    })
    void refreshProjects()
    void handleSearchDocs("")
    const pulse = window.setInterval(() => {
      void refreshRule()
      void refreshTelemetry()
      void refreshStats()
    }, 8000)
    return () => window.clearInterval(pulse)
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme)
    localStorage.setItem("rot_theme", theme)
  }, [theme])

  useEffect(() => {
    if (!project?.folder) return
    const tick = async () => {
      const pulse = await callBackend("vscode_pulse", { folder: project.folder })
      if (pulse?.active) {
        await callBackend("session_record", { durationSeconds: 60, projectName: project.name || "Project" })
        void refreshSessions()
      }
    }
    void tick()
    const id = window.setInterval(() => { void tick() }, 60000)
    return () => window.clearInterval(id)
  }, [project?.folder, project?.name])

  useEffect(() => {
    let lastSent = 0
    let file = ""
    const send = async () => {
      if (!file || Date.now() - lastSent < 30000) return
      const key = localStorage.getItem("hackatime_api_key")?.trim()
      if (!key) return
      lastSent = Date.now()
      const projectName = project?.name || "Hack Club project"
      const language = file.split(".").pop() || "text"
      try {
        const response = await fetch("https://hackatime.hackclub.com/api/v1/users/current/heartbeats", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Basic ${btoa(key)}` },
          body: JSON.stringify({ entity: file, type: "file", time: Date.now() / 1000, language, project: projectName, is_write: false, category: "coding" }),
        })
        if (!response.ok) console.warn("Hackatime heartbeat failed:", response.status)
      } catch (error) { console.warn("Hackatime heartbeat failed:", error) }
    }
    const onEdit = (event: Event) => { file = String((event as CustomEvent<string>).detail || ""); void send() }
    const onSave = () => { void send() }
    window.addEventListener("hackatime-editor-activity", onEdit)
    window.addEventListener("hackatime-file-saved", onSave)
    return () => {
      window.removeEventListener("hackatime-editor-activity", onEdit)
      window.removeEventListener("hackatime-file-saved", onSave)
    }
  }, [project])

  useEffect(() => {
    const onTasks = () => {
      void refreshTasks()
      void refreshStats()
      void refreshRule()
    }
    window.addEventListener("rule-of-thumb-tasks", onTasks)
    return () => window.removeEventListener("rule-of-thumb-tasks", onTasks)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key.length !== 1 && event.key !== "Backspace" && event.key !== "Enter") return
      const tag = (event.target as HTMLElement | null)?.tagName
      if (tag !== "TEXTAREA" && tag !== "INPUT") return
      keyBuffer.current += 1
      setLiveKeys((count) => count + 1)
    }
    window.addEventListener("keydown", onKey)
    const flush = window.setInterval(() => {
      const count = keyBuffer.current
      if (count <= 0) return
      keyBuffer.current = 0
      void callBackend("telemetry_record", { keyCount: count, source: "typing" }).then((res) => {
        if (res && !res.error && typeof res.total_keystrokes === "number") {
          setStoredKeys(res.total_keystrokes)
        }
      })
    }, 1500)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.clearInterval(flush)
    }
  }, [])

  // Timer interval
  useEffect(() => {
    let interval: any = null
    if (timerRunning) {
      interval = setInterval(() => {
        setTimerSeconds(s => s + 1)
      }, 1000)
    }
    return () => clearInterval(interval)
  }, [timerRunning])

  const refreshStats = async () => {
    const res = await callBackend("audit_stats")
    if (res && !res.error) {
      setStats({
        hours: typeof res.total_coding_hours === "number" ? res.total_coding_hours : 0,
        aiCalls: res.total_ai_requests || 0,
        installedDocs: res.recent_logs?.length || 1,
      })
      if (res.recent_logs) setAuditLogs(res.recent_logs)
    }
  }

  const refreshSessions = async () => {
    const res = await callBackend("sessions_list")
    if (res && res.sessions) setSessions(res.sessions)
  }

  const refreshTelemetry = async () => {
    const res = await callBackend("telemetry_stats")
    if (res && !res.error) {
      setStoredKeys(res.total_keystrokes || 0)
      setTypingLogic(res.typing_time || null)
    }
  }

  const refreshRule = async () => {
    const res = await callBackend("rule_status")
    setSidecarLive(!!res && !res.error)
    if (res && !res.error) setRule(res)
  }

  const refreshTasks = async () => {
    const res = await callBackend("tasks_list")
    if (res && res.tasks) setTasks(res.tasks)
  }

  const refreshErrors = async () => {
    const res = await callBackend("errors_list")
    if (res && res.errors) setErrorHistory(res.errors)
  }

  const markTask = async (taskId: number, status: "open" | "done") => {
    await callBackend("tasks_update", { taskId, status })
    refreshTasks()
  }

  const refreshMission = async (proj = project) => {
    if (!proj?.id) {
      setMission(null)
      return
    }
    const res = await callBackend("mission_get", { project_id: proj.id })
    if (res && !res.error) setMission(res)
  }

  const alignMission = async (message: string) => {
    if (!project?.id || !message.trim()) return null
    const res = await callBackend("mission_align", {
      project_id: project.id,
      project_name: project.name || "Project",
      message,
      token: localStorage.getItem("ai_token") || "",
      local_model: localStorage.getItem("local_llm_model") || "",
      folder: project.folder || "",
    })
    if (res && !res.error) {
      setMission((prev: any) => ({ ...(prev || {}), ...res }))
    }
    return res
  }

  const auditMission = async (proj = project) => {
    if (!proj?.id || !proj?.folder) return null
    const res = await callBackend("mission_audit", {
      project_id: proj.id,
      folder: proj.folder,
      token: localStorage.getItem("ai_token") || "",
      local_model: localStorage.getItem("local_llm_model") || "",
    })
    if (res && !res.error) {
      setMission((prev: any) => ({ ...(prev || {}), ...res }))
    }
    return res
  }

  useEffect(() => {
    if (!project?.id) return
    void refreshMission(project).then(() => void auditMission(project))
    const onUnload = () => {
      void callBackend("mission_audit", {
        project_id: project.id,
        folder: project.folder || "",
        token: localStorage.getItem("ai_token") || "",
        local_model: localStorage.getItem("local_llm_model") || "",
      })
    }
    window.addEventListener("beforeunload", onUnload)
    return () => window.removeEventListener("beforeunload", onUnload)
  }, [project?.id, project?.folder])

  const openDocPage = async (slug: string, path: string, highlights: string[] = []) => {
    if (!slug || !path) return
    const slugChanged = slug !== activeDocSlug
    setActiveDocSlug(slug)
    setActiveTab("docs")
    setAiHighlights(highlights)
    await handleOpenDocArticle(path, slug)
    if (slugChanged) {
      void handleSearchDocs("", "", slug)
    }
  }

  const analyzeError = async () => {
    if (!errorText.trim()) return
    const res = await callBackend("errors_analyze", {
      errorText,
      token: localStorage.getItem("ai_token") || "",
      local_model: localStorage.getItem("local_llm_model") || "",
      use_ai: true,
      folder: project?.folder || "",
    })
    if (res && !res.error) {
      const match = res.match?.logic === "ready" ? res.match.result : null
      if (match?.slug && match?.doc_path) {
        const guide = match.analysis
          ? ` — ${String(match.analysis).slice(0, 120)}`
          : match.guide_summary
            ? ` — ${String(match.guide_summary).slice(0, 110)}`
            : ""
        setErrorNote((match.title ? `${match.title} · ${match.slug}` : "Opened the matching page.") + guide)
        await openDocPage(match.slug, match.doc_path, Array.isArray(match.terms) ? match.terms : [])
      } else {
        setErrorNote(match?.analysis || match?.reason || "Saved. No installed page matched.")
      }
      refreshErrors()
    } else {
      setErrorNote(res?.error ? String(res.error) : "Could not save the error")
    }
  }

  const refreshDocs = async () => {
    const res = await callBackend("docs_installed")
    if (res && res.installed) {
      setInstalledDocs(res.installed)
      setActiveDocSlug((current) => (res.installed.includes(current) ? current : res.installed[0] || current))
    }
  }

  const refreshProjects = async () => {
    const res = await callBackend("projects_list")
    if (res && res.projects) setProjects(res.projects)
  }

  const refreshFiles = async (folder = project?.folder || "") => {
    const res = await callBackend("list_files", { subpath: folder })
    if (res && res.filepaths) {
      setFileList(res.filepaths)
    }
  }

  const chooseProject = (next: any) => {
    setProject(next)
    if (next) localStorage.setItem("rot_project", JSON.stringify(next))
    else localStorage.removeItem("rot_project")
    void refreshFiles(next?.folder || "")
  }

  const createProject = async (name: string, tags: string) => {
    const res = await callBackend("projects_add", { name, tags })
    if (res && !res.error) {
      chooseProject(res)
      void refreshProjects()
      const slug = Array.isArray(res.slugs) && res.slugs[0] ? String(res.slugs[0]) : ""
      setActiveTab("mission")
      if (slug) {
        setActiveDocSlug(slug)
        void callBackend("docs_download", { slug }).then(() => {
          void refreshDocs()
          void handleSearchDocs("", "", slug)
        })
      }
    }
    return res
  }

  const handleDownloadDoc = async () => {
    if (!downloadSlug.trim()) return
    await callBackend("docs_download", { slug: downloadSlug.trim() })
    setDownloadSlug("")
    refreshDocs()
  }

  const handleSearchDocs = async (query: string, typeName = "", slug = activeDocSlug) => {
    setDocQuery(query)
    if (typeName) setActiveDocType(typeName)
    if (!slug) return
    const res = await callBackend("docs_search", { slug, query, typeName })
    if (res && res.results) setDocSearchResults(res.results)
    if (res && res.types) setDocTypes(res.types)
    if (res && typeof res.active_type === "string") setActiveDocType(res.active_type)
  }

  const handleOpenDocArticle = async (path: string, slug?: string) => {
    const targetSlug = slug || activeDocSlug
    setCurrentDocTitle(path)
    const cacheKey = `${targetSlug}:${path}`
    const cached = docCacheRef.current.get(cacheKey)
    if (cached) {
      setDocHtml(cached.html)
      setDocEnhancement(cached.enhancement)
      if (Array.isArray(cached.enhancement?.highlights)) {
        setAiHighlights(cached.enhancement.highlights)
      }
      return
    }
    const res = await callBackend("docs_get", { slug: targetSlug, doc_path: path, docPath: path })
    if (res && res.html) {
      const enh = res.enhancement || null
      if (docCacheRef.current.size >= 60) {
        const firstKey = docCacheRef.current.keys().next().value
        if (firstKey) docCacheRef.current.delete(firstKey)
      }
      docCacheRef.current.set(cacheKey, { html: res.html, enhancement: enh })
      setDocHtml(res.html)
      setDocEnhancement(enh)
      if (Array.isArray(enh?.highlights)) {
        setAiHighlights(enh.highlights)
      }
    }
  }

  const enhanceCurrentDoc = async () => {
    if (!activeDocSlug || !currentDocTitle) return null
    const res = await callBackend("docs_enhance", {
      slug: activeDocSlug,
      doc_path: currentDocTitle,
      token: localStorage.getItem("ai_token") || "",
      local_model: localStorage.getItem("local_llm_model") || "",
      folder: project?.folder || "",
    })
    if (res && !res.error && res.enhancement) {
      setDocEnhancement(res.enhancement)
      if (Array.isArray(res.enhancement.highlights)) {
        setAiHighlights(res.enhancement.highlights)
      }
      const cacheKey = `${activeDocSlug}:${currentDocTitle}`
      const existing = docCacheRef.current.get(cacheKey)
      if (existing) {
        docCacheRef.current.set(cacheKey, { ...existing, enhancement: res.enhancement })
      }
    }
    return res
  }

  const applyAiActions = async (actions: any[]) => {
    const highlights: string[] = []
    let targetSlug = activeDocSlug
    let targetPath = ""
    for (const act of actions) {
      if (!act || typeof act !== "object") continue
      if (act.type === "open_doc" && act.path) {
        targetSlug = act.slug || activeDocSlug
        targetPath = act.path
      } else if (act.type === "highlight_text" && act.text) {
        highlights.push(String(act.text))
      } else if (act.type === "add_task" && act.title) {
        await callBackend("tasks_add", { title: String(act.title), detail: String(act.detail || ""), source: "ai" })
        void refreshTasks()
      }
    }
    if (targetPath) {
      await openDocPage(targetSlug, targetPath, highlights)
    } else if (highlights.length > 0) {
      setAiHighlights(highlights)
    }
  }

  const handleOpenFile = async (filename: string) => {
    setCurrentFile(filename)
    const res = await callBackend("read_file", { filename })
    if (res && res.content !== undefined) {
      setFileContent(res.content)
    }
  }

  const handleSaveFile = async () => {
    if (!currentFile) return
    const res = await callBackend("write_file", { file_path: currentFile, content: fileContent })
    setFileNote(res && !res.error ? "Saved to disk" : "Save failed")
    if (res && !res.error) {
      window.dispatchEvent(new Event("hackatime-file-saved"))
      void refreshFiles()
    }
  }

  const handleCreateFile = async (relName: string) => {
    const clean = relName.trim().replace(/^[/\\]+/, "")
    if (!clean) return
    const target = project?.folder && !clean.startsWith(project.folder)
      ? `${project.folder}/${clean}`
      : clean
    const res = await callBackend("write_file", { file_path: target, content: "" })
    if (res && !res.error) {
      await refreshFiles(project?.folder || "")
      setCurrentFile(target)
      setFileContent("")
      setFileNote(`Created ${clean}`)
    } else {
      setFileNote(res?.error ? String(res.error) : "Could not create file")
    }
  }

  const runCurrentFile = async () => {
    if (!currentFile) return
    setRunOutput(null)
    await handleSaveFile()
    const res = await callBackend("file_run_local", { path: currentFile })
    if (res && !res.error) {
      setRunOutput({
        ok: !!res.ok,
        stdout: String(res.stdout || ""),
        stderr: String(res.stderr || ""),
        exit_code: typeof res.exit_code === "number" ? res.exit_code : undefined,
      })
    } else {
      setRunOutput({ ok: false, stdout: "", stderr: String(res?.error || "Could not run file") })
    }
  }

  const startPracticeProject = async (templateId: string, customName = "") => {
    const res = await callBackend("practice_create", { template_id: templateId, name: customName })
    if (res && !res.error) {
      chooseProject(res)
      void refreshProjects()
      void refreshTasks()
      const slug = Array.isArray(res.slugs) && res.slugs[0] ? String(res.slugs[0]) : ""
      if (slug) {
        setActiveDocSlug(slug)
        void callBackend("docs_download", { slug }).then(() => {
          void refreshDocs()
          void handleSearchDocs("", "", slug)
        })
      }
      if (res.starter_file) {
        await handleOpenFile(String(res.starter_file))
      }
      setActiveTab("files")
    }
    return res
  }

  const stopAndRecord = async () => {
    const elapsed = timerSeconds
    setTimerRunning(false)
    setTimerSeconds(0)
    if (elapsed <= 0) {
      setSessionNote("")
      return
    }
    const res = await callBackend("session_record", {
      durationSeconds: elapsed,
      projectName: project?.name || "The Rule of Thumb",
    })
    if (res && !res.error) {
      setSessionNote(`Logged ${res.duration_seconds ?? elapsed}s to coding_sessions`)
      refreshStats()
      refreshSessions()
      refreshRule()
    } else {
      setSessionNote(res?.error ? String(res.error) : "Could not log session")
    }
  }

  const formatTimer = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600).toString().padStart(2, "0")
    const mins = Math.floor((totalSeconds % 3600) / 60).toString().padStart(2, "0")
    const secs = (totalSeconds % 60).toString().padStart(2, "0")
    return `${hrs}:${mins}:${secs}`
  }

  const openPage = (id: PageId) => {
    setActiveTab(id)
    if (id === "mission") {
      void refreshMission()
      void refreshTasks()
      void refreshRule()
      void refreshStats()
    }
    if (id === "dashboard") {
      void refreshStats()
      void refreshRule()
      void refreshSessions()
    }
    if (id === "docs") {
      void refreshDocs()
      void handleSearchDocs("")
    }
    if (id === "files") void refreshFiles()
    if (id === "tracker") {
      void refreshSessions()
      void refreshTelemetry()
    }
    if (id === "errors") void refreshErrors()
    if (id === "ai") {
      void refreshTasks()
      void refreshStats()
    }
  }

  return (
    <ErrorBoundary fallbackTitle="Application Error Restored Safely">
      <Console
        page={activeTab}
        onPage={openPage}
        chatOpen={chatOpen}
        setChatOpen={setChatOpen}
        sidecarLive={sidecarLive}
        stats={stats}
        installedDocs={installedDocs}
        activeDocSlug={activeDocSlug}
        setActiveDocSlug={setActiveDocSlug}
        docSearchResults={docSearchResults}
        docTypes={docTypes}
        activeDocType={activeDocType}
        docQuery={docQuery}
        downloadSlug={downloadSlug}
        setDownloadSlug={setDownloadSlug}
        docHtml={docHtml}
        currentDocTitle={currentDocTitle}
        docEnhancement={docEnhancement}
        aiHighlights={aiHighlights}
        enhanceCurrentDoc={enhanceCurrentDoc}
        applyAiActions={applyAiActions}
        aiProviders={aiProviders}
        mission={mission}
        alignMission={alignMission}
        auditMission={() => auditMission(project)}
        fileList={fileList}
        currentFile={currentFile}
        fileContent={fileContent}
        setFileContent={setFileContent}
        fileNote={fileNote}
        timerRunning={timerRunning}
        setTimerRunning={setTimerRunning}
        timerSeconds={timerSeconds}
        sessionNote={sessionNote}
        sessions={sessions}
        storedKeys={storedKeys}
        liveKeys={liveKeys}
        typingLogic={typingLogic}
        rule={rule}
        tasks={tasks}
        errorText={errorText}
        setErrorText={setErrorText}
        errorNote={errorNote}
        errorHistory={errorHistory}
        auditLogs={auditLogs}
        formatTimer={formatTimer}
        refreshDocs={refreshDocs}
        refreshFiles={refreshFiles}
        handleDownloadDoc={handleDownloadDoc}
        handleSearchDocs={handleSearchDocs}
        handleOpenDocArticle={handleOpenDocArticle}
        handleOpenFile={handleOpenFile}
        handleSaveFile={handleSaveFile}
        handleCreateFile={(name) => { void handleCreateFile(name) }}
        runCurrentFile={() => { void runCurrentFile() }}
        runOutput={runOutput}
        practiceTemplates={practiceTemplates}
        startPracticeProject={startPracticeProject}
        analyzeErrorText={(text) => { setErrorText(text); setActiveTab("errors") }}
        openDocPage={(slug, path) => { void openDocPage(slug, path) }}
        stopAndRecord={() => { void stopAndRecord() }}
        markTask={(id, status) => { void markTask(id, status) }}
        analyzeError={() => { void analyzeError() }}
        projects={projects}
        project={project}
        chooseProject={chooseProject}
        createProject={createProject}
        theme={theme}
        setTheme={setTheme}
      />
    </ErrorBoundary>
  )
}
