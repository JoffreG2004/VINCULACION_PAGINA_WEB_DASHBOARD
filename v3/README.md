# Análisis de Datos Médicos — **v3** (sobre la «segunda propuesta» de Enrique)

Esta carpeta es una **copia del proyecto de Enrique** (`analisis-datos-medicos`, React + FastAPI)
con las mejoras pedidas encima. Su versión original queda intacta en `analisis-datos-medicos/`.

## Qué se agregó en la v3

1. **Colores distintos por grupo.** 12 colores bien diferenciados (azul, naranja, turquesa, amarillo, rosa,
   verde, violeta, rojo…); cada grupo conserva siempre su color. «Otros» en gris.
2. **Gráfica Pastel / Gráfica de Barras / Tendencia-Líneas configurables.** Al abrir cada opción, la barra
   lateral muestra el menú para armar el gráfico:
   - **Hoja** y **Eje X** (numéricas se agrupan en rangos: EDAD → 18–29, 30–44…; fechas por mes).
   - **Valor Y:** cantidad de registros o promedio / suma / mediana / mínimo / máximo de una columna numérica.
   - **Dividir por** (barras y tendencia), **Filtros** (ej. *EDAD ≥ 60*, *CIUDAD es Loja, Quito o Cuenca*),
     **Mostrar** (Top N), **Orden** y **Título**.
   - El gráfico ocupa todo el ancho, con indicadores, hallazgo, «Ver tabla» y «Exportar gráfico».
3. **Mi tablero:** se guardan los gráficos con «Agregar a Mi tablero»; se pueden editar, exportar o quitar.
4. **Paso 2 renovado:** arrastrar y soltar columnas (una, varias o una hoja completa), «Precargar todo» y
   «Precargar hoja».
5. **Paso 3 por pestañas:** cada hoja del Excel se previsualiza en su propia pestaña.

## Protección de datos personales (agregado mínimo)

- Las columnas con nombres, cédulas, teléfonos, correos, médicos responsables, códigos, etc. **no se cargan**
  (ni en la previsualización ni en los gráficos). El paso 2 indica cuántas se ocultaron y permite ver el título de cada una con el motivo (nunca sus valores). Ocultar es la opción por defecto: desde esa lista el usuario puede habilitar de forma explícita cualquiera de ellas, una por una o en bloque (por hoja o todo el archivo), y volver a ocultarlas; lo habilitado vale solo para ese archivo mientras dura la sesión. Las que identifican o permiten contactar a una persona (nombres, cédulas, teléfonos, correos, direcciones) piden una confirmación reforzada con una casilla, y mientras alguna esté visible el encabezado cambia «Entorno seguro» por «Datos personales visibles».
- En los gráficos, los grupos con **menos de 3 personas se ocultan** (aparecen como «<3»).
- **Varios análisis en pestañas** (hasta 6): «Nuevo análisis» abre otro Excel en su propia pestaña, con su archivo, columnas, gráficos y «Mi tablero» independientes. El nombre de cada pestaña se puede cambiar (doble clic o F2). Al cerrar una pestaña se libera su sesión en el servidor; si la sesión de una expira, solo esa pide volver a cargar su archivo.
- **«Mi tablero» no se pierde al recargar:** el navegador guarda, por análisis, solo la configuración de cada gráfico (hoja, columnas, medida, filtros, título y tipo), nunca filas ni resultados. Al volver a abrir la app, si la sesión del archivo sigue viva el análisis se retoma y los gráficos se recalculan; si expiró, se listan los gráficos guardados y al cargar el mismo archivo se recuperan (los que no se pueden recuperar se muestran con su motivo). Un gráfico que usa una columna oculta por defecto no se guarda. «Vaciar tablero» borra lo guardado, igual que cerrar la pestaña.
- **Unir varias hojas de un mismo Excel:** en el Paso 4, «Unir varias hojas» permite graficar dos o más hojas juntas (o todas). Aparece el campo «Hoja», que se puede usar en el Eje X, en «Dividir por» y en los filtros. Las hojas que parecen consolidado o resumen quedan fuera por defecto, con aviso, para no contar dos veces. Las columnas se unen solas únicamente si tienen el mismo título y tipo; si el título solo coincide al quitar mayúsculas, tildes, puntuación y unidades, se propone y el usuario decide; el resto se asocia a mano. Si una columna cambia de tipo entre hojas no se une y se explica cuál hoja difiere. El cálculo se hace en el servidor y responde con agregados.
- **Mensajes más claros en los gráficos:** se informa cuántos grupos se ocultaron por tener menos de 3 registros y cuántos valores de una columna numérica no son números («sin dato numérico», fuera de promedios y rangos). Si todos los grupos quedan ocultos, el gráfico lo explica en vez de quedar vacío.
- **Pestaña «Comparación»:** con dos o más análisis con datos aparece «Comparar datos». Se eligen los análisis y sus hojas, la variable a comparar (solo entre las columnas elegidas en cada análisis) y una medida común (cantidad, porcentaje, promedio, mediana o suma). Muestra barras agrupadas, líneas cuando el eje es ordenado y una tabla resumen. Si las columnas no son comparables no se grafica y se explica qué cambiar. «n/d» es dato no disponible (no es cero) y «<3» es un grupo oculto por privacidad. Si una misma hoja aparece en dos archivos se avisa del riesgo de contar dos veces y se puede excluir. En el navegador solo se guarda cómo está armada la comparación (fuentes, hojas, columnas y medida), nunca filas ni resultados; «Borrar comparación guardada» la quita.
- **Indicadores sin fórmulas:** en el Paso 4, «Indicadores» permite crear grupos a partir de un número con uno o más cortes (por ejemplo, «140 o más» frente a «menor de 140»), combinar dos columnas, usar un corte distinto según el valor de otra columna, y calcular una razón entre dos columnas (A ÷ B o A ÷ B²). El indicador se usa como cualquier columna en el Eje X, en «Dividir por» y en los filtros, en una hoja o en hojas unidas, y en la Comparación cuando está definido igual en todas las fuentes. El valor igual al corte entra en el grupo de arriba; los textos y vacíos se tratan como «sin dato numérico» y la división entre cero queda sin dato. Bajo cada gráfico se muestra el corte usado: son agrupaciones de los datos, no diagnósticos. La definición se guarda en el navegador por análisis (solo la regla, nunca datos).
- **Plantillas sugeridas de indicadores:** están en `src/config/indicatorTemplates.js` (se editan ahí, sin tocar el cálculo). No se aplican solas ni se detectan por el título de la columna: el usuario elige la plantilla y asocia a mano sus columnas.
- **Filtros:** los filtros activos se ven como etiquetas que se quitan una a una o con «Quitar todos»; las listas largas tienen búsqueda; los rangos de números y fechas muestran el mínimo y el máximo de la columna; al llegar a 10 filtros se avisa.
- **Cambiar columnas sin perder el trabajo:** desde el Paso 4, «Cambiar columnas» vuelve al Paso 2 y conserva el gráfico en curso y «Mi tablero».
- **Sin internet:** las tipografías van dentro del proyecto (`@fontsource`), así que la app no pide nada a servidores externos.
- Se quitó `"*"` de CORS, se limitó el archivo a 10 MB y los errores ya no muestran detalles internos.

