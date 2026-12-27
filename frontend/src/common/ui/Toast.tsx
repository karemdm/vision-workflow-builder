import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { STATUS_ICONS } from "./Badge";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { ToastContext, type ToastMessage } from "./ToastContext";

/** How long a toast stays, in milliseconds. */
export const TOAST_DURATION_MS = 6000;

/** Props of {@link ToastItem}. */
interface ToastItemProps {
  toast: ToastMessage;
  onDismiss: (id: number) => void;
}

/**
 * One toast: status icon, message and a close button; it dismisses itself after a while.
 * @param props - The toast and the dismiss handler.
 * @returns The toast element.
 */
function ToastItem({ toast, onDismiss }: ToastItemProps): ReactNode {
  const { t } = useTranslation();
  const Icon = STATUS_ICONS[toast.tone];
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(toast.id), TOAST_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [toast.id, onDismiss]);
  return (
    <li className={`toast toast--${toast.tone}`}>
      <Icon aria-hidden="true" className="toast__icon" />
      <span className="toast__message">{toast.message}</span>
      {toast.action !== undefined && (
        <Button
          variant="ghost"
          onClick={() => {
            toast.action?.onClick();
            onDismiss(toast.id);
          }}
        >
          {toast.action.label}
        </Button>
      )}
      <IconButton label={t("common.dismiss")} icon={X} onClick={() => onDismiss(toast.id)} showTooltip={false} />
    </li>
  );
}

/** Props of {@link ToastProvider}. */
export interface ToastProviderProps {
  children: ReactNode;
}

/**
 * Provides showToast and renders the polite live region with the current toasts.
 * @param props - The children.
 * @returns The provider with its region.
 */
export function ToastProvider({ children }: ToastProviderProps): ReactNode {
  const { t } = useTranslation();
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const nextId = useRef(1);
  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);
  const showToast = useCallback((message: string, tone: ToastMessage["tone"] = "info", action?: ToastMessage["action"]) => {
    const id = nextId.current++;
    setToasts((current) => [...current, { id, message, tone, action }]);
    return id;
  }, []);
  const value = useMemo(() => ({ showToast }), [showToast]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <section aria-label={t("common.notifications")} className="toasts">
        <ul role="status" aria-live="polite" className="toasts__list">
          {toasts.map((toast) => (
            <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
          ))}
        </ul>
      </section>
    </ToastContext.Provider>
  );
}
