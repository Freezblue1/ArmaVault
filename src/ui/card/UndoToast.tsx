import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

/** `actionLabel` absent: a plain message. `actionTestId` defaults to the Undo button's id. */
type Toast = { message: string; actionLabel?: string; onAction?: () => void | Promise<void>; actionTestId?: string };
type ToastApi = { show: (t: Toast) => void };

const ToastContext = createContext<ToastApi | null>(null);

/** One toast at a time, shown for 8 seconds, with a single action (e.g. Undo). */
export function ToastProvider(props: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((t: Toast) => {
    if (timer.current) clearTimeout(timer.current);
    setToast(t);
    timer.current = setTimeout(() => setToast(null), 8000);
  }, []);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <ToastContext.Provider value={{ show }}>
      {props.children}
      {toast && (
        <div className="toast" role="status" data-testid="undo-toast">
          <span>{toast.message}</span>
          {toast.actionLabel && (
            <button
              type="button"
              className="btn"
              data-testid={toast.actionTestId ?? 'undo-delete'}
              onClick={() => {
                setToast(null);
                void toast.onAction?.();
              }}
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside ToastProvider');
  return api;
}
