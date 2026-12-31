🇬🇧 [English](README.en.md) | 🇩🇪 [Deutsch](README.md) | 🇪🇸 Español

# UltraStar - Dirty Little Helper

**La aplicación de escritorio que crea, mantiene y hace buscable tu colección de karaoke UltraStar — y convierte cualquier tema en una canción para cantar.**

[![Buy me a coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/normanschou)

Busca en la mayor base de datos de UltraStar (USDB), descarga carpetas de canciones completas y listas para cantar —letra, carátula y vídeo de una sola vez— y administra decenas de miles de canciones con filtros de verdad. Sin montajes manuales, sin carpetas rotas. Buscar, descargar, cantar.

¿Tu canción favorita no está en la base de datos? Entonces **créala tú:** la IA separa la voz, alinea la letra con el canto y detecta las notas — el resultado es una canción terminada con notas que puedes pulir en el editor.

🎤 **Hecha para [Melody Mania](https://store.steampowered.com/search/?term=Melody%20Mania) en Steam** — e igual de bien para UltraStar Deluxe, Vocaluxe y UltraStar Play.

➡️ **¿Es tu primera vez? [Ve al tutorial paso a paso](docs/TUTORIAL.es.md)**


![Búsqueda con cotejo de la colección](docs/screenshots/es/search.png)

| Editor de corrección | Crear una canción |
| :---: | :---: |
| ![Editor de corrección](docs/screenshots/es/editor.png) | ![Crear una canción](docs/screenshots/es/create-source.png) |
| **Colección** | **Cola con creaciones** |
| ![Colección](docs/screenshots/es/library.png) | ![Cola con creaciones](docs/screenshots/es/queue-creations.png) |

<sub>Las imágenes muestran una colección de demostración con intérpretes y títulos inventados.</sub>

---

## ✨ Funciones

### Buscar y descargar
- **Búsqueda en USDB con filtros de verdad:** idioma, género, año, golden notes y songcheck — en el servidor y sobre toda la base de datos, con ordenación seleccionable (última modificación, intérprete, título, año, valoración, visitas). Al cambiar un filtro se vuelve a buscar automáticamente.
- **Cotejo con tu colección dentro de la búsqueda:** las canciones que ya tienes aparecen marcadas (✓) y se omiten automáticamente en las descargas masivas — también las colecciones importadas. Conmutable: mostrar todos los resultados / solo los que faltan / solo los que ya tienes.
- **Descargas masivas:** una canción, la página de resultados completa, todas las páginas de una búsqueda o la base de datos entera a la cola — con progreso, cancelación, reanudación tras un cierre inesperado y reintento de las descargas fallidas.
- **Vista previa de carátulas** en los resultados de búsqueda y en la biblioteca (incluidas las carátulas locales de canciones importadas).
- **Correcciones de VIDEOGAP desde los comentarios de USDB** se aplican automáticamente — el vídeo queda sincronizado con la letra.

### Crear canciones
- **Asistente de cinco pasos:** convierte cualquier tema en una canción cantable — elige la fuente (búsqueda en YouTube, un enlace o un archivo local), obtén la letra, escoge la carátula, revisa y listo.
- **Canalización de IA en segundo plano:** un proceso auxiliar en Python separa la voz, la transcribe, alinea la letra con el canto y detecta los tonos — el resultado es un `song.txt` completo con sus notas.
- **Cola propia:** las creaciones se ejecutan junto a las descargas, con progreso, cancelación y acceso directo a la carpeta terminada.
- **Configuración única:** la aplicación instala por sí sola el entorno de IA (Python, Torch, modelos) con solo pulsar un botón — incluida la detección de GPU si la hay.
- **Editor de corrección:** ajusta las notas, sílabas y sincronización de cualquier canción —creada o descargada— en una vista de piano roll con reproducción, con los puntos dudosos marcados en las canciones creadas, corrección de tonos cantando al micrófono (el editor mide por sí solo el retardo del micrófono y de tu entrada y lo compensa) y soporte para duetos. La versión original se conserva como `song.txt.bak`; si otro programa cambia el archivo con el editor abierto, eliges entre recargar y sobrescribir.

### Biblioteca
- **Importación de archivos existentes:** incorpora colecciones ya montadas (incluso decenas de miles de canciones y estructuras de carpetas anidadas) sin volver a descargar nada — incluidos los metadatos de los archivos song.txt.
- **Filtros por facetas:** idioma, género, rango de años y búsqueda de texto se pueden combinar; los contadores de los desplegables se adaptan a la selección actual; las canciones multilingües aparecen bajo cada uno de sus idiomas. Ordenación A–Z, por año o las más recientes primero. Desplazamiento infinito en lugar de límites de página.
- **Enriquecimiento de géneros:** completa los géneros (y años) que falten a través de una base de datos en línea — a elegir entre Deezer (sin registro), Last.fm (clave de API) o MusicBrainz. Se ejecuta en segundo plano, se puede cancelar en cualquier momento y continúa sin problemas en el siguiente inicio. Si lo deseas, escribe directamente en los archivos song.txt (#GENRE).
- **Reparación de vídeos:** encuentra vídeos que faltan o están dañados y descarga únicamente esos — los metadatos permanecen intactos.
- **Actualizaciones de USDB:** compara en segundo plano tus canciones con la versión actual de USDB. Si quieres, la aplicación acepta por sí sola las correcciones inequívocas y tú decides el resto; cada actualización se puede deshacer.
- **Papelera:** los archivos sustituidos no se borran y se pueden recuperar hasta que vacíes la papelera.
- **Cualquier nombre de archivo:** las canciones se reconocen aunque el archivo no se llame `song.txt`.
- **Separar pistas:** Crea una pista de voz y una instrumental (OGG) con la máxima calidad para cada canción y las enlaza en el song.txt. Se ejecuta desde las herramientas de la biblioteca, se puede cancelar y continúa más tarde.
- **Voz en directo en Melody Mania:** Un mod que instala la app regula la voz original durante la canción con F5/F6/F9: más baja, más alta, cantar libre ↔ cantar con la voz. En Windows también funciona con un controlador MIDI: un fader regula la voz de forma continua.

### Comodidad
- **Todo automático:** la aplicación configura por sí misma tu cuenta de USDB, yt-dlp, ffmpeg y Deno — no hace falta ninguna instalación manual.
- **Configurable:** estructura de carpetas para las descargas nuevas (plana, por intérprete, por letra inicial), descargas simultáneas (1–5), calidad máxima de vídeo (720p/1080p/la mejor) y navegador para las cookies de YouTube.
- **Actualizaciones automáticas:** la aplicación avisa por sí sola de las versiones nuevas y las instala con un botón — se acabó descargarlas a mano.
- **Recorrido y novedades:** un recorrido corto enseña a los usuarios nuevos dónde está cada cosa; después de una actualización aparecen las novedades. Ambos se pueden ver otra vez en los ajustes («Ver el recorrido otra vez», «Ver novedades»).
- **Tres idiomas:** interfaz en alemán, inglés o español — se cambia en los ajustes.
- **Protección contra duplicados entre sesiones**, registro de descargas fallidas en un archivo de Excel y tema oscuro.

---

## 🚀 Instalación (Windows)

1. Descarga el `UltraStar-DLH-Setup-*.exe` más reciente desde las [GitHub Releases](https://github.com/normannormalmann/ultrastar-dlh/releases).
2. Ejecútalo. Windows SmartScreen advierte sobre aplicaciones sin firmar — **«Más información» → «Ejecutar de todas formas»**.
3. Listo. En el primer arranque, la aplicación descarga yt-dlp, ffmpeg y Deno (yt-dlp lo necesita para YouTube) automáticamente y crea una cuenta de USDB.

A partir de ahí la aplicación te avisa cuando hay una versión nueva: **Ajustes → Aplicación → «Buscar actualizaciones»**, descargar y reiniciar. Como el instalador no está firmado, SmartScreen vuelve a preguntar también al actualizar.

Para Linux se incluye un `UltraStar-DLH-*.AppImage` — dale permisos de ejecución y ábrelo.

Instalación detallada, incluida la importación de colecciones: **[Tutorial](docs/TUTORIAL.es.md)**

---

## 💽 Biblioteca en varios discos

Tus canciones pueden estar en varios discos. Todo está en **Ajustes → Biblioteca**:

- **Añadir una carpeta:** «Añadir carpeta…». Las carpetas no pueden estar una dentro de otra.
- **Destino de descarga:** «Usar como destino de descarga» decide adónde van las canciones nuevas.
- **Cambio de letra de unidad:** «Cambiar ruta…», las entradas siguen con la carpeta.
- **Sin conexión:** las canciones de un disco desconectado siguen visibles y no se vuelven a descargar. Al conectarlo, pulsa «Actualizar» en «Descargadas».
- **Paso a la 1.9.0:** en el primer arranque la aplicación asigna una sola vez tu lista a las carpetas y antes la guarda como `downloaded.json.before-1.9.0` (Windows: `%LOCALAPPDATA%\ultrastar-cli\Cache`).

La versión de terminal sigue usando una sola carpeta, el destino de descarga.

Más en **[Tutorial → Biblioteca en varios discos](docs/TUTORIAL.es.md#biblioteca-en-varios-discos)**.

---

## 🖥️ Versión de terminal (CLI/TUI)

Para servidores, usuarios avanzados y macOS/Linux sigue existiendo una interfaz de terminal construida sobre el mismo núcleo (búsqueda, cola, reparación):

```bash
# Requisitos: yt-dlp, ffmpeg, Deno 2.3 o posterior, Bun (https://bun.sh)
bunx --bun github:normannormalmann/ultrastar-dlh
```

| Atajo | Acción |
| :--- | :--- |
| `Tab` / `Enter` | Cambiar de campo / Buscar |
| `↑↓` `←→` | Seleccionar canción / Pasar páginas de resultados |
| `Enter` | Descargar de inmediato |
| `Ctrl+Q` / `Ctrl+A` / `Ctrl+P` | Encolar canción / página / todas las páginas |
| `Ctrl+D` | Iniciar la cola |
| `Ctrl+V` | Modo de reparación |
| `Ctrl+F` | Ver descargas fallidas (reintentar con `Enter`) |
| `Ctrl+S` | Configuración (ruta, navegador de cookies) |
| `Esc` | Volver / Salir |

---

## 🛠️ Cómo funciona

1. **Buscar:** la aplicación se autentica en USDB y consulta la base de datos.
2. **Resolver:** los enlaces de vídeo salen de los comentarios de USDB (incluidas las correcciones de VIDEOGAP allí guardadas); si falta alguno, la aplicación busca directamente en YouTube.
3. **Descargar:** vídeo y audio con `yt-dlp` en la calidad configurada, combinados con `ffmpeg`.
4. **Montar:** la carátula y la letra se obtienen y se guardan como un `song.txt` conforme al estándar — compatible con Melody Mania, UltraStar Deluxe, Vocaluxe y UltraStar Play.
5. **Registrar:** los aciertos y los fallos se anotan localmente (`downloaded.json`, `failed-downloads.xlsx`) — para la protección contra duplicados y para reintentar con comodidad.

---

## 👨‍💻 Desarrollo

El proyecto usa Bun de forma nativa (TypeScript, Effect, Electron + React, Ink para la TUI).

```bash
git clone https://github.com/normannormalmann/ultrastar-dlh.git
cd ultrastar-dlh
bun install

bun run start          # TUI en modo desarrollo
bun run desktop:dev    # Aplicación de escritorio con recarga en caliente
bun run test           # Pruebas unitarias
bun run test:e2e       # Prueba de humo con Playwright (compila primero)
bun run docs:screenshots  # Regenerar las capturas del README y del tutorial (los tres idiomas)
bun run desktop:dist   # Compilar el instalador de la plataforma actual (dist/)
bun run desktop:dist:win     # Forzar la compilación del instalador de Windows
bun run desktop:dist:linux   # Forzar la compilación del AppImage de Linux
bun run lint           # Biome
```

Arquitectura: `src/core/` (núcleo compartido: API de USDB, descargas, almacenamiento, proveedores de géneros) ← `src/desktop/` (Electron: main/preload/renderer con un contrato IPC tipado) y `src/tui/` (Ink). Documentos de diseño en `docs/superpowers/`.

---

## 🚨 Solución de problemas

- **«Sign in to confirm you're not a bot» (protección antibots de YouTube):** en los ajustes, elige el navegador en el que hayas iniciado sesión en YouTube — la aplicación usa sus cookies. Cierra el navegador antes de descargar (si no, la base de datos de cookies queda bloqueada). Como alternativa, coloca un `cookies.txt` en la carpeta de canciones.
- **Faltan yt-dlp, ffmpeg o Deno:** Ajustes → Herramientas → «Instalar automáticamente las herramientas que faltan». Si falla, instálalos a mano, añádelos al PATH y reinicia la aplicación.
- **Las canciones no aparecen en la biblioteca:** ejecuta primero «Importar colección» (recoge los archivos existentes); pulsa «Actualizar» si se han borrado o cambiado carpetas desde fuera.
- **El enriquecimiento de géneros se detiene:** vuelve a iniciarlo — las canciones ya enriquecidas se omiten. Si el problema persiste, cambia de fuente (Ajustes → Fuente de géneros).

Hay más en el **[Tutorial → Solución de problemas](docs/TUTORIAL.es.md#13-solución-de-problemas)**.

## ☕ Apoyar

La aplicación es gratuita y un proyecto de tiempo libre. Una ⭐ en GitHub ayuda a que otros la encuentren, y un café mantiene vivo el desarrollo:

[![Buy me a coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/normanschou)

## 🔗 Enlaces y créditos

- [USDB (UltraStar Database)](https://usdb.animux.de) — la mayor base de datos de letras para UltraStar
- [UltraStar Deluxe](https://github.com/UltraStar-Deluxe/USDX) — el juego de karaoke
- Nació como un fork de [UltraScrap-cli](https://github.com/martiinii/UltraScrap-cli) de Marcin Gąsienica-Makowski — ¡gracias! 🙏

Licencia: [MIT](LICENSE.md)
