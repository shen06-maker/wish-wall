import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let message = '連線許願牆時發生問題，請稍後再試。';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed?.error?.toLowerCase().includes('quota')) {
        message = '今日免費資料庫額度已用盡，將於隔日重置。';
      }
    } catch {
      if (error.message && error.message.length < 120) {
        message = error.message;
      }
    }
    return { hasError: true, message };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F5F2EB] flex items-center justify-center p-6">
          <div className="editorial-composer-shadow max-w-md w-full border border-[#1B1816] bg-[#FCFAF7] p-8 text-center">
            <h1 className="font-serif text-2xl font-black text-[#1B1816] mb-3">
              許願牆暫時連線中斷
            </h1>
            <p className="text-sm leading-relaxed text-[#1B1816]/65 mb-6">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 border border-[#1B1816] bg-[#1B1816] text-[#F5F2EB] text-sm font-bold hover:bg-[#B93822] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B93822] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FCFAF7] whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              重新整理
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
