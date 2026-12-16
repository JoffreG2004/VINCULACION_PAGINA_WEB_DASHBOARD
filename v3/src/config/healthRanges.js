/**
 * v7 · Conceptos de salud que se pueden mapear y sus rangos. ES CONFIGURACIÓN:
 * si el médico pide otros cortes, se cambian aquí sin tocar el cálculo.
 *
 * Los rangos agrupan datos, no diagnostican. Fuentes:
 *  - Presión: MSP del Ecuador, Guía de Práctica Clínica de Hipertensión Arterial 2019, Tabla 4.
 *  - Glicemia: MSP del Ecuador, Guía de Práctica Clínica de Diabetes mellitus tipo 2, 2017 (p. 26 y 27)
 *    y American Diabetes Association, Standards of Care in Diabetes 2026 (tablas 2.1 y 2.2).
 *  - IMC: Organización Mundial de la Salud (personas adultas).
 *
 * En cada lista de cortes, un valor igual al corte pertenece al grupo de arriba.
 */

export const FASTING_COLUMN = 'Estado de ayuno';
// Los mismos textos que calcula el servidor (backend/app/services/derived_columns.py)
export const FASTED = 'En ayunas (8 h o más)';
export const ATE = 'Comió hace menos de 8 h';

/**
 * kind:     tipo que debe tener la columna ('numeric' | 'categorical' | 'any').
 * describe: true si el campo describe a la persona (va en Filas); false si es una medición.
 * unit:     unidad que se muestra en los ejes.
 * range:    valores posibles. Fuera de ahí es un error de digitación: queda «sin dato».
 * words:    partes del título (sin tildes ni mayúsculas) con las que se SUGIERE la columna.
 */
export const ROLES = [
  { key: 'edad', name: 'Edad', hint: 'años', unit: 'años', kind: 'numeric', describe: true, range: [0, 120], words: /\bedad(es)?\b|\bage\b|anos cumplidos/ },
  { key: 'sexo', name: 'Sexo', hint: 'hombre / mujer', kind: 'categorical', describe: true, words: /\bsexo\b|\bgenero\b|\bsex\b|\bgender\b/ },
  { key: 'lugar', name: 'Lugar', hint: 'ubicación, barrio, centro…', kind: 'categorical', describe: true, words: /\bubicacion\b|\bciudad\b|\bprovincia\b|\bcanton\b|\bparroquia\b|\bbarrio\b|\bsector\b|\bcomunidad\b|\blugar\b|\bsede\b|\blocalidad\b|\bzona\b/ },
  { key: 'sistolica', name: 'Presión sistólica', hint: 'la alta, mmHg', unit: 'mmHg', kind: 'numeric', range: [50, 300], words: /sistolic|systolic|\btas\b|\bpas\b|(presion|tension|\bta\b|\bpa\b).*(alta|maxima)/ },
  { key: 'diastolica', name: 'Presión diastólica', hint: 'la baja, mmHg', unit: 'mmHg', kind: 'numeric', range: [20, 200], words: /diastolic|\btad\b|\bpad\b|(presion|tension|\bta\b|\bpa\b).*(baja|minima)/ },
  { key: 'glicemia', name: 'Glicemia', hint: 'mg/dL', unit: 'mg/dL', kind: 'numeric', range: [20, 1000], words: /glicemi|glucemi|glucos|glucose|azucar en (la )?sangre|\bhgt\b/ },
  { key: 'comida', name: 'Última comida', hint: 'ayunas u horas desde que comió', kind: 'any', words: /ultima comida|ayun(a|o)|tiempo (que )?comio|hora(s)? (de|desde) (la )?comida|cuando comio/ },
  { key: 'peso', name: 'Peso', hint: 'kg', unit: 'kg', kind: 'numeric', range: [1, 400], words: /\bpeso\b|\bweight\b/ },
  { key: 'talla', name: 'Estatura', hint: 'm o cm', kind: 'numeric', range: [0.3, 250], words: /\btalla\b|\bestatura\b|\baltura\b|\bheight\b/ },
  { key: 'imc', name: 'IMC', hint: 'kg/m²', unit: 'kg/m²', kind: 'numeric', range: [8, 100], words: /\bimc\b|\bbmi\b|masa corporal/ },
];

