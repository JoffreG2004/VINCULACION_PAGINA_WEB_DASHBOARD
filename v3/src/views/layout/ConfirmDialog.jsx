import { useEffect, useId, useRef } from 'react';

/**
 * Ventana de confirmación de la app. Atrapa el foco mientras está abierta, se
 * cierra con Esc o al hacer clic fuera, y devuelve el foco a donde estaba.
 *
 * strong: confirmación reforzada (borde y rótulo de advertencia).
 * ready:  si es false, el botón de aceptar no hace nada (readyHint explica por qué).
 * extra:  contenido adicional bajo el texto (por ejemplo, una casilla).
 */
export function ConfirmDialog({
  title, eyebrow = null, strong = false, acceptLabel, cancelLabel = 'Cancelar',
  ready = true, readyHint, extra = null, onCancel, onConfirm, children,
}) {
  const titleId = useId();
  const textId = useId();
  const boxRef = useRef(null);
  const cancelRef = useRef(null);

  useEffect(() => {
    const previous = document.activeElement;
    cancelRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onCancel();
    } else if (e.key === 'Tab') {
      // El foco se queda dentro de la ventana mientras está abierta
      const items = [...boxRef.current.querySelectorAll('button, input')];
      const [first, last] = [items[0], items[items.length - 1]];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#10263c]/45 flex items-center justify-center p-4" onMouseDown={onCancel}>
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
        className={`bg-white rounded-2xl shadow-xl border max-w-md w-full p-6 ${strong ? 'border-[#c62f45]' : 'border-[#c9dceb]'}`}
      >
        {eyebrow && (
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#c62f45] mb-2">
            {eyebrow}
          </p>
        )}
        <h2 id={titleId} className="text-base font-bold text-[#10263c] break-words">{title}</h2>
        <div id={textId} className="mt-3 space-y-2 text-sm text-[#23415e]">{children}</div>
        {extra}
        <div className="mt-6 flex flex-wrap justify-end gap-2.5">
          <button ref={cancelRef} type="button" onClick={onCancel}
            className="bg-white border border-[#c9dceb] text-[#1d5b90] hover:bg-[#f4f8fc] px-4 py-2.5 rounded-lg font-medium text-sm transition-colors">
            {cancelLabel}
          </button>
          <button type="button" aria-disabled={!ready} onClick={() => ready && onConfirm()}
            title={ready ? undefined : readyHint}
            className={`px-4 py-2.5 rounded-lg font-medium text-sm transition-colors ${
              ready ? 'bg-[#1d5b90] hover:bg-[#123b61] text-white' : 'bg-[#d8e7f3] text-[#56748d] cursor-not-allowed'}`}>
            {acceptLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
