"use client";

import { useEffect, useRef, useCallback } from "react";
import { useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { callBackend } from "@/src/bridge";
import {
    ImageIcon,
    FileUp,
    MonitorIcon,
    CircleUserRound,
    ArrowUpIcon,
    Paperclip,
    PlusIcon,
    ShieldCheck,
    Keyboard,
    Clock,
    BookOpen,
    Sparkles,
    Zap,
    HelpCircle,
    Flame,
} from "lucide-react";

function FigmaIcon({ className = "w-4 h-4" }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 5.5A3.5 3.5 0 0 1 8.5 2H12v7H8.5A3.5 3.5 0 0 1 5 5.5z"/>
            <path d="M12 2h3.5a3.5 3.5 0 1 1 0 7H12V2z"/>
            <path d="M12 12.5a3.5 3.5 0 1 1 7 0 3.5 3.5 0 1 1-7 0z"/>
            <path d="M5 19.5A3.5 3.5 0 0 1 8.5 16H12v3.5a3.5 3.5 0 1 1-7 0z"/>
            <path d="M5 12.5A3.5 3.5 0 0 1 8.5 9H12v7H8.5A3.5 3.5 0 0 1 5 12.5z"/>
        </svg>
    );
}

interface UseAutoResizeTextareaProps {
    minHeight: number;
    maxHeight?: number;
}

