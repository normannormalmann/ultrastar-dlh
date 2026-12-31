🇩🇪 [Deutsch](TUTORIAL.md) | 🇬🇧 [English](TUTORIAL.en.md) | 🇪🇸 Español

# Tutorial: UltraStar - Dirty Little Helper

Este tutorial te lleva desde la instalación hasta una colección de karaoke bien cuidada — paso a paso. No hacen falta conocimientos previos.

> Las imágenes muestran una colección de demostración con intérpretes y títulos inventados. Tu aplicación se ve exactamente igual, solo que con tus canciones.

**Contenido**
1. [Instalación y primer arranque](#1-instalación-y-primer-arranque)
2. [Ajustes básicos](#2-ajustes-básicos)
3. [Importar una colección existente](#3-importar-una-colección-existente)
4. [Buscar y descargar canciones](#4-buscar-y-descargar-canciones)
5. [Descargas masivas con la cola](#5-descargas-masivas-con-la-cola)
6. [La colección: filtrar, ordenar, encontrar](#6-la-colección-filtrar-ordenar-encontrar)
7. [Completar géneros automáticamente](#7-completar-géneros-automáticamente)
8. [Reparar vídeos](#8-reparar-vídeos)
9. [Crear canciones tú mismo](#9-crear-canciones-tú-mismo)
10. [Corregir notas: el editor de corrección](#10-corregir-notas-el-editor-de-corrección)
11. [Revisar la biblioteca, actualizaciones de USDB y papelera](#11-revisar-la-biblioteca-actualizaciones-de-usdb-y-papelera)
12. [Voz en directo en Melody Mania](#12-voz-en-directo-en-melody-mania)
13. [Solución de problemas](#13-solución-de-problemas)

---

## 1. Instalación y primer arranque

1. Descarga el `UltraStar-DLH-Setup-*.exe` más reciente desde las [releases](https://github.com/normannormalmann/ultrastar-dlh/releases). Para Linux hay un `UltraStar-DLH-*.AppImage`: dale permiso de ejecución y ábrelo.
2. Ejecútalo. Windows SmartScreen muestra un aviso (la aplicación no está firmada): elige **«Más información» → «Ejecutar de todas formas»**. La instalación continúa sin más preguntas e inicia la aplicación.
3. En el primer arranque ocurre solo:
   - La aplicación crea una **cuenta de USDB** anónima e inicia sesión.
   - Si faltan **yt-dlp**, **ffmpeg** o **Deno** (yt-dlp lo usa para resolver las comprobaciones de JavaScript de YouTube), la aplicación los descarga por su cuenta. No tienes que hacer nada.
   - Lo primero que pregunta la aplicación es **dónde quieres guardar tus canciones**. Propone `Música\UltraStar`; con **«Elegir otra carpeta…»** eliges una propia. Sin responder no se puede continuar. La carpeta de instalación de la aplicación no se acepta, porque Windows la reemplaza en cada actualización. Si tus canciones estaban ahí, la aplicación ofrece moverlas tras la actualización.

A la izquierda está la barra lateral con todas las secciones; abajo del todo, los **puntos de estado**: sesión de USDB, yt-dlp, ffmpeg, Deno e IA (el entorno de IA para [crear tus propias canciones](#9-crear-canciones-tú-mismo)). Verde significa listo, amarillo «todavía comprobando». El punto de IA sigue en rojo hasta que configures el entorno de IA; para buscar y descargar no lo necesitas, y el punto rojo no molesta.

> **Actualizaciones:** la aplicación te avisa por sí sola cuando hay una versión nueva: **Ajustes → Aplicación → «Buscar actualizaciones»**, descargar y **«Reiniciar e instalar»**. Como el instalador no está firmado, SmartScreen vuelve a preguntar también al actualizar. A mano sigue funcionando: instala la versión nueva encima de la antigua — los ajustes, la colección y la cola se conservan.

> **Recorrido y novedades:** en el primer arranque la aplicación ofrece un recorrido corto y, después de una actualización, muestra las novedades. Ambos están en **Ajustes**, en **Aplicación**: **«Ver el recorrido otra vez»** y **«Ver novedades»**.

## 2. Ajustes básicos

Abre **Ajustes** (el engranaje de la barra lateral):

![Ajustes](screenshots/es/settings.png)

- **Biblioteca:** las carpetas donde están (o estarán) tus canciones — p. ej. `D:\UltraStar\Songs`. Las descargas nuevas van al **destino de descarga**, ver [Biblioteca en varios discos](#biblioteca-en-varios-discos). *Son las mismas carpetas que añades como carpetas de canciones en Melody Mania o indicas como SongDir en UltraStar Deluxe.*
- **Navegador para las cookies de YouTube:** elige el navegador en el que hayas **iniciado sesión** en YouTube (p. ej. Edge, Chrome o Firefox). YouTube bloquea a menudo las descargas anónimas; con las cookies de tu navegador la aplicación lo sortea. Importante al descargar: cierra el navegador, si no su base de datos de cookies queda bloqueada.
- **Descargas:**
  - *Estructura de carpetas para las descargas nuevas* — cómo se guardan las canciones nuevas:
    - `Intérprete - Título` (plana): todo en un solo nivel — la opción por defecto.
    - `Intérprete / Intérprete - Título`: una subcarpeta por intérprete.
    - `A / Intérprete - Título`: subcarpetas por letra inicial.
    La línea de ejemplo de debajo muestra la ruta en vivo. UltraStar Deluxe funciona con todas las variantes (incluso mezcladas); las canciones que ya tienes no se mueven.
  - *Descargas simultáneas* (1–5): cuántas canciones se cargan a la vez. 2–3 es un buen valor.
  - *Calidad de vídeo*: máx. 720p ahorra espacio, máx. 1080p es lo predeterminado y «La mejor disponible» coge lo que YouTube ofrezca.
- **Fuente de géneros:** ver el [capítulo 7](#7-completar-géneros-automáticamente).

**«Guardar»**, debajo de la fuente de géneros, aplica estos ajustes — y también el idioma (ver más abajo).

Más abajo están estas secciones:

- **Herramientas:** de dónde vienen yt-dlp, ffmpeg y Deno («Sistema» = ya instalado, «Gestionada por la app» = descargado por la aplicación). Si falta alguno, **«Instalar automáticamente las herramientas que faltan»** lo trae. **«Vaciar la caché de portadas»** borra las miniaturas guardadas de la búsqueda.
- **Entorno de IA (creación de canciones):** estado y configuración, ver el [capítulo 9](#9-crear-canciones-tú-mismo).
- **Aplicación:** la versión instalada y **«Buscar actualizaciones»**.
- **Idioma:** alemán, inglés o español. La interfaz cambia al momento; la elección se guarda de forma permanente con «Guardar» más arriba. Si no eliges nada, la aplicación sigue el idioma de tu sistema.

### Biblioteca en varios discos

En **Ajustes → Biblioteca** están todas tus carpetas de canciones, cada una con su ruta, estado («disponible» o «sin conexión») y número de canciones. Los cambios aquí se aplican al momento, sin «Guardar».

- **Añadir una carpeta:** elige **«Añadir carpeta…»**. Las carpetas pueden estar en discos distintos, pero no una dentro de otra, porque las canciones se contarían dos veces. Si la carpeta ya contiene canciones que la aplicación no conoce, pásalas a la lista con la [importación de archivo](#3-importar-una-colección-existente).
- **Destino de descarga:** las canciones nuevas y las creadas por ti van a una sola carpeta. Cámbiala con **«Usar como destino de descarga»**.
- **¿Ha cambiado la letra de la unidad?** Elige **«Cambiar ruta…»** en esa carpeta e indica su nueva ubicación. Las entradas siguen con la carpeta, no se descarga nada de nuevo. No la quites para volver a añadirla: con una ruta nueva las entradas no se reconocerían.
- **Disco no conectado:** sus canciones siguen en la biblioteca, en gris y marcadas como «Sin conexión». Cuentan como presentes y no se vuelven a descargar. Después de conectarlo, pulsa **«Actualizar»** en **Descargadas**. Si el destino de descarga está sin conexión, la cola no arranca.
- **«Quitar»:** solo retira la carpeta de la lista, tus archivos no se tocan. Si vuelves a añadir la misma carpeta, sus canciones reaparecen. La última carpeta no se puede quitar.

**Migración única en la 1.9.0:** en el primer arranque la aplicación asigna cada entrada existente a su carpeta, aunque la letra de la unidad haya cambiado. Con colecciones grandes tarda un poco, una barra de progreso muestra el avance. Antes del primer cambio guarda la lista antigua como `downloaded.json.before-1.9.0` junto a `downloaded.json` (en Windows, en `%LOCALAPPDATA%\ultrastar-cli\Cache`). Las entradas sin carpeta encontrada no se borran. Si están en un disco que ahora falta, añade su carpeta y la aplicación las asignará.

Si varias entradas apuntan a la misma carpeta, **«Comprobar validez y duplicados»** avisa de una entrada duplicada. **«Olvidar entrada»** elimina solo la entrada sobrante de la lista, nunca archivos; **«Limpiar todo»** hace lo mismo para todas las carpetas afectadas a la vez, tras preguntar; las carpetas con números de USDB distintos quedan para que decidas.

## 3. Importar una colección existente

¿Ya tienes canciones en el disco? Impórtalas primero — si no, la aplicación no sabe qué tienes y descargaría canciones dos veces.

1. Asegúrate de que tu colección está en **Ajustes → Biblioteca** (capítulo 2).
2. Abre **Descargadas** en la barra lateral → pulsa **«Importar colección»**.
3. La aplicación recorre todas las carpetas de canciones (también anidadas un nivel, p. ej. `ABBA\ABBA - Waterloo\`) y toma cada carpeta que tenga un archivo de canción (normalmente `song.txt`, aunque vale [cualquier nombre](#archivos-de-canción-con-cualquier-nombre)) — **sin descargar nada**. En colecciones grandes (más de 10 000) tarda unos minutos; una barra de progreso muestra por dónde va.
4. Lee el mensaje del resultado: «N canciones importadas (N de ellas sin vídeo — ejecuta la reparación) · M ya estaban». Las canciones **sin vídeo** solo aparecen en la lista tras una [reparación](#8-reparar-vídeos), pero ya están protegidas contra descargas duplicadas.

**Conviene saber:**
- La importación lee el idioma, el género, el año y lo demás directamente de los archivos song.txt — tus filtros funcionan de inmediato.
- Volver a pulsar «Importar colección» nunca hace daño: encuentra carpetas nuevas y completa los metadatos que falten en entradas ya importadas.
- ¿Has borrado o cambiado carpetas fuera de la aplicación? Pulsa **«Actualizar»** — la aplicación vuelve a comprobar lo que hay en el disco.

## 4. Buscar y descargar canciones

1. Abre **Buscar** (la lupa). Escribe intérprete o título, pulsa `Intro` o «Buscar».
2. La tabla muestra portada, intérprete, título, idiomas, valoración (★) y visitas. Las canciones que ya tienes llevan un **✓** verde — con esas no hay nada que hacer.

![Resultados de búsqueda](screenshots/es/search.png)

3. Despliega los **Filtros** (el icono de deslizadores) para tener más control:
   - **Idioma, género, año** — se filtran en el servidor sobre *toda* la base de datos, no solo la página actual.
   - **Ordenación** y sentido (p. ej. «Valoración descendente» para las más populares primero).
   - **Solo golden notes / Solo songcheck** — marcas de calidad de la base de datos.
   - **Colección:** «Solo las que faltan» oculta lo que ya tienes — perfecto para buscar novedades.
   - Cambiar un filtro vuelve a buscar por sí solo (un contador junto al botón de filtros muestra los activos).

![Filtros de búsqueda](screenshots/es/search-filters.png)

4. **Descargar:** el botón ⬇ de la fila descarga la canción al instante. Abajo aparece la barra de descargas con el progreso. Una canción completa (letra + portada + vídeo) suele tardar menos de un minuto, según el vídeo.

La canción terminada queda como carpeta dentro de tu carpeta de descargas — con `song.txt`, `cover.jpg` y `video.mp4` — y se puede cantar de inmediato en UltraStar Deluxe (allí, si hace falta, vuelve a leer las canciones).

## 5. Descargas masivas con la cola

Para todo lo que pase de unas pocas canciones:

1. Reúnelas desde la búsqueda:
   - **«＋ Cola»** en la fila: una sola canción.
   - **«＋ Página a la cola»**: todos los resultados (visibles) de la página actual.
   - **«＋ Las N páginas»**: *todas* las páginas de la búsqueda actual — p. ej. «Idioma: German, Género: Schlager» al completo. Respeta todos los filtros activos.
   - **«Base de datos completa a la cola»**: literalmente todo (decenas de miles de canciones — con diálogo de confirmación).
   Las canciones que ya tienes o que ya están en la cola se omiten automáticamente; el contador junto a «Cola» en la barra lateral crece en consecuencia.
2. Abre **Cola** → **«▶ Descargar N canciones»**. La aplicación recorre la lista con la simultaneidad que hayas configurado.

![Cola con descargas fallidas](screenshots/es/queue.png)

3. Puedes **cancelar** en cualquier momento (tras el lote en curso) — la cola queda guardada, también entre reinicios y caídas de la aplicación. «▶» simplemente continúa más tarde.
4. Las **descargas fallidas** van al bloque desplegable de debajo (la causa más habitual: la protección antibots de YouTube → ver [solución de problemas](#13-solución-de-problemas)). «↻ Reintentar» las devuelve a la cola; además, en la carpeta de canciones hay un `failed-downloads.xlsx` con todos los detalles.

Debajo de las descargas está el apartado **Creaciones** para las canciones que construyes tú — más en el [capítulo 9](#9-crear-canciones-tú-mismo).

## 6. La colección: filtrar, ordenar, encontrar

**Descargadas** es tu vista de lo que tienes:

![Colección](screenshots/es/library.png)

- El **filtro de texto** busca en intérprete y título.
- Los **desplegables de idioma y género** solo ofrecen valores que encajan con el resto de la selección — con el número de resultados. Las canciones en varios idiomas («Japanese, German») aparecen bajo cada uno.
- **Año desde/hasta** acota períodos («solo los 80»: 1980–1989).
- **Ordenación:** más recientes primero, intérprete A–Z, título A–Z, año ascendente.
- La lista carga más a medida que bajas («Mostrando X de Y»).
- **«Editar»** en cada fila abre la canción en el [editor de corrección](#10-corregir-notas-el-editor-de-corrección), **«Carpeta»** la abre en el explorador.
- **«Actualizar»** concilia la lista con lo que hay realmente en el disco (p. ej. tras borrar algo a mano).
- **Datos de calidad de USDB:** la columna **USDB** muestra la valoración de USDB (★ 4,5; las visitas aparecen en el tooltip), una insignia de verificación para las canciones con **songcheck** (revisadas por el equipo de USDB) y un icono de destellos para las **golden notes**. Además puedes ordenar por **Mejor valoración** y **Más visitas**, y filtrar con **desde ★ 3 / 4 / 4,5**, **Solo songcheck** y **Solo golden notes**. Las canciones sin datos siguen visibles mientras ninguno de estos filtros esté activo.
- **«Actualizar datos de calidad de USDB»** obtiene estos datos para toda la colección: la app recorre las listas de USDB por páginas (100 canciones por petición, como máximo una petición por segundo — unos minutos en una colección grande) en lugar de consultar cada canción. Debes haber iniciado sesión en USDB; mientras tanto no se pueden iniciar descargas. Puedes cancelar en cualquier momento: lo leído hasta entonces queda guardado y ninguna canción se marca por error como «no revisada». Las descargas nuevas traen la valoración, las visitas y las golden notes directamente de la búsqueda.

## 7. Completar géneros automáticamente

Muchas canciones de USDB llegan sin género — y tus filtros se quedan igual de vacíos. La aplicación puede completar los géneros (y los años) que falten a partir de bases de datos musicales en línea:

1. Elige una **Ajustes → Fuente de géneros** y guarda:
   - **Deezer** (recomendada): sin registro, buena tasa de aciertos, alrededor de 1–2 horas para 10 000 canciones.
   - **Last.fm**: la mayor variedad de géneros, necesita una [clave de API](https://www.last.fm/api/account/create) gratuita (el campo aparece al elegirla).
   - **MusicBrainz**: base de datos abierta que encuentra canciones en parte distintas — pero limitada a una consulta por segundo (y por tanto lenta).
2. **Descargadas → «Completar géneros»**. Progreso: «Buscando géneros… (x/y · z encontrados)».
3. Puedes **cancelar en cualquier momento** — el estado queda guardado y la siguiente pasada omite las canciones ya completadas. Descargar a la vez no supone ningún problema.
4. Los géneros encontrados se normalizan (un «Hip-Hop» uniforme en lugar de «rap/hip hop» y demás), se escriben en la colección **y** como `#GENRE:` en el song.txt correspondiente — así también se ven en UltraStar Deluxe.

**Truco para la máxima cobertura:** primero una pasada completa con Deezer, después cambia la fuente a MusicBrainz y vuelve a ejecutarla — la segunda pasada solo prueba las canciones que quedaron y suele encontrar más. Lo que siga faltando normalmente no existe en esas bases de datos (remezclas, títulos de nicho) — eso puedes añadirlo a mano en el song.txt si te interesa.

## 8. Reparar vídeos

Cuando faltan vídeos o están dañados (descargas interrumpidas, archivos borrados, colecciones importadas sin vídeo):

1. **Reparación** en la barra lateral → **«Iniciar análisis»**.
2. La aplicación recorre todas las carpetas disponibles de la biblioteca en busca de canciones con un `video.mp4` ausente o sospechosamente pequeño y vuelve a descargar **solo los vídeos** — las letras y las portadas quedan intactas. Las canciones sin registro de seguimiento se reconstruyen por el camino.
3. El informe final muestra reparadas / reconstruidas / irreparables. Las irreparables aparecen agrupadas por causa, cada grupo con una indicación de qué ayuda. Las canciones recién reparadas aparecen después en la colección.

![Informe de reparación](screenshots/es/repair.png)

Aquí vale lo mismo: si los comentarios de USDB contienen una corrección de VIDEOGAP para el vídeo, la aplicación la lleva al song.txt automáticamente.

## 9. Crear canciones tú mismo

¿Falta una canción en USDB? La aplicación la construye por ti, a partir de una grabación y la letra. Una IA separa la voz, reconoce lo que se canta, lo coloca en el momento justo y determina los tonos. El resultado es una carpeta de canción normal con `song.txt`, audio y carátula.

**Una sola vez: preparar el entorno de IA**
1. **Ajustes → Entorno de IA (creación de canciones) → «Configurar el entorno de IA (~8 GB)»**. La aplicación descarga Python, Torch y los modelos por sí sola y comprueba si puede usar una tarjeta gráfica. Según tu conexión tarda un rato; el progreso aparece al lado. Si en Windows falta **Microsoft Visual C++ Runtime**, la aplicación lo descarga de Microsoft y lo instala; Windows pide una vez permisos de administrador.
2. El punto **«IA»** abajo a la izquierda de la barra lateral se pone verde cuando todo está listo. También funciona sin tarjeta gráfica, solo que mucho más despacio.

**Una canción en cinco pasos**: **Crear** en la barra lateral:

1. **Canción:** intérprete, título e idioma (obligatorios) y, si quieres, género, año y BPM. Deja el BPM vacío si no lo sabes: la canalización calcula el tempo por sí sola.

   ![Paso 1: canción](screenshots/es/create-song.png)

2. **Fuente:** «Buscar en YouTube» muestra cinco resultados con su duración. «Elegir» toma uno de ellos. También puedes pegar un enlace de YouTube y pulsar «Aplicar», o elegir un **archivo de audio local**.

   ![Paso 2: fuente](screenshots/es/create-source.png)

3. **Letra:** «Consultar LRCLIB» trae la letra con marcas de tiempo si existe, lo que mejora claramente la sincronización. Si no, pega la letra a mano: una línea por frase cantada, las líneas vacías separan bloques. La aplicación pregunta cuando algo no está claro (p. ej. «2x» al final de una línea o una simple referencia al estribillo).

   ![Paso 3: letra](screenshots/es/create-lyrics.png)

4. **Imagen:** portada del álbum, imagen de YouTube, un archivo propio o, a propósito, «Sin imagen».

   ![Paso 4: imagen](screenshots/es/create-cover.png)

5. **Revisar:** comprueba el resumen y pulsa **«A la cola»**. Si ya hay una canción con el mismo nombre en la colección, la aplicación lo avisa; la carpeta nueva queda al lado y la antigua no se toca.

   ![Paso 5: revisar](screenshots/es/create-review.png)

Las creaciones se inician en la **Cola**, apartado **«Creaciones»**: **«▶ Crear N canciones»**. Siempre se ejecuta una canción a la vez, con el progreso de cada etapa (separar, reconocer, alinear, tono…). «Cancelar la canción en curso» detiene solo la actual; la cola sigue con la siguiente. Cuando una canción termina, la flecha de la fila despliega los detalles: carátula, **«Editar»** en el editor de corrección y **«Abrir carpeta»**.

![Creaciones en la cola](screenshots/es/queue-creations.png)

> **Con franqueza:** una creación por IA es un buen borrador, no un resultado con la calidad de USDB. Si la aplicación avisa *«La sincronización no es fiable»*, el reconocimiento fue dudoso en varios puntos y merece la pena revisarla en el [editor de corrección](#10-corregir-notas-el-editor-de-corrección).

## 10. Corregir notas: el editor de corrección

El editor ajusta la sincronización, los tonos y las sílabas de una canción, tanto si la creaste como si la descargaste. Para abrirlo: **«Editar»** en una fila de **Descargadas** o en los detalles de una creación terminada.

![Editor de corrección](screenshots/es/editor.png)

**Lo que ves:** arriba la barra de herramientas (deshacer, reproducir, reproducir la línea, tocar los tonos, cantar encima, zoom, GAP); en el centro las notas como barras: el tiempo de izquierda a derecha, el tono de abajo arriba y las sílabas debajo. Las líneas discontinuas son saltos de línea y la línea verde es la posición de reproducción. A la derecha están los valores de la nota seleccionada (sílaba, beat, duración, tono, tipo, tiempo) y su línea de letra completa, con la sílaba seleccionada resaltada.

**Cómo corregir los errores típicos:**
- **Desde cierto punto todo va adelantado o atrasado:** selecciona la nota; **Ctrl + Mayús + ← / →** la mueve junto con todo lo que sigue. Con el ratón: arrastra la nota manteniendo **Mayús**.
- **Toda la canción está desplazada:** ajusta el **GAP** de arriba (en milisegundos). Mueve todas las notas a la vez.
- **Un tono no cuadra:** **↑ / ↓** (con Mayús, una octava). Con **«Tocar los tonos de las notas»** (icono de nota o **T**) oyes los tonos sobre la grabación original al reproducir, y una nota equivocada salta a la vista enseguida. O [canta la línea encima](#cantar-encima).
- **Sílaba incorrecta:** pulsa **E**, escribe y **Intro**.
- **Nota demasiado larga o corta:** **Ctrl + ← / →**, o arrastra su borde derecho con el ratón.
- **Dos sílabas en una nota / una sílaba en dos notas:** **S** divide, **M** une con la siguiente.

Para comprobar: **P** reproduce la línea de la nota seleccionada y la **barra espaciadora** reproduce desde la posición de reproducción (un clic en un hueco la fija). Las notas con borde rojo se solapan con la anterior, casi siempre por descuido. Todos los atajos están en el editor bajo **«Atajos de teclado»**.

**Guarda** con el botón o con **Ctrl + S**. Al guardar por primera vez, el editor deja la versión original en la carpeta de la canción como `song.txt.bak`; los guardados posteriores no la sobrescriben. Para volver al original, basta con renombrarla.

**¿El archivo cambió por otro lado mientras tanto?** Si otro programa (o la función de completar géneros) cambió el `song.txt` con el editor abierto, el editor no lo sobrescribe sin más. En su lugar aparece una barra con tres salidas:

![Conflicto al guardar](screenshots/es/editor-conflict.png)

- **«Recargar desde el disco»** toma la versión más reciente del disco. Tus cambios sin guardar en el editor se pierden.
- **«Sobrescribir de todos modos»** escribe tu versión encima del archivo más reciente. Los cambios del otro programa se pierden.
- **«Seguir editando»** cierra la barra sin hacer nada — p. ej. para mirar primero qué ha cambiado.

**Puntos dudosos (solo en canciones creadas):** donde el reconocimiento tuvo dudas, hay una franja naranja detrás de las notas: intensa donde la sincronización solo se estimó, tenue donde la medición fue débil. Un botón arriba indica cuántos puntos quedan. **U** salta al siguiente y **K** lo marca como revisado. Los puntos revisados desaparecen para siempre. Estas marcas solo existen en canciones creadas con la versión 1.5 o una más reciente.

![Punto dudoso](screenshots/es/editor-uncertain.png)

<a id="cantar-encima"></a>**Cantar encima:** selecciona una nota, pulsa **I** (o el icono del micrófono) y canta la línea. Tras una breve entrada, el editor reproduce la línea y escucha por el micrófono. Después muestra la línea que cantaste (en verde) y los tonos propuestos con borde discontinuo. **Intro** los aplica de una vez, **Esc** los descarta y «Otra vez» empieza de nuevo.

![Cantar encima](screenshots/es/editor-singin.png)

Conviene saber:
- Si cantas en otro registro que el original (p. ej. una octava más grave), el editor lo compensa: cuenta la melodía, no la octava.
- **Retardo:** el micrófono, los altavoces y tu propia reacción hacen que tu voz llegue algo más tarde de donde están las notas. El editor mide ese desfase a partir de tu toma y lo compensa. Si encuentra uno, la barra lo indica, p. ej. «Ibas 120 ms por detrás de la música; compensado.»
- Solo cambian las notas que cantaste con claridad; el resto se queda como está.
- Usa **auriculares**; si no, el micrófono también oye el original.

**Duetos:** en canciones con dos voces (`P1`/`P2`) aparecen pestañas con los nombres de los cantantes sobre las notas; **Tab** cambia de voz. La otra voz se ve tenue al fondo.

**Conviene saber:** los archivos en formato `RELATIVE` se guardan de nuevo en ese formato. Los archivos antiguos codificados en Windows-1252 se convierten a UTF-8 al guardar.

### Orientarse y escuchar en el editor

A la izquierda, el **teclado** muestra las alturas. La **línea de tiempo** de encima indica los beats y la posición en segundos. La leyenda explica las notas normales, doradas, de rap y freestyle, así como los solapamientos y los pasajes dudosos. Una nota seleccionada conserva el color de su tipo y recibe un marco.

Con **Velocidad** reproduces al 100 %, 75 % o 50 %; la altura se mantiene. Cantar encima funciona al 100 %. La reproducción más lenta sirve sobre todo para revisar los comienzos de sílaba y la duración de las notas.

Las canciones que crees a partir de ahora contienen además `originalPitch.json` y `vocals.wav`. **Voz original (línea turquesa)** muestra la curva de altura medida como una línea turquesa fina detrás de las notas. **Solo voz** cambia a la pista de voz separada; después puedes seguir reproduciendo desde la misma posición. Ambas funciones solo aparecen si existen los archivos correspondientes.

Las creaciones nuevas usan una rejilla de tiempo fina. Por eso el valor BPM del archivo puede ser bastante más alto que el tempo musical; la velocidad de reproducción sigue siendo correcta. La creación mueve el comienzo de una nota como mucho 20 ms. Los conflictos de tiempo mayores o las palabras sin duración válida se notifican como error y hay que corregirlos en la alineación.

Sin altura medida, un pasaje se guarda como **freestyle** y se marca para revisar. No se puntúa al jugar y no genera ningún tono de comparación artificial. El editor distingue una altura que falta de un timing que además es dudoso. Después de corregir altura y timing, puedes poner el tipo de nota en «Normal» y dar el pasaje por revisado. Las creaciones de IA nuevas usan la referencia de tono estándar C4 = 0; las canciones existentes no se transponen automáticamente.

En canciones antiguas o descargadas, **Analizar la voz original** obtiene los datos del archivo de audio existente. Solo se calculan la voz y la altura. Tus notas, letras, copias de seguridad y correcciones sin guardar se conservan. Puedes cancelar el análisis; entonces se mantiene el último análisis terminado. Los resultados que encajan se reutilizan y se vuelven a calcular si cambia el audio o hay una versión nueva del análisis. En **Referencia de tono**, «Estándar» vale para las canciones habituales de USDB y «Creación de IA antigua» para creaciones de IA anteriores de esta aplicación. En versiones instrumentales o con varias voces cantando a la vez, la medición puede ser poco fiable.

Después de actualizar la aplicación, **actualiza el entorno de IA en los ajustes**. Así se sustituyen también las dependencias antiguas de los modelos. La nueva instalación para GPU usa Torch con CUDA 13.2 y necesita un controlador de NVIDIA adecuado; CTranslate2 recibe además sus bibliotecas de CUDA 12. Sin una GPU utilizable, el procesamiento por CPU sigue disponible.

### Vista previa en la búsqueda

En la búsqueda, **Escuchar** abre una vista previa de audio del vídeo de YouTube asignado. La vista previa se reproduce en streaming y no crea ninguna carpeta. Necesita un yt-dlp que funcione y un vídeo accesible; YouTube puede bloquear vistas previas sueltas.

## 11. Revisar la biblioteca, actualizaciones de USDB y papelera

### Revisar la biblioteca

La revisión de la biblioteca tiene su propia pestaña en la barra lateral. En **Revisar biblioteca → Comprobar validez y duplicados**, la aplicación también recorre carpetas anidadas de artistas y de letras. Revisa el archivo de la canción, los datos obligatorios, los valores de las notas, los solapamientos por voz, la `E` final y los medios referenciados. Las canciones solo de audio también aparecen en la colección. La revisión encuentra errores de importación frecuentes; no sustituye una prueba completa en UltraStar Deluxe.

Los avisos aparecen agrupados por tipo, los errores primero; cada grupo empieza plegado y muestra su número en la cabecera. Una imagen de fondo que falta solo se avisa si la canción no tiene vídeo, porque los juegos muestran el vídeo en su lugar. En **Notas superpuestas**, **Corregir superposiciones simples** pregunta una vez y acorta cada nota que invade la siguiente cuando esta empieza más tarde. La canción se vuelve a escribir como al guardar en el editor; la versión anterior se conserva como copia (`.bak`) junto al archivo de la canción. Después, **Buscar actualizaciones en USDB** ve la canción como modificada localmente. Las notas que empiezan a la vez o antes se quedan: ábrelas, igual que las notas no válidas y los archivos ilegibles, con **Abrir en el editor**. Si falta el archivo de audio, **Volver a descargar** vuelve a poner las canciones en la cola; la descarga va a una carpeta nueva y la antigua no cambia. Las carpetas que no están en la lista de la colección no tienen un número de USDB conocido; esas canciones se vuelven a descargar desde la búsqueda. Con medios que faltan también ayuda **Abrir carpeta**.

En USDB, la sincronización de las notas se ajusta a un MP3 sin la introducción del vídeo. `#VIDEOGAP` indica cuántos segundos está desplazado el vídeo respecto a él. La app reproduce sonido e imagen del mismo archivo de vídeo, así que al descargar incorpora este desfase directamente en la sincronización (`#GAP`, `#START`, `#END`, `#PREVIEWSTART`) y lo anota como `#DLHVIDEOGAP`. Así se sigue viendo qué se cambió y el cambio se puede deshacer. Las descargas antiguas aún no tienen el desfase incorporado: la revisión las muestra en **Desfase de vídeo sin incorporar**. **Corregir desfase** repara una canción y **Corregir todos**, tras una pregunta, todo el grupo. El archivo de la canción anterior va a la [papelera](#papelera) de la app, desde donde puedes recuperarlo; al recuperarlo, la versión corregida pasa a su vez a la papelera, así que no se pierde. Si el vídeo empieza más tarde que el canto, esto dejaría `#GAP` por debajo de 0; esas canciones aparecen en **Desfase de vídeo no incorporable** y hay que ajustarlas a mano en el editor. La revisión del desfase de vídeo se aplica a toda canción cuyo sonido e imagen vienen del mismo archivo.

Los posibles duplicados se agrupan por artista y título. Versiones distintas o duetos pueden llevar el mismo nombre. La revisión abre las carpetas cuando hace falta y no borra nada automáticamente.

### Archivos de canción con cualquier nombre

El archivo de la canción no tiene que llamarse `song.txt`: la aplicación también lo encuentra con un nombre como `Intérprete - Título.txt`. Si la carpeta tiene un `song.txt`, vale ese. La aplicación nunca cambia el nombre; las descargas nuevas siguen llamándose `song.txt`.

Si una carpeta contiene varios archivos de canción válidos y ninguno se llama `song.txt`, la revisión avisa con **Varios archivos de canción en la carpeta**. La aplicación no sabe cuál vale y omite la carpeta hasta que lo resuelvas: cambia el nombre del correcto a `song.txt` o quita los demás.

### Actualizaciones de USDB

Las canciones de USDB se van mejorando. Debajo de las herramientas de revisión, en la pestaña **Revisar biblioteca**, el apartado **Actualizaciones de USDB** compara tus canciones con la versión actual: **Buscar actualizaciones en USDB** toma todas las canciones con ID de USDB, o solo las que coinciden con el campo de búsqueda. La comprobación sigue en segundo plano aunque salgas de la pestaña.

- **Duración:** la aplicación hace aproximadamente una consulta por segundo a USDB; con 29 000 canciones son unas 8 horas. Si USDB pide menos consultas, va más despacio por sí sola.
- **Interrumpir:** **Cancelar** se detiene tras la consulta en curso y **Continuar** sigue desde ahí. Tras reiniciar la aplicación, vuelve a iniciar la comprobación con el mismo botón, el mismo texto de búsqueda y la misma casilla; retoma el punto guardado.
- **Ya comprobadas:** las canciones comprobadas en los últimos 30 días se omiten. Marca **También las comprobadas hace poco** para incluirlas.
- **Sesión caducada:** la comprobación se detiene. El punto **USDB** de la barra lateral muestra el estado; reinicia la aplicación para que inicie sesión de nuevo y continúa.
- **Sin conexión:** si fallan cinco consultas seguidas (sin internet, USDB no disponible), la comprobación se detiene y lo indica. Los resultados anteriores de las canciones afectadas se conservan; **Continuar** las vuelve a comprobar.
- **No a la vez:** separar pistas, las descargas (también «cargar toda la base de datos») y la reparación de vídeos no se ejecutan junto a la comprobación ni al aceptar una actualización. Así se mantiene una consulta a USDB por segundo y ninguna reparación descarga en una carpeta que una actualización está reorganizando. La aplicación indica a qué está esperando.

**El resultado.** Una línea lo resume, por ejemplo «13 canciones comprobadas · 8 al día · 5 con cambios en USDB». Si no ha cambiado nada, pone «Todo al día». Debajo, las canciones están ordenadas según lo que tienes que hacer. Cada canción dice en una frase qué ha cambiado USDB, por ejemplo «USDB ha cambiado el año de publicación de 1974 a 1975.» o «USDB ha adelantado la voz 0,25 s.» Mientras no pulses nada, tu canción se queda como está.

| Grupo | Qué contiene | Botones |
| :--- | :--- | :--- |
| **Se puede aceptar** | Pequeñas correcciones que no sobrescriben nada tuyo: datos añadidos o corregidos como el año o el género, un fallo corregido en el archivo. | **Aceptar**, **Dejar así**; para todo el grupo **Aceptar todas** |
| **Échale un vistazo** | Cambios más grandes: otra sincronización, letra corregida, notas cambiadas, o un dato del que la aplicación no sabe con seguridad si lo cambiaste tú. Una segunda línea dice cuándo merece la pena aceptarlo, por ejemplo «Solo hace falta si la canción no va sincronizada en tu equipo.» | **Aceptar**, **Dejar así** |
| **Has cambiado la canción por tu cuenta** | Cambiaste notas o sincronización, por ejemplo en el editor, o el mismo dato de forma distinta que USDB. La frase nombra los dos lados, por ejemplo «Has cambiado 1 nota. USDB ha adelantado la voz 0,25 s.» o «Año de publicación: en tu copia 2001, en USDB 2010.» | **Usar la versión de USDB** (pregunta antes: tus cambios van a la papelera), **Conservar la mía** |
| **No se pudo comprobar** (plegado) | Canciones que USDB no entrega o cuya carpeta no está accesible ahora, cada una con el motivo. | – |
| **Aceptadas hace poco** (plegado) | Lo que se ha aceptado, con **Deshacer**. | **Deshacer**, **Deshacer todo** |

Si USDB solo cambia cómo están colocadas las notas en la cuadrícula de tiempo, la canción suena igual. La aplicación solo guarda la nueva versión de USDB, no toca tu archivo y cuenta la canción como al día.

**Aceptar automáticamente** (desactivado por defecto) está en los **Ajustes**, en **Biblioteca**: «Aceptar automáticamente las actualizaciones que se pueden aceptar sin riesgo». Si está activado, la comprobación acepta en el acto las canciones de **Se puede aceptar**, y el grupo muestra «Se acepta automáticamente» en lugar de **Aceptar todas**. Desactivado, también en la primera ejecución, la comprobación no cambia ningún archivo.

La aplicación nunca sobrescribe por sí sola tus propios cambios. Si cambiaste notas o sincronización, la canción va a **Has cambiado la canción por tu cuenta** y nunca se acepta automáticamente. Un dato que cambiaste (género, año, título …) se queda mientras USDB no haya cambiado justo ese dato; si los dos lados lo cambiaron de forma distinta, la canción espera tu decisión. Tampoco se toca una canción abierta en el editor. Esta protección necesita la versión base de USDB guardada. Las descargas antiguas sin ella se comparan directamente con USDB, y la aplicación no puede distinguir con seguridad tus propios cambios. Si USDB sustituye allí un dato existente por otro (otro género, por ejemplo), la canción va a **Échale un vistazo**. En esas canciones solo se aceptan solos los datos que faltan en tu archivo y USDB añade, y los fallos corregidos.

**Decidir.** **Aceptar** sustituye las notas y los datos que tiene USDB; tus líneas adicionales y los datos que solo cambiaste tú se conservan. El archivo de la canción anterior va a la papelera de la aplicación. **Dejar así** y **Conservar la mía** no cambian nada en los archivos. La canción no vuelve a ofrecerse mientras USDB no la cambie. Si USDB la vuelve a cambiar, se comprueba de nuevo y tus cambios quedan protegidos como se describe arriba. **Detalles** en una canción muestra las diferencias exactas, la versión base de USDB guardada, tu versión y la propuesta.

**Volver a descargar también vídeo y sonido.** Aceptar sustituye siempre solo el texto, aunque haya cambiado la sincronización. El texto se ajusta al vídeo que ya está en la carpeta (su desfase incorporado se conserva). Si una actualización desplaza el canto respecto al sonido, los **Detalles** de la canción muestran además la casilla **Volver a descargar también vídeo y sonido**. Solo con esa casilla la aplicación vuelve a descargar el vídeo enlazado en USDB al **Aceptar** esa canción; **Aceptar todas** acepta siempre solo el texto. La aplicación comprueba entonces que el vídeo nuevo sea lo bastante largo; si no, todo queda como estaba. Si se vuelven a descargar vídeo y sonido, los medios anteriores y las pistas de voz e instrumental separadas van a la papelera; vuelve a crear las pistas con [Separar pistas](#separar-pistas) si hace falta. Si otro archivo de canción de la misma carpeta (un dúo, por ejemplo) usa los mismos medios, la aplicación no descarga nada y lo indica en la canción; acepta solo el texto o divide antes la carpeta.

**Deshacer.** En **Aceptadas hace poco** está lo que se ha aceptado. **Deshacer** restaura el archivo de la canción anterior y los medios sustituidos de una canción, **Deshacer todo** de todas. Solo funciona si la canción no ha cambiado desde entonces y los archivos anteriores siguen en la papelera.

### Papelera

La aplicación no borra los archivos sustituidos, sino que los mueve a su papelera: la subcarpeta `.dlh-papierkorb` de cada carpeta de la biblioteca. Lo encuentras todo en **Papelera**, en la barra lateral, con canción, archivos, tamaño, fecha, motivo y carpeta de la biblioteca. Los archivos ocupan espacio hasta que los elimines definitivamente.

- **Restaurar** recupera una operación y **Restaurar selección** varias. Si en el sitio antiguo ya hay un archivo con ese nombre, no se sobrescribe nada y la entrada sigue en la papelera. Excepciones: restaurar una entrada de una actualización de USDB que aún no se ha deshecho deshace esa actualización, igual que **Deshacer** en **Actualizaciones de USDB** (vuelven todos los archivos de la actualización y la canción se ofrece de nuevo como actualización). Al restaurar entradas del desfase de vídeo incorporado se intercambian los sitios y el archivo actual de la canción va a la papelera.
- **Eliminar definitivamente** quita las entradas seleccionadas y **Vaciar papelera** todas. Antes, la aplicación pregunta e indica el número y el tamaño. Después ya no se pueden deshacer las actualizaciones afectadas.
- Las carpetas de la biblioteca no accesibles (disco desconectado) no se muestran y no se tocan.

## 12. Voz en directo en Melody Mania

Mientras cantas en Melody Mania puedes bajar, subir o quitar la voz original en directo: con el teclado o con un controlador MIDI. Para ello la canción necesita pistas separadas, y en el juego tienen que estar activados dos pequeños mods. La aplicación se encarga de ambas cosas.

### Separar pistas

**Separar pistas** (herramientas de la biblioteca en **Descargadas**) crea para cada canción una pista de voz y una instrumental en OGG y las enlaza en el song.txt como `#VOCALS` y `#INSTRUMENTAL`. **Comprobar alcance** muestra antes cuántas canciones quedan pendientes y cuánto espacio necesitan aproximadamente las pistas (unos 25 MB por canción). La separación se hace con la máxima calidad y por eso lleva su tiempo, mucho más sin tarjeta gráfica. Requiere el entorno de IA configurado, trabaja canción por canción y ocupa temporalmente unos 150 MB en la unidad del sistema mientras se ejecuta. Puedes cancelar en cualquier momento; la siguiente ejecución continúa donde se quedó. Las canciones que ya tienen pistas no se tocan, y las que fallan aparecen al final con el motivo. Al aplicar una [actualización de USDB](#actualizaciones-de-usdb), las pistas siguen enlazadas mientras no se vuelvan a descargar vídeo y audio.

### Instalar los mods y usar las teclas

En **Ajustes → Melody Mania**, **Instalar teclas de voz** instala dos pequeños mods en Melody Mania: «Vocals per Taste» y «Vocals per MIDI». Si el juego está cerrado, se activan enseguida; si está abierto, activa los dos en el juego en Opciones → Mods. Durante una canción con pistas separadas, **F5** baja la voz original, **F6** la sube y **F9** la desvanece y la recupera suavemente: cantar libre o cantar con la voz. Mantener pulsada una tecla regula de forma continua. Melody Mania solo usa las pistas separadas mientras el volumen de voz esté por debajo del 100 %, por eso el mod lo pone en 99 % al empezar la canción.

### Con un controlador MIDI (Windows)

Un fader regula la voz de forma continua: abajo del todo, apagada; arriba del todo, 99 %. Un botón la desvanece y la recupera como F9. Fader, botón y teclas se pueden combinar; vale lo último que se movió.

Para el **Korg nanoKONTROL Studio** ya está todo configurado: el fader 1 regula la voz y el botón **M** de encima la desvanece y la recupera. Todos los ajustes están en «Vocals per Taste»; «Vocals per MIDI» no tiene ajustes propios, solo transmite las señales del controlador.

Para configurar el controlador:
1. Conecta el controlador antes de empezar la canción. No puede estar ocupado por otro programa al mismo tiempo, como un DAW o el software del fabricante.
2. En el juego, en **Opciones → Mods → Vocals per Taste**, activa **Empfangene MIDI-Regler anzeigen** (mostrar los controles MIDI recibidos). Los ajustes del mod están en alemán.
3. Empieza una canción y mueve el fader que quieras usar. El juego muestra entonces, por ejemplo, «MIDI-Regler 2: 64», es decir, el número 2. Haz lo mismo con el botón.
4. Escribe los números en **Fader für Vocals (CC-Nummer)** (número CC del fader) y **Knopf Ein/Aus (CC-Nummer, -1 = keiner)** (número CC del botón, -1 = ninguno) y vuelve a desactivar la indicación.

Para usar solo las teclas, desactiva **MIDI-Regler nutzen** (usar controlador MIDI).

## 13. Solución de problemas

**«YouTube bot protection blocked the download» / muchos fallos seguidos**
YouTube está bloqueando las descargas anónimas. La solución: en los ajustes, elige el navegador en el que hayas **iniciado sesión** en YouTube, **cierra** ese navegador y vuelve a intentarlo («↻ Reintentar» en las fallidas). Para casos tercos: coloca un `cookies.txt` (extensión de navegador «Get cookies.txt») en la carpeta de canciones.

**El punto de estado de yt-dlp, ffmpeg o Deno sigue en rojo**
Ajustes → Herramientas → «Instalar automáticamente las herramientas que faltan». Si eso también falla (proxy corporativo o similar): instala [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation), [ffmpeg](https://www.gyan.dev/ffmpeg/builds/) y [Deno](https://docs.deno.com/runtime/getting_started/installation/) (2.3 o posterior, en Windows `winget install DenoLand.Deno`) a mano, añádelos al PATH y reinicia la aplicación.

**El punto de estado de IA está en rojo o en amarillo**
Rojo significa: sin configurar o dañado. Sin configurar es normal mientras no quieras crear canciones tú mismo ([capítulo 9](#9-crear-canciones-tú-mismo)). Si la configuración falló en algún paso, Ajustes → Entorno de IA muestra el último error; «Intentar de nuevo» o «Reinstalar» lo vuelve a montar. Amarillo significa: desactualizado — tras una actualización de la aplicación, el entorno también necesita actualizarse: Ajustes → Entorno de IA → «Actualizar ahora». Debajo del error aparece **«Qué puedes hacer»** cuando la aplicación reconoce la causa (sin red, disco lleno, falta Visual C++ Runtime, archivo bloqueado). Si no avanzas: **Ajustes → App → «Informar de un error»** abre un formulario ya rellenado en GitHub.

**Canción descargada, pero el vídeo va desfasado respecto a la letra**
Borra la carpeta de la canción, pulsa «Actualizar» en la colección y vuelve a descargarla — la aplicación toma las correcciones de VIDEOGAP de los comentarios de USDB automáticamente. Si el desfase está en la propia letra, ayuda el **GAP** del [editor de corrección](#10-corregir-notas-el-editor-de-corrección).

**La colección sigue mostrando canciones borradas / faltan carpetas nuevas**
«Actualizar» en la colección (concilia con el disco) o «Importar colección» (recoge las carpetas nuevas).

**La importación dice «X sin vídeo»**
Es normal en colecciones a las que les faltan vídeos. Esas canciones están registradas (sin descarga duplicada), pero solo aparecen en la lista tras una [reparación](#8-reparar-vídeos).

**Cantar encima: «No hay micrófono disponible»**
Comprueba que haya un micrófono conectado y que Windows permita el acceso: Configuración de Windows → Privacidad → Micrófono.

**La aplicación pide una clave de Last.fm**
Solo la fuente Last.fm necesita una — gratis en [last.fm/api/account/create](https://www.last.fm/api/account/create), o quédate simplemente con Deezer.

**Melody Mania: el fader o el botón no hacen nada**
¿Tiene la canción pistas separadas? Si no las tiene, el juego lo avisa una vez al empezar la canción. Si las tiene: conecta el controlador antes de empezar la canción, cierra los programas que lo estén usando y comprueba los números CC con **Empfangene MIDI-Regler anzeigen** (ver [capítulo 12](#12-voz-en-directo-en-melody-mania)). En **Ajustes → Melody Mania** la aplicación muestra si los dos mods están instalados y activados.

---

¿Preguntas, fallos, deseos? → [GitHub Issues](https://github.com/normannormalmann/ultrastar-dlh/issues)
