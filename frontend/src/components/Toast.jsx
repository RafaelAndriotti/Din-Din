import React, { useCallback, useEffect, useRef } from 'react';
import { CircleCheck, CircleAlert, X } from 'lucide-react';

// Aviso temporário. O timer pausa enquanto o mouse estiver sobre o toast OU o foco
// de teclado estiver dentro dele, retomando só quando ambos saírem.
function ToastItem({ toast, onClose }) {
  const timerRef = useRef(null);
  const restanteRef = useRef(toast.duration);
  const inicioRef = useRef(0);
  const hoverRef = useRef(false);
  const focoRef = useRef(false);

  const iniciar = useCallback(() => {
    if (hoverRef.current || focoRef.current) return;
    clearTimeout(timerRef.current);
    inicioRef.current = Date.now();
    timerRef.current = setTimeout(() => onClose(toast.id, 'timeout'), restanteRef.current);
  }, [onClose, toast.id]);

  const pausar = useCallback(() => {
    if (!timerRef.current) return;
    clearTimeout(timerRef.current);
    timerRef.current = null;
    restanteRef.current = Math.max(1000, restanteRef.current - (Date.now() - inicioRef.current));
  }, []);

  useEffect(() => {
    iniciar();
    return () => clearTimeout(timerRef.current);
  }, [iniciar]);

  return (
    <div
      className={`toast ${toast.variant === 'error' ? 'toast-error' : ''}`}
      role={toast.variant === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => {
        hoverRef.current = true;
        pausar();
      }}
      onMouseLeave={() => {
        hoverRef.current = false;
        iniciar();
      }}
      onFocus={() => {
        focoRef.current = true;
        pausar();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          focoRef.current = false;
          iniciar();
        }
      }}
    >
      {toast.variant === 'error' ? (
        <CircleAlert size={17} className="toast-icon" aria-hidden="true" />
      ) : (
        <CircleCheck size={17} className="toast-icon" aria-hidden="true" />
      )}
      <span className="toast-message">{toast.message}</span>
      {toast.actionLabel && (
        <button type="button" className="toast-action" onClick={() => onClose(toast.id, 'action')}>
          {toast.actionLabel}
        </button>
      )}
      <button type="button" className="icon-btn sm" aria-label="Fechar aviso" onClick={() => onClose(toast.id, 'dismiss')}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export default function Toast({ toast, onClose }) {
  return (
    <div className="toast-region" aria-live="polite">
      {toast && <ToastItem key={toast.id} toast={toast} onClose={onClose} />}
    </div>
  );
}
