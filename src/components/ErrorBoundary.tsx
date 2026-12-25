import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'حدث خطأ غير متوقع أثناء عرض الصفحة',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI ErrorBoundary:', error, info);
  }

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        dir="rtl"
        className="flex min-h-screen items-center justify-center bg-[#080B10] px-4 text-[#E6EDF3]"
      >
        <div className="w-full max-w-md rounded-xl border border-[#273244] bg-[#10151E] p-6 text-center space-y-4">
          <h1 className="text-lg font-semibold text-[#F8FAFC]">حدث خطأ غير متوقع</h1>
          <p className="text-sm leading-relaxed text-[#94A3B8]">
            تعذر عرض هذه الصفحة مؤقتاً. يمكنك إعادة تحميل التطبيق للمتابعة.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-[42px] items-center justify-center rounded-lg bg-[#2DD4BF] px-5 text-sm font-semibold text-[#042F2E] hover:bg-[#5EEAD4] cursor-pointer"
          >
            إعادة تحميل الصفحة
          </button>
        </div>
      </div>
    );
  }
}