## Mapeo, matriz X / Y y rangos de salud (v7)

- **Mapear columnas**: en cada hoja se indica qué columna es la edad, la presión, la glicemia, etc. Sirve para
  cualquier Excel: la app sugiere por el título y el usuario confirma. Solo se recuerdan los títulos confirmados.
- **Matriz X / Y** (opción 4): campos que se arrastran o se pulsan hacia Filas, Columnas y Valores. Avisa si están al
  revés y no deja poner un texto en Valores. Tocar una celda muestra quiénes son; «Comparar por» repite la matriz por grupo.
- **Pastel, Barras y Líneas** usan el mismo panel de campos. Las reglas están en `src/controllers/chartRules.js`: no se suman
  edades ni presiones, un pastel no reparte promedios, una línea necesita un eje con orden, y no se mide un campo contra sí
  mismo. Las barras parten de cero; una línea de promedios se acerca y lo avisa. Cada eje dice qué mide y en qué unidad, y arriba se explica cómo leerlo con un ejemplo.
  Tocar un grupo muestra quiénes son, y «Comparar por» repite el gráfico con la misma escala.
- Un valor imposible de una columna mapeada (glicemia 0) queda sin dato y se avisa cuántos hay.
- **Indicio de diabetes** (menú «Salud»): barras con el porcentaje de personas con posible diabetes por edad, ubicación, presión
  (140/90), sexo e IMC; también con prediabetes, glicemia promedio y presión alta. Cortes del MSP (2017) y la ADA (2026), en
  `src/config/healthRanges.js`. Avisa si hay pocos casos o si casi nadie estaba en ayunas. No diagnostica.
  Al entrar al dashboard con un Excel que parece de salud, se abre solo «Mapear columnas» para confirmar las sugerencias.
- **Rangos de salud**: presión (MSP Ecuador, 2019), indicio de diabetes por glicemia y ayuno (ADA 2026) e IMC (OMS).
  Son indicios, no diagnósticos. Los cortes se cambian en `src/config/healthRanges.js`.
- El texto de la última comida se reduce en el servidor a «Estado de ayuno»; los textos no salen de ahí por esa vía.

## Archivos nuevos / modificados

| Archivo | Cambio |
|---|---|
| `backend/app/services/privacy.py` | **Nuevo.** Detección de columnas personales |
| `backend/app/services/query_engine.py` | **Nuevo.** Motor de los gráficos configurables (X, Y, dividir por, filtros, Top N) |
| `backend/app/controllers/excel_controller.py` | Filtro de privacidad + endpoint `POST /api/excel/query` (gráficos configurables) |
| `backend/app/models/schemas.py` | `QueryRequest`, `hidden_columns`, valores para filtros |
| `backend/app/services/chart_engine.py` | Paleta de colores distintos |
| `backend/app/main.py` | CORS sin `"*"` |
| `backend/tests/test_v3_query_privacy.py` | **Nuevo.** 6 pruebas (todas pasan junto a las 6 originales) |
| `src/controllers/useChartBuilder.js` | **Nuevo.** Estado de la configuración de los gráficos |
| `src/views/builder/*` | **Nuevo.** Menú lateral de configuración, vista del gráfico, Mi tablero |
| `src/views/DashboardView.jsx` | Menú: Mi tablero + 3 gráficos configurables |
| `src/views/SelectColumnsView.jsx` | Rediseño + arrastrar y soltar + precargar |
| `src/views/PreviewDataView.jsx` | Una pestaña por hoja |
| `src/controllers/useColumnSelection.js` | Mover columnas por arrastre |
| `useWizardController.js`, `App.jsx`, `excelApi.js` | Ajustes pequeños |

## Ejecutar

Ver `COMPILACION.md`.
