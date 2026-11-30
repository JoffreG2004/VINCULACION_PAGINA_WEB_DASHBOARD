# Análisis de Datos Médicos — **v3** (sobre la «segunda propuesta» de Enrique)

Esta carpeta es una **copia del proyecto de Enrique** (`analisis-datos-medicos`, React + FastAPI)
con las mejoras pedidas encima. Su versión original queda intacta en `analisis-datos-medicos/`.

## Qué se agregó en la v3

1. **Colores distintos por grupo.** Se reemplazó la paleta de tonos azules por 12 colores bien
   diferenciados (azul, naranja, turquesa, amarillo, rosa, verde, violeta, rojo…), en las gráficas
   originales (pastel, barras) y en las nuevas. «Otros» siempre en gris.
2. **Constructor de gráficos tipo Power BI** (menú *Crear gráfico* en el dashboard):
   - **Tipo:** barras, barras horizontales, apiladas, líneas, circular, mapa de calor y tabla.
   - **Eje X:** qué comparar (ej. CIUDAD). Numéricas se agrupan en rangos (EDAD → 18–29, 30–44…), fechas por mes.
   - **Valor Y:** cantidad de registros o promedio / suma / mediana / mínimo / máximo de una columna numérica.
   - **Dividir por (leyenda):** parte el gráfico con otra columna (ej. SEXO, DIAGNÓSTICO).
   - **Filtros:** ej. *EDAD ≥ 60* y *CIUDAD es Loja, Quito o Cuenca*.
   - **Top N y orden** (ej. Top 10 de mayor a menor). El gráfico se actualiza solo; se puede ver como tabla o exportar a PNG.
3. **Ideas de análisis:** propuestas automáticas con vista previa según las columnas seleccionadas
   (Top 10 de adultos mayores por ciudad, diagnóstico por ciudad, grupos de edad por sexo, tendencia
   mensual, mapa de calor…), para llevarle opciones al doctor.
4. **Mi tablero:** se guardan los gráficos elegidos; se pueden editar, exportar o quitar.
5. **Ayuda «¿Cómo funciona?»** con un ejemplo que se carga con un clic.

6. **Paso 2 renovado:** diseño más claro, **arrastrar y soltar** columnas (una, varias marcadas o una hoja
   completa) entre paneles, botones **«Precargar todo»** y **«Precargar hoja»**, doble clic para mover y «×» para quitar.
7. **Paso 3 por pestañas:** cada hoja del Excel se previsualiza en su propia pestaña.

Las vistas originales de Enrique (*Gráfica Pastel / Barras / Tendencia*) siguen igual, en
«Gráficos rápidos por columna».

## Protección de datos personales (agregado mínimo)

- Las columnas con nombres, cédulas, teléfonos, correos, médicos responsables, códigos, etc. **no se cargan**
  (ni en la previsualización ni en los gráficos). El paso 2 solo indica cuántas se ocultaron.
- En el constructor, los grupos con **menos de 3 personas se ocultan** (aparecen como «<3»).
- Se quitó `"*"` de CORS, se limitó el archivo a 10 MB y los errores ya no muestran detalles internos.

## Archivos nuevos / modificados

| Archivo | Cambio |
|---|---|
| `backend/app/services/privacy.py` | **Nuevo.** Detección de columnas personales |
| `backend/app/services/query_engine.py` | **Nuevo.** Motor del constructor (X, Y, dividir por, filtros, Top N) |
| `backend/app/controllers/excel_controller.py` | Filtro de privacidad + endpoint `POST /api/excel/query` |
| `backend/app/models/schemas.py` | `QueryRequest`, `hidden_columns`, valores para filtros |
| `backend/app/services/chart_engine.py` | Paleta de colores distintos |
| `backend/app/main.py` | CORS sin `"*"` |
| `backend/tests/test_v3_query_privacy.py` | **Nuevo.** 6 pruebas (todas pasan junto a las 6 originales) |
| `src/controllers/useChartBuilder.js` | **Nuevo.** Estado del constructor |
| `src/views/builder/*` | **Nuevo.** Constructor, ideas, tablero, ayuda, gráficos |
| `src/views/DashboardView.jsx` | Menú «Ideas / Crear gráfico / Mi tablero» y colores |
| `src/views/SelectColumnsView.jsx` | Rediseño + arrastrar y soltar + precargar |
| `src/views/PreviewDataView.jsx` | Una pestaña por hoja |
| `src/controllers/useColumnSelection.js` | Mover columnas por arrastre |
| `useWizardController.js`, `App.jsx`, `excelApi.js` | Ajustes pequeños |

## Ejecutar

Ver `COMPILACION.md`.
