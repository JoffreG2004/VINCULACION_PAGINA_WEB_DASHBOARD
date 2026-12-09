import { Header } from './Header';
import { Stepper } from './Stepper';

/** tabsBar: barra de pestañas de los análisis abiertos, bajo el encabezado. */
export function MainLayout({ currentStep, personalDataVisible = false, tabsBar = null, children }) {
  const showStepper = currentStep >= 1 && currentStep <= 3;

  return (
    <div className="min-h-screen bg-[#edf5fb] flex flex-col">
      <Header personalDataVisible={personalDataVisible} />
      {tabsBar}
      {showStepper && <Stepper currentStep={currentStep} />}
      <main className="relative flex-1 flex flex-col">{children}</main>
    </div>
  );
}
