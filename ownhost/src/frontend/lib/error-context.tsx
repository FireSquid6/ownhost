import { createContext, useContext, useState, useCallback } from "react";
import { X } from "lucide-react";

interface ErrorToast {
  id: number;
  message: string;
}

const ErrorContext = createContext<((message: string) => void) | null>(null);

export function usePushError() {
  const ctx = useContext(ErrorContext);
  if (ctx === null) throw new Error("usePushError must be used inside ErrorProvider");
  return ctx;
}

function ErrorDisplay({ toasts, onDismiss }: { toasts: ErrorToast[]; onDismiss: (id: number) => void }) {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full">
      {toasts.map((toast) => (
        <div key={toast.id} className="alert alert-error shadow-lg flex items-start gap-2">
          <span className="flex-1 text-sm">{toast.message}</span>
          <button
            className="btn btn-ghost btn-xs shrink-0"
            onClick={() => onDismiss(toast.id)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function ErrorProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ErrorToast[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushError = useCallback((message: string) => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, message }]);
    setTimeout(() => dismiss(id), 5000);
  }, [dismiss]);

  return (
    <ErrorContext.Provider value={pushError}>
      {children}
      <ErrorDisplay toasts={toasts} onDismiss={dismiss} />
    </ErrorContext.Provider>
  );
}
