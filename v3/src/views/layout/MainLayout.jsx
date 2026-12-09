import { Header } from './Header';
import { Stepper } from './Stepper';

/**
 * headerAction: control a la derecha del encabezado (por ejemplo «Nuevo análisis»).
 * tabsBar:      barra de pestañas de los análisis abiertos, bajo el encabezado.
 */
export function MainLayout({ currentStep, personalDataVisible = false, headerAction = null, tabsBar = null, children }) {
  const showStepper = currentStep >= 1 && currentStep <= 3;

  return (
    <div className="min-h-screen bg-[#edf5fb] flex flex-col">
      <Header personalDataVisible={personalDataVisible} action={headerAction} />
      {tabsBar}
      {showStepper && <Stepper currentStep={currentStep} />}
      <main className="flex-1 flex flex-col">{children}</main>
    </div>
  );
}
