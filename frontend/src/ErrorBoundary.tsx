import React, { Component, type ErrorInfo, type ReactNode } from "react"

interface Props {
  children: ReactNode
  fallbackTitle?: string
}

interface State {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("ErrorBoundary caught an unhandled error:", error, errorInfo)
  }

  public reset = () => {
    this.setState({ hasError: false, error: null })
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full min-h-[320px] flex-col items-center justify-center p-8 text-center">
          <div className="rounded-3xl border border-[#ec3750]/30 bg-[#ec3750]/10 p-6 max-w-md shadow-2xl backdrop-blur-xl">
            <div className="text-3xl mb-3">🛡️</div>
            <h2 className="text-lg font-semibold text-white">
              {this.props.fallbackTitle || "Something went wrong in this view"}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-white/60">
              The application prevented a crash. Your local state, coding time, and files are safe.
            </p>
            {this.state.error?.message && (
              <pre className="mt-3 overflow-x-auto rounded-lg bg-black/50 p-2 font-mono text-[11px] text-[#ff8597] text-left">
                {this.state.error.message}
              </pre>
            )}
            <button
              type="button"
              onClick={this.reset}
              className="mt-4 rounded-full bg-[#ec3750] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#ff4760] transition-colors"
            >
              Reload View
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
