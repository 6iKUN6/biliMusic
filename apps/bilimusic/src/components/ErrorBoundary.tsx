import { Component, type ErrorInfo, type ReactNode } from 'react';
import { biliApi } from '../lib/tauri';
import { copyToClipboard } from '../lib/clipboard';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  copied: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      copied: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error.message || '未知界面异常',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const details = `${error.name}: ${error.message}\n${error.stack ?? ''}\nComponentStack:${info.componentStack ?? ''}`;
    void biliApi.appendDiagnosticLog('ERROR', 'react-boundary', details).catch(() => {});
  }

  private handleCopyReport = async () => {
    try {
      const report = await biliApi.getDiagnosticReport();
      const ok = await copyToClipboard(report);
      if (ok) {
        this.setState({ copied: true });
        window.setTimeout(() => this.setState({ copied: false }), 2200);
      }
    } catch {
      // ignore
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-[var(--bm-bg-base)] p-6 text-center text-[var(--bm-text-primary)]">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--bm-border)] bg-[var(--bm-bg-elevated)] p-6 shadow-lg">
          <h2 className="text-base font-semibold">界面遇到了一个小问题</h2>
          <p className="rounded-xl bg-[var(--bm-bg-surface)] p-3 text-left font-mono text-xs text-[var(--bm-text-secondary)] break-all">
            {this.state.errorMessage}
          </p>
          <p className="text-xs text-[var(--bm-text-muted)]">
            异常信息已自动记录到本地诊断日志，不会上传到任何第三方服务器。
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void this.handleCopyReport()}
              className="rounded-xl border border-[var(--bm-border)] bg-[var(--bm-bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--bm-text-secondary)] hover:text-[var(--bm-text-primary)] cursor-pointer"
            >
              {this.state.copied ? '已复制诊断日志' : '复制诊断日志'}
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-[var(--bm-brand)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 cursor-pointer"
            >
              重新加载
            </button>
          </div>
        </div>
      </div>
    );
  }
}
