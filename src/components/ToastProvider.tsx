import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  kind: ToastKind;
  message: string;
}

interface ToastContextValue {
  showToast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, kind: ToastKind = 'info') => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), { id, kind, message }]);
      window.setTimeout(() => {
        dismiss(id);
      }, 4200);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed top-4 right-4 left-4 sm:left-auto z-50 flex flex-col gap-2 sm:max-w-sm"
      >
        {toasts.map((toast) => {
          const borderStyle =
            toast.kind === 'success'
              ? 'border-[#22C55E]/40 bg-[#050B28]/95'
              : toast.kind === 'error'
              ? 'border-[#EF4444]/50 bg-[#050B28]/95'
              : 'border-[#00E5FF]/40 bg-[#050B28]/95';

          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm text-[#F1F6FF] shadow-xl backdrop-blur-md ${borderStyle}`}
            >
              {toast.kind === 'success' && (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#22C55E]" />
              )}
              {toast.kind === 'error' && (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
              )}
              {toast.kind === 'info' && (
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#00E5FF]" />
              )}
              <p className="flex-1 leading-snug">{toast.message}</p>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-md text-[#F1F6FF]/60 hover:text-[#F1F6FF]"
                aria-label="ปิดการแจ้งเตือน"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};
