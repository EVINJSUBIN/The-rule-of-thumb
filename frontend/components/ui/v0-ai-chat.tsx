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

type ChatMessage = { role: "you" | "audit"; text: string; images?: string[]; source?: string }
type ChatThread = { id: string; title: string; messages: ChatMessage[] }
type PageJump = "mission" | "docs" | "files" | "errors" | "tracker" | "dashboard" | "ai"

function mentorReply(userText: string) {
    return [
        "I can point at the doc page and the file. I do not change the file.",
        "",
        "The cap is one third. After that share is used, I only show where to read and what you should type.",
        "",
        userText.trim().slice(0, 900),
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

function inlineMarks(text: string) {
    const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g)
    return parts.map((part, index) => {
        if (part.startsWith("**") && part.endsWith("**")) return <strong key={index} className="font-semibold text-white">{part.slice(2, -2)}</strong>
        if (part.startsWith("`") && part.endsWith("`")) return <code key={index} className="rounded bg-white/10 px-1 py-0.5 font-mono text-[0.9em] text-[#d7e8ff]">{part.slice(1, -1)}</code>
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return <em key={index}>{part.slice(1, -1)}</em>
        return <span key={index}>{part}</span>
    })
}

function MessageBody({ text }: { text: string }) {
    return (
        <div className="space-y-3">
            {splitBlocks(text).map((block, index) =>
                block.type === "code" ? (
                    <div key={index} className="overflow-hidden rounded-xl border border-white/10 bg-[#141822]">
                        <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[11px] text-white/50">
                            <span className="font-mono">{block.lang}</span>
                            <button
                                type="button"
                                className="rounded-full px-2 py-0.5 hover:bg-white/10 hover:text-white transition-colors"
                                onClick={() => { void navigator.clipboard.writeText(block.body) }}
                            >
                                Copy
                            </button>
                        </div>
                        <pre className="overflow-x-auto p-3 font-mono text-[13px] leading-6 text-white"><code>{block.body}</code></pre>
                    </div>
                ) : (
                    <div key={index} className="space-y-2 text-[15px] leading-7 text-[#d4d4d8]">
                        {block.body.trim().split("\n").map((line, lineIndex) => {
                            const item = line.match(/^\s*[-*]\s+(.*)$/)
                            if (item) return <p key={lineIndex} className="pl-4">{inlineMarks(item[1])}</p>
                            if (!line.trim()) return <div key={lineIndex} className="h-2" />
                            return <p key={lineIndex}>{inlineMarks(line)}</p>
                        })}
                    </div>
                )
            )}
        </div>
    )
}

export function VercelV0Chat({
    hint = "this project",
    projectName = "",
    folder = "",
    docSlug = "",
    docPath = "",
    onNavigate,
    onActions,
    variant = "screen",
    onClose,
    incomingNote = null,
}: {
    hint?: string
    projectName?: string
    folder?: string
    docSlug?: string
    docPath?: string
    onNavigate?: (page: PageJump) => void
    onActions?: (actions: any[]) => void
    variant?: "screen" | "ask"
    onClose?: () => void
    incomingNote?: { id: string; title: string; text: string } | null
}) {
    const [value, setValue] = useState("");
    const [threads, setThreads] = useState<ChatThread[]>([{ id: "start", title: "New chat", messages: [] }])
    const [activeId, setActiveId] = useState("start")
    const [collapsed, setCollapsed] = useState(false)
    const [images, setImages] = useState<string[]>([])
    const [isSending, setIsSending] = useState(false)
    const messagesEndRef = useRef<HTMLDivElement | null>(null)
    const activeRef = useRef(activeId)
    activeRef.current = activeId
    const active = threads.find((thread) => thread.id === activeId) || threads[0]
    const messages = collapsed ? active.messages.filter((message) => message.role === "audit").slice(-1) : active.messages
    const { textareaRef, adjustHeight } = useAutoResizeTextarea({
        minHeight: 44,
        maxHeight: 280,
    });
    const [composerHeight, setComposerHeight] = useState(44)

    const [notice, setNotice] = useState("Connects automatically to local agy / claude CLI, Ollama, or Gemini backup.")

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
    }, [messages.length, isSending])

    const fileTask = async (text: string, attached: string[] = []) => {
        const targetThreadId = activeRef.current
        // Show the user's message immediately so they see it right away!
        setThreads((current) => current.map((thread) => thread.id === targetThreadId ? {
            ...thread,
            title: thread.messages.length === 0 ? text.slice(0, 42) || "Image" : thread.title,
            messages: [
                ...thread.messages,
                { role: "you", text, images: attached },
            ],
        } : thread))
        setCollapsed(false)
        setImages([])
        setIsSending(true)

        try {
            const token = localStorage.getItem("ai_token") || ""
            const localModel = localStorage.getItem("local_llm_model") || ""
            const reply = await callBackend("assist_reply", {
                token,
                localModel,
                text,
                project: projectName,
                folder,
                docSlug,
                docPath,
            })
            const answer = reply?.error
                ? `Could not reach AI: ${String(reply.error)}`
                : (reply?.text || mentorReply(text))
            if (reply?.notice) setNotice(String(reply.notice))
            if (Array.isArray(reply?.actions) && reply.actions.length > 0 && onActions) {
                onActions(reply.actions)
            }
            setThreads((current) => current.map((thread) => thread.id === targetThreadId ? {
                ...thread,
                messages: [
                    ...thread.messages,
                    { role: "audit", text: answer, source: reply?.source || "offline" },
                ],
            } : thread))
        } finally {
            setIsSending(false)
        }
    }

    const closeThread = (id: string) => {
        setThreads((current) => {
            const next = current.filter((thread) => thread.id !== id)
            if (next.length === 0) {
                const fresh = { id: String(Date.now()), title: "New chat", messages: [] }
                setActiveId(fresh.id)
                return [fresh]
            }
            if (id === activeRef.current) setActiveId(next[0].id)
            return next
        })
    }

    useEffect(() => {
        const onAsk = (event: Event) => {
            const text = (event as CustomEvent<string>).detail
            if (text) void fileTask(text)
        }
        window.addEventListener("rule-of-thumb-ask", onAsk)
        return () => window.removeEventListener("rule-of-thumb-ask", onAsk)
    }, [projectName])

    useEffect(() => {
        if (!incomingNote?.id) return
        const id = activeRef.current
        setThreads((current) => current.map((thread) => thread.id === id ? {
            ...thread,
            title: thread.messages.length === 0 ? incomingNote.title : thread.title,
            messages: [...thread.messages, { role: "audit", text: incomingNote.text }],
        } : thread))
        setCollapsed(false)
    }, [incomingNote?.id])

    const send = () => {
        const text = value.trim()
        if (!text && images.length === 0) return
        const attached = images
        setValue("")
        adjustHeight(true)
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
                        <div className="text-sm font-semibold text-white">Ask</div>
                        <div className="text-[11px] text-white/45">About {hint}</div>
                    </div>
                    <button type="button" onClick={onClose} className="rounded-full px-3 py-1 text-xs text-white/70 hover:bg-white/10 transition-colors">
                        Close
                    </button>
                </div>
            )}
            <div className={cn("min-h-0 flex-1 overflow-y-auto", screen ? "px-4 py-4" : "px-3 py-2")}>
                <div className={cn("mx-auto flex w-full flex-col gap-6", screen ? "max-w-3xl" : "max-w-none")}>
                    {messages.length === 0 && (
                        <p className="pt-8 text-[15px] leading-7 text-white/45">
                            {notice} A click in the file list drops a plain-English note into this thread.
                        </p>
                    )}
                    {messages.map((message, index) => (
                        message.role === "you" ? (
                            <div key={index} className="flex justify-end">
                                <div className="max-w-[80%] rounded-2xl border border-[var(--border,rgba(255,255,255,0.1))] bg-[var(--bg-card,#1a1f2c)] px-4 py-2.5 text-[15px] leading-7 text-[var(--text-bright,#ffffff)] shadow-md">
                                    {message.images?.map((src) => (
                                        <img key={src.slice(0, 32)} src={src} alt="" className="mb-2 max-h-40 rounded-xl" />
                                    ))}
                                    <p className="whitespace-pre-wrap">{message.text}</p>
                                </div>
                            </div>
                        ) : (
                            <div key={index} className="text-left">
                                <div className="mb-2 flex items-center gap-2 text-[11px] font-mono text-[var(--text-muted,#71717a)]">
                                    <span>Assist</span>
                                    {message.source && <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/70">{message.source}</span>}
                                </div>
                                <MessageBody text={message.text} />
                            </div>
                        )
                    ))}
                    {isSending && (
                        <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-white/75">
                            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/20 border-t-[var(--accent,#d62839)]" />
                            <span>Processing via local AI (`agy` / `claude` / Ollama / Gemini)…</span>
                        </div>
                    )}
                    <div ref={messagesEndRef} />
                </div>
            </div>
            <div className={cn("mx-auto w-full", screen ? "max-w-3xl px-6 pb-4 pt-1" : "px-3 pb-3 pt-1")}>
                <div
                    role="separator"
                    aria-label="Resize the composer"
                    className="mx-auto mb-2.5 h-1 w-12 cursor-ns-resize rounded-full bg-white/20 hover:bg-[var(--accent,#ec3750)] transition-colors"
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
                    <div className="mb-2 flex items-center gap-1.5">
                        <span className="rounded-full bg-white/5 px-2.5 py-1 text-[11px] text-white/55">{notice.startsWith("Gemini is on") ? "Gemini on" : "Gemini off"}</span>
                        <button
                            type="button"
                            onClick={() => {
                                const id = String(Date.now())
                                setThreads((current) => [{ id, title: "New chat", messages: [] }, ...current].slice(0, 8))
                                setActiveId(id)
                                setValue("")
                                setCollapsed(false)
                            }}
                            className="rounded-full bg-[var(--accent,#ec3750)] hover:opacity-90 px-3 py-1 text-[11px] font-medium text-white transition-opacity shadow-sm"
                        >
                            New chat
                        </button>
                        <button
                            type="button"
                            onClick={() => setCollapsed((open) => !open)}
                            className="rounded-full border border-white/10 px-3 py-1 text-[11px] text-white/80"
                        >
                            {collapsed ? "Show thread" : "File note"}
                        </button>
                        {threads.filter((thread) => thread.messages.length > 0 || threads.length > 1).map((thread) => (
                            <span key={thread.id} className={`inline-flex items-center rounded-full ${thread.id === activeId ? "bg-white text-black" : "border border-white/10 text-white/70"}`}>
                                <button type="button" onClick={() => { setActiveId(thread.id); setCollapsed(false) }} className="max-w-[8rem] truncate px-2.5 py-1 text-[11px]">{thread.title}</button>
                                <button type="button" aria-label={`Close ${thread.title}`} onClick={() => closeThread(thread.id)} className="pr-2 text-[11px]">×</button>
                            </span>
                        ))}
                    </div>
                )}
                {images.length > 0 && (
                    <div className="mb-2 flex gap-2">
                        {images.map((src) => <img key={src.slice(0, 24)} src={src} alt="" className="h-12 w-12 rounded-xl object-cover" />)}
                    </div>
                )}
                {onNavigate && (
                    <div className="mb-2.5 flex items-center gap-1.5">
                        <button type="button" onClick={() => onNavigate("docs")} className="rounded-full border border-[var(--border,rgba(255,255,255,0.1))] bg-[var(--bg-surface,#141822)] hover:border-[var(--accent,#ec3750)] px-3 py-1 text-[11px] text-[var(--text,#d4d4d8)] transition-colors">Docs</button>
                        <button type="button" onClick={() => onNavigate("files")} className="rounded-full border border-[var(--border,rgba(255,255,255,0.1))] bg-[var(--bg-surface,#141822)] hover:border-[var(--accent,#ec3750)] px-3 py-1 text-[11px] text-[var(--text,#d4d4d8)] transition-colors">Workspace</button>
                        <button type="button" onClick={() => onNavigate("errors")} className="rounded-full border border-[var(--border,rgba(255,255,255,0.1))] bg-[var(--bg-surface,#141822)] hover:border-[var(--accent,#ec3750)] px-3 py-1 text-[11px] text-[var(--text,#d4d4d8)] transition-colors">Errors</button>
                    </div>
                )}
                <form
                    className="flex items-center gap-1 rounded-2xl bg-[#1a1f2c] px-2 py-1.5 focus-within:ring-1 focus-within:ring-[#ec3750]/70"
                    onSubmit={(event) => { event.preventDefault(); send() }}
                >
                    <label className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/60 hover:bg-white/10 transition-colors">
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
                            "max-h-[160px] min-h-0 flex-1 resize-none rounded-xl border-0 bg-transparent px-2 py-1.5 text-[14px] leading-6 text-white",
                            "focus-visible:ring-0 focus-visible:ring-offset-0",
                            "placeholder:text-white/35"
                        )}
                    />
                    <button
                        type="submit"
                        disabled={isSending}
                        aria-label="Send"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent,#d62839)] text-white hover:opacity-90 disabled:opacity-50"
                    >
                        {isSending ? (
                            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                        ) : (
                            <ArrowUpIcon className="h-4 w-4" />
                        )}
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
