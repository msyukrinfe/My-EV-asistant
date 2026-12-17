import React from 'react';
import { AlertOctagon, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'เกิดข้อผิดพลาดที่ไม่คาดคิด',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'ระบบพบข้อผิดพลาดชั่วคราวในการแสดงผล กรุณารีโหลดหน้าเว็บ';
      if (this.state.errorMessage.includes('Missing or insufficient permissions')) {
        friendly =
          'สิทธิ์การเข้าถึงข้อมูลถูกปฏิเสธ กรุณาตรวจสอบว่าบัญชี Google ของคุณตรงกับเจ้าของระบบและยืนยันอีเมลแล้ว';
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-[#020617] p-6 text-[#F1F6FF]">
          <div className="w-full max-w-md rounded-2xl border border-[#EF4444]/35 bg-[#050B28] p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#EF4444]/15 text-[#EF4444]">
              <AlertOctagon className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-semibold">เกิดข้อผิดพลาดในระบบ</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#F1F6FF]/75">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#00E5FF] px-5 py-2.5 text-sm font-semibold text-[#020617]"
            >
              <RotateCcw className="h-4 w-4" />
              โหลดหน้าใหม่
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