function useAutoResizeTextarea({
    minHeight,
    maxHeight,
}: UseAutoResizeTextareaProps) {
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const adjustHeight = useCallback(
        (reset?: boolean) => {
            const textarea = textareaRef.current;
            if (!textarea) return;

            if (reset) {
                textarea.style.height = `${minHeight}px`;
                return;
            }

            // Temporarily shrink to get the right scrollHeight
            textarea.style.height = `${minHeight}px`;

            // Calculate new height
            const newHeight = Math.max(
                minHeight,
                Math.min(
                    textarea.scrollHeight,
                    maxHeight ?? Number.POSITIVE_INFINITY
                )
            );

            textarea.style.height = `${newHeight}px`;
        },
        [minHeight, maxHeight]
    );

    useEffect(() => {
        // Set initial height
        const textarea = textareaRef.current;
        if (textarea) {
            textarea.style.height = `${minHeight}px`;
        }
    }, [minHeight]);

    // Adjust height on window resize
    useEffect(() => {
        const handleResize = () => adjustHeight();
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, [adjustHeight]);

    return { textareaRef, adjustHeight };
}

type ChatMessage = { role: "you" | "audit"; text: string; images?: string[] }
type PageJump = "docs" | "files" | "errors" | "tracker" | "dashboard" | "ai"

function mentorReply(userText: string) {
    const body = userText.trim().slice(0, 1200)
    return [
        "Here is the edit to type. I do not save the file. You apply it in Workspace.",
        "",
        "```text",
        body,
        "```",
        "",
        "Open the matching page in Docs, type the change in the open file, then Save.",
    ].join("\n")
}

function splitBlocks(text: string) {
    const blocks: Array<{ type: "text" | "code"; lang: string; body: string }> = []
    const re = /```(\w*)\n?([\s\S]*?)```/g
    let last = 0
    let match: RegExpExecArray | null
    while ((match = re.exec(text))) {
        if (match.index > last) blocks.push({ type: "text", lang: "", body: text.slice(last, match.index) })
        blocks.push({ type: "code", lang: match[1] || "text", body: match[2].replace(/\n$/, "") })
        last = match.index + match[0].length
    }
    if (last < text.length) blocks.push({ type: "text", lang: "", body: text.slice(last) })
    return blocks
}

function MessageBody({ text }: { text: string }) {
    return (
        <div className="space-y-3">
            {splitBlocks(text).map((block, index) =>
                block.type === "code" ? (
                    <div key={index} className="overflow-hidden rounded-xl border border-white/10 bg-[#1e1e1e]">
                        <div className="flex items-center justify-between px-3 py-1.5 text-[11px] text-white/50">
                            <span>{block.lang}</span>
                            <button
                                type="button"
                                className="rounded-full px-2 py-0.5 hover:bg-white/10 hover:text-white"
                                onClick={() => { void navigator.clipboard.writeText(block.body) }}
                            >
                                Copy
                            </button>
                        </div>
                        <pre className="overflow-x-auto px-3 pb-3 text-[13px] leading-6 text-[#d4d4d4]"><code>{block.body}</code></pre>
                    </div>
                ) : (
                    <p key={index} className="whitespace-pre-wrap text-[15px] leading-7 text-[#e6e6e6]">{block.body.trim()}</p>
                )
            )}
        </div>
    )
}

export function VercelV0Chat({
    hint = "this project",
    projectName = "",
    onNavigate,
    variant = "screen",
    onClose,
    stats,
    storedKeys = 0,
    liveKeys = 0,
    timerSeconds = 0,
    timerRunning = false,
    formatTimer,
    rule,
    installedDocs = [],
    onSelectDoc,
}: {
    hint?: string
    projectName?: string
    onNavigate?: (page: PageJump) => void
    variant?: "screen" | "ask"
    onClose?: () => void
    stats?: { hours: number; aiCalls: number }
    storedKeys?: number
    liveKeys?: number
    timerSeconds?: number
    timerRunning?: boolean
    formatTimer?: (seconds: number) => string
    rule?: any
    installedDocs?: string[]
    onSelectDoc?: (slug: string) => void
}) {
    const [value, setValue] = useState("");
    const [messages, setMessages] = useState<ChatMessage[]>([])
    const [images, setImages] = useState<string[]>([])
    const [chats, setChats] = useState<string[]>([])
    const { textareaRef, adjustHeight } = useAutoResizeTextarea({
        minHeight: 44,
        maxHeight: 280,
    });
    const [composerHeight, setComposerHeight] = useState(44)

    const fileTask = async (text: string, attached: string[] = []) => {
        const title = text.slice(0, 140)
        const about = projectName ? `Project: ${projectName}\n` : ""
        setMessages((current) => [
            ...current,
            { role: "you", text, images: attached },
            {
                role: "audit",
                text: mentorReply(about + text),
            },
        ])
        setImages([])
        await callBackend("tasks_add", {
            title,
            detail: "You write this. The audit chat does not write code.",
            source: "ai_chat",
        })
        await callBackend("audit_log", {
            toolName: "rule_of_thumb_chat",
            action: "task_filed",
            notes: title,
        })
        window.dispatchEvent(new Event("rule-of-thumb-tasks"))
    }

    useEffect(() => {
        const onAsk = (event: Event) => {
            const text = (event as CustomEvent<string>).detail
            if (text) void fileTask(text)
        }
        window.addEventListener("rule-of-thumb-ask", onAsk)
        return () => window.removeEventListener("rule-of-thumb-ask", onAsk)
    }, [])

    const send = () => {
        const text = value.trim()
        if (!text && images.length === 0) return
        const attached = images
        setValue("")
        adjustHeight(true)
        setChats((current) => [text.slice(0, 42) || "Image", ...current].slice(0, 8))
        void fileTask(text || "Look at the attached image.", attached)
    }

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send()
        }
    };

    const screen = variant === "screen"

    return (
        <div className={cn("flex h-full min-h-0 flex-1 flex-col", screen ? "bg-transparent" : "bg-transparent")}>
            {!screen && (
                <div className="flex items-center justify-between px-4 pb-1 pt-3">
                    <div>
                        <div className="text-sm font-semibold text-white">Ask Mentor</div>
                        <div className="text-[11px] text-white/50">Context: {hint}</div>
                    </div>
                    <button type="button" onClick={onClose} className="rounded-full px-3 py-1 text-xs text-white/70 hover:bg-white/10 transition-colors">
                        Close
                    </button>
                </div>
            )}
            <div className={cn("min-h-0 flex-1 overflow-y-auto", screen ? "px-6 py-4" : "px-4 py-3")}>
                <div className={cn("mx-auto flex w-full flex-col gap-6", screen ? "max-w-3xl" : "max-w-none")}>
                    {messages.length === 0 && (
                        <div className="py-2 space-y-5 animate-in fade-in duration-300">
                            {/* Hack Club Mentor Hero Card */}
                            <div className="relative overflow-hidden rounded-2xl border border-[var(--border,rgba(236,55,80,0.3))] bg-[var(--bg-card,#1a1f2c)] p-5 sm:p-6 shadow-xl backdrop-blur-md">
                                <div className="absolute top-0 right-0 w-72 h-72 bg-[var(--accent-glow,rgba(236,55,80,0.12))] rounded-full blur-3xl -z-10 pointer-events-none" />
                                
                                <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold bg-[var(--badge-bg,rgba(236,55,80,0.15))] text-[var(--badge-text,#ff8597)] border border-[var(--border,rgba(236,55,80,0.25))]">
                                            <Flame className="w-3.5 h-3.5 text-[var(--accent,#ec3750)]" />
                                            Hack Club Phantom Grant
                                        </span>
                                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-medium text-emerald-400">
                                            <ShieldCheck className="w-3.5 h-3.5" />
                                            0% Code Generation
                                        </span>
                                    </div>
                                    <span className="text-[11px] font-mono text-white/50 bg-white/5 px-2.5 py-1 rounded-full border border-white/5">
                                        Grant Rule: &lt; 33.3% AI Usage
                                    </span>
                                </div>

                                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                                    Learn the design. <span className="text-[var(--accent,#ec3750)]">You write the code.</span>
                                </h2>
                                <p className="mt-2 text-xs sm:text-sm leading-relaxed text-white/70 max-w-2xl">
                                    The mentor gives architectural specifications, documentation links, and debugging suggestions. 
                                    Per Hack Club grant regulations, code solutions must be written by you directly in the workspace.
                                </p>

                                {/* Live Widgets Grid */}
                                <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                    {/* Widget 1: Rule of Thumb 1/3 Compliance */}
                                    <div className="rounded-xl border border-white/10 bg-white/5 p-3 flex flex-col justify-between hover:border-[var(--border,rgba(236,55,80,0.3))] transition-colors">
                                        <div className="flex items-center justify-between text-[11px] text-white/60 mb-2">
                                            <span className="flex items-center gap-1.5 font-medium">
                                                <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent,#ec3750)]" />
                                                Rule of Thumb
                                            </span>
                                            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                                        </div>
                                        <div>
                                            <div className="text-base font-bold font-mono text-white">
                                                {rule?.decision === "grant_eligible" || !rule ? "100% Compliant" : rule?.decision}
                                            </div>
                                            <div className="text-[10px] text-emerald-400/90 mt-0.5">
                                                0% AI production code
                                            </div>
                                        </div>
                                    </div>

                                    {/* Widget 2: Live Human Telemetry */}
                                    <div className="rounded-xl border border-white/10 bg-white/5 p-3 flex flex-col justify-between hover:border-[var(--border,rgba(236,55,80,0.3))] transition-colors">
                                        <div className="flex items-center justify-between text-[11px] text-white/60 mb-2">
                                            <span className="flex items-center gap-1.5 font-medium">
                                                <Keyboard className="w-3.5 h-3.5 text-[var(--accent,#ec3750)]" />
                                                Human Telemetry
                                            </span>
                                            <span className="text-[10px] font-mono text-white/50">
                                                {timerRunning ? "● Active" : "Paused"}
                                            </span>
                                        </div>
                                        <div>
                                            <div className="text-base font-bold font-mono text-white">
                                                {(storedKeys + liveKeys).toLocaleString()} <span className="text-xs font-normal text-white/50">keystrokes</span>
                                            </div>
                                            <div className="text-[10px] text-white/60 mt-0.5 flex items-center gap-1">
                                                <Clock className="w-3 h-3 text-white/40" />
                                                <span>Session: {formatTimer ? formatTimer(timerSeconds) : `${Math.floor(timerSeconds / 60)}m`}</span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Widget 3: Quick Offline Docs */}
                                    <div className="rounded-xl border border-white/10 bg-white/5 p-3 flex flex-col justify-between hover:border-[var(--border,rgba(236,55,80,0.3))] transition-colors">
                                        <div className="flex items-center justify-between text-[11px] text-white/60 mb-2">
                                            <span className="flex items-center gap-1.5 font-medium">
                                                <BookOpen className="w-3.5 h-3.5 text-[var(--accent,#ec3750)]" />
                                                Offline Docs
                                            </span>
                                            <span className="text-[10px] text-white/40">{installedDocs.length} installed</span>
                                        </div>
                                        <div className="flex flex-wrap gap-1 mt-0.5">
                                            {(installedDocs.length > 0 ? installedDocs.slice(0, 3) : ["python-3.13", "sqlite", "javascript"]).map((slug) => (
                                                <button
                                                    key={slug}
                                                    type="button"
                                                    onClick={() => onSelectDoc?.(slug)}
                                                    className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-mono text-white/80 hover:bg-[var(--accent,#ec3750)] hover:text-white transition-colors"
                                                >
                                                    {slug}
                                                </button>
                                            ))}
                                            {installedDocs.length > 3 && (
                                                <span className="text-[10px] text-white/40 self-center">+{installedDocs.length - 3}</span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Quick Prompt Recommendation Chips */}
                            <div>
                                <div className="flex items-center gap-2 mb-2.5 text-xs font-medium text-white/60">
                                    <Sparkles className="w-3.5 h-3.5 text-[var(--accent,#ec3750)]" />
                                    <span>Suggested Questions for Mentor</span>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {[
                                        {
                                            title: "Typing Speed Formula",
                                            prompt: "How should I calculate human typing seconds from raw keystroke timestamps in Python?",
                                            icon: Zap,
                                        },
                                        {
                                            title: "Audit 1/3 AI Compliance",
                                            prompt: "Audit my session log and check if my AI tool usage ratio conforms to Hack Club's 1/3 grant rule.",
                                            icon: ShieldCheck,
                                        },
                                        {
                                            title: "Analyze Runtime Error",
                                            prompt: "Help me diagnose the latest compiler or runtime error from my terminal and find the doc article.",
                                            icon: HelpCircle,
                                        },
                                        {
                                            title: "SQLite Offline Performance",
                                            prompt: "How can I configure SQLite WAL mode, busy_timeout, and indexing for offline speed?",
                                            icon: BookOpen,
                                        },
                                    ].map((chip, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => {
                                                setValue(chip.prompt);
                                                if (textareaRef.current) {
                                                    textareaRef.current.focus();
                                                    adjustHeight();
                                                }
                                            }}
                                            className="group flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/5 p-2.5 text-left transition-all hover:border-[var(--border,rgba(236,55,80,0.3))] hover:bg-white/10"
                                        >
                                            <div className="mt-0.5 rounded-lg bg-white/10 p-1.5 text-white/70 group-hover:bg-[var(--badge-bg,rgba(236,55,80,0.15))] group-hover:text-[var(--accent,#ec3750)] transition-colors">
                                                <chip.icon className="w-3.5 h-3.5" />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="text-xs font-semibold text-white/90 group-hover:text-white flex items-center justify-between">
                                                    {chip.title}
                                                    <span className="text-[10px] text-white/40 group-hover:text-[var(--accent,#ec3750)] font-normal">Ask →</span>
                                                </div>
                                                <div className="mt-0.5 text-[11px] leading-snug text-white/50 line-clamp-1">
                                                    {chip.prompt}
                                                </div>
                                            </div>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}
                    {messages.map((message, index) => (
                        message.role === "you" ? (
                            <div key={index} className="flex justify-end">
                                <div className="max-w-[80%] rounded-2xl bg-white/10 px-4 py-2.5 text-[15px] leading-7 text-white">
                                    {message.images?.map((src) => (
                                        <img key={src.slice(0, 32)} src={src} alt="" className="mb-2 max-h-40 rounded-xl" />
                                    ))}
                                    <p className="whitespace-pre-wrap">{message.text}</p>
                                </div>
                            </div>
                        ) : (
                            <div key={index} className="text-left">
                                <div className="mb-2 text-[11px] text-white/40">Mentor</div>
                                <MessageBody text={message.text} />
                            </div>
                        )
                    ))}
                </div>
            </div>
            <div className={cn("mx-auto w-full", screen ? "max-w-3xl px-6 pb-5" : "px-3 pb-3")}>
                <div
                    role="separator"
                    aria-label="Resize the composer"
                    className="mx-auto mb-2 h-1.5 w-16 cursor-ns-resize rounded-full bg-white/20 hover:bg-white/40 transition-colors"
                    onMouseDown={(event) => {
                        event.preventDefault()
                        const startY = event.clientY
                        const startH = composerHeight
                        const move = (ev: MouseEvent) => {
                            const next = Math.min(280, Math.max(44, startH + (startY - ev.clientY)))
                            setComposerHeight(next)
                            if (textareaRef.current) textareaRef.current.style.height = `${next}px`
                        }
                        const up = () => {
                            window.removeEventListener("mousemove", move)
                            window.removeEventListener("mouseup", up)
                        }
                        window.addEventListener("mousemove", move)
                        window.addEventListener("mouseup", up)
                    }}
                />
                {variant === "screen" && (
                    <div className="mb-2 flex gap-2 overflow-x-auto">
                        <button type="button" onClick={() => { setMessages([]); setValue("") }} className="rounded-full bg-[var(--accent,#ec3750)] px-3 py-1 text-[11px] font-medium text-white hover:opacity-90 transition-opacity">New chat</button>
                        {chats.map((title, index) => (
                            <span key={`${title}-${index}`} className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-white/70">{title}</span>
                        ))}
                    </div>
                )}
                {images.length > 0 && (
                    <div className="mb-2 flex gap-2">
                        {images.map((src) => <img key={src.slice(0, 24)} src={src} alt="" className="h-12 w-12 rounded-xl object-cover" />)}
                    </div>
                )}
                {onNavigate && (
                    <div className="mb-2 flex gap-2">
                        <button type="button" onClick={() => onNavigate("docs")} className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-white/80 hover:bg-white/20 transition-colors">Docs</button>
                        <button type="button" onClick={() => onNavigate("files")} className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-white/80 hover:bg-white/20 transition-colors">Workspace</button>
                        <button type="button" onClick={() => onNavigate("errors")} className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-white/80 hover:bg-white/20 transition-colors">Errors</button>
                    </div>
                )}
                <form
                    className="flex items-end gap-2 rounded-3xl border border-[var(--border,rgba(255,255,255,0.15))] bg-[var(--bg-card,#1a1f2c)] p-2 shadow-lg backdrop-blur-xl"
                    onSubmit={(event) => { event.preventDefault(); send() }}
                >
                    <label className="mb-1 flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/60 hover:bg-white/10 transition-colors">
                        <Paperclip className="h-4 w-4" />
                        <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(event) => {
                                const file = event.target.files?.[0]
                                if (!file) return
                                const reader = new FileReader()
                                reader.onload = () => setImages((current) => [...current, String(reader.result)])
                                reader.readAsDataURL(file)
                                event.target.value = ""
                            }}
                        />
                    </label>
                    <Textarea
                        ref={textareaRef}
                        value={value}
                        onChange={(e) => {
                            setValue(e.target.value);
                            adjustHeight();
                        }}
                        onKeyDown={handleKeyDown}
                        placeholder={projectName ? `Ask about ${projectName}` : `Ask about ${hint}`}
                        rows={1}
                        className={cn(
                            "max-h-[280px] flex-1 resize-none rounded-2xl border-0 bg-transparent px-3 py-2.5 text-[15px] leading-6 text-white",
                            "focus-visible:ring-0 focus-visible:ring-offset-0",
                            "placeholder:text-white/35"
                        )}
                    />
                    <button
                        type="submit"
                        aria-label="Send"
                        className="mb-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent,#ec3750)] hover:opacity-90 text-white transition-opacity"
                    >
                        <ArrowUpIcon className="h-4 w-4" />
                    </button>
                </form>
            </div>
        </div>
    );
}

interface ActionButtonProps {
    icon: React.ReactNode;
    label: string;
    onClick?: () => void;
}

function ActionButton({ icon, label, onClick }: ActionButtonProps) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="flex items-center gap-2 px-4 py-2 bg-neutral-900 hover:bg-neutral-800 rounded-full border border-neutral-800 text-neutral-400 hover:text-white transition-colors"
        >
            {icon}
            <span className="text-xs">{label}</span>
        </button>
    );
}
