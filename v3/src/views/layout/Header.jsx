import { Cross, Eye, Lock } from 'lucide-react';

/**
 * personalDataVisible: hay al menos una columna que identifica a personas
 * habilitada por el usuario. Mientras sea así no se anuncia «Entorno seguro».
 * action: control opcional a la izquierda de ese aviso.
 */
export function Header({ personalDataVisible = false, action = null }) {
  return (
    <header className="h-16 bg-[#f5f9fd] border-b border-[#cfe0ed] sticky top-0 z-30 px-6">
      <div className="h-full max-w-[1440px] mx-auto flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#e6f0fa] border border-[#c9dceb] flex items-center justify-center">
            <Cross className="w-4 h-4 text-[#1d5b90]" strokeWidth={2.2} />
          </div>
          <span className="text-[#10263c] font-semibold text-base tracking-tight">
            Análisis de Datos Médicos
          </span>
        </div>

        <div className="flex items-center gap-4">
        {action}
        {personalDataVisible ? (
          <div role="status" title="Habilitaste columnas que identifican a personas. Vuelve a ocultarlas en el Paso 2 o carga otro archivo."
            className="flex items-center gap-2 text-sm font-semibold text-[#c62f45] bg-white border border-[#c62f45] rounded-full px-3 py-1">
            <Eye className="w-4 h-4" strokeWidth={2} />
            <span>Datos personales visibles</span>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-sm text-[#56748d]">
            <Lock className="w-4 h-4 text-[#56748d]" strokeWidth={1.8} />
            <span>Entorno seguro</span>
          </div>
        )}
        </div>
      </div>
    </header>
  );
}