export const BMI_NAME = 'IMC calculado';

/** tones: color con que se muestra cada grupo ('ok' | 'watch' | 'high'). */
export const PRESSURE = {
  name: 'Nivel de presión',
  source: 'MSP Ecuador, Guía de hipertensión arterial 2019',
  labels: ['Óptima', 'Normal', 'Normal alta', 'Hipertensión grado 1', 'Hipertensión grado 2', 'Hipertensión grado 3'],
  tones: ['ok', 'ok', 'watch', 'high', 'high', 'high'],
  systolic: [120, 130, 140, 160, 180],
  diastolic: [80, 85, 90, 100, 110],
  missing: 'Sin dato de presión',
  note: 'Si la alta y la baja caen en niveles distintos, vale el más alto. Una sola toma no confirma hipertensión: hay que repetirla.',
};

export const GLUCOSE = {
  name: 'Indicio de diabetes',
  source: 'MSP Ecuador, Guía de diabetes tipo 2, 2017, y American Diabetes Association 2026',
  labels: ['Sin alerta', 'No concluyente (repetir en ayunas)', 'Posible prediabetes', 'Posible indicio de diabetes'],
  tones: ['ok', 'watch', 'watch', 'high'],
  fasted: [100, 100, 126],      // en ayunas: 100–125 prediabetes · 126 o más diabetes
  ate: [140, 200, 200],         // comió hace poco: solo 200 o más es un indicio
  unknown: [100, 200, 200],     // no se sabe si ayunó: entre 100 y 199 no se puede decir
  missing: 'Sin dato de glicemia',
  note: 'Es un indicio, no un diagnóstico: lo confirma un médico con un examen de laboratorio. La presión alta es un factor de riesgo, pero lo que muestra si hay diabetes es la glicemia.',
};

/** Grupos de edad para comparar el indicio de diabetes: el MSP cuenta como factor de riesgo tener 45 años o más. */
export const AGE_GROUPS = { name: 'Edad · grupos de riesgo', cuts: [45, 65, 75], labels: ['Menos de 45', '45–64', '65–74', '75 o más'] };

/** Presión que el MSP cuenta entre los factores de riesgo de diabetes (Guía de diabetes tipo 2, 2017, p. 26). */
export const HIGH_PRESSURE = { name: 'Presión · 140/90', systolic: 140, diastolic: 90, labels: ['Menos de 140/90', '140/90 o más'] };

/** Lo que dicen las guías, en palabras simples. Se muestra en la vista «Indicio de diabetes». */
export const DIABETES_FACTS = [
  'La diabetes se ve en la glicemia, no en la presión. En ayunas (8 horas o más): de 100 a 125 es posible prediabetes y 126 o más es posible diabetes. Si la persona comió, el indicio empieza en 200.',
  'La presión de 140/90 o más es un factor de riesgo de diabetes tipo 2, igual que tener 45 años o más o un IMC de 25 o más. Riesgo no quiere decir que la persona la tenga.',
  'Un solo resultado no basta: el médico lo confirma con una glicemia en ayunas en sangre venosa y una segunda prueba.',
];
export const DIABETES_SOURCES = [
  ['MSP Ecuador, Guía de diabetes tipo 2 (2017)', 'https://www.salud.gob.ec/wp-content/uploads/2019/02/GPC_diabetes_mellitus_2017.pdf'],
  ['American Diabetes Association (2026)', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12690183'],
];

export const NUTRITION = {
  name: 'Estado nutricional (IMC)',
  source: 'Organización Mundial de la Salud',
  labels: ['Bajo peso', 'Normal', 'Sobrepeso', 'Obesidad'],
  tones: ['watch', 'ok', 'watch', 'high'],
  cuts: [18.5, 25, 30],
  missing: 'Sin dato de IMC',
  note: 'Cortes para personas adultas.',
};

export const HEALTH_GROUPS = [PRESSURE, GLUCOSE, NUTRITION];
