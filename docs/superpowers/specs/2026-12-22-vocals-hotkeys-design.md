# Vocals per Taste (Melody-Mania-Mod) – Design

Stand: 2026-12-22 · Größe: kleines Projekt (eine Mod plus ein Installationsknopf in der App)

## Warum

Bei Karaoke-Abenden wollen manche Sänger mit dem Original-Gesang mitsingen, andere frei singen.
Das soll jeder Sänger **live, mitten im Song, per Taste** umstellen können. Mikrofone und
Gesamtlautstärke des Spiels regelt heute ein kleiner USB-Mixer. Mit Taste plus Mixer sind
Gesang und Instrumental getrennt steuerbar: Der Mixer-Fader regelt das Spiel insgesamt, die
Tasten den Gesangsanteil darin.

## Ziele

- In Melody Mania während des Singens: Vocals leiser und lauter, dazu ein Umschalter
  „frei singen ↔ mitsingen“.
- Wirkt sofort und bleibt synchron zum Song.
- Kurze Einblendung des neuen Werts („Vocals: 40 %“).
- Die App installiert die Mod mit einem Klick in Melody Mania.

## Nicht-Ziele

- Getrennte Hardware-Kanäle für Gesang und Instrumental (Weg B, verworfen: Melody Mania mischt
  auf ein Ausgabegerät).
- MIDI-Fader (Weg C, später; soll auf dieselbe Mod aufsetzen).
- UltraStar Deluxe.

## Anti-Ziele

- Darf das Spiel nicht destabilisieren: Ein Fehler in der Mod bleibt im Log und bricht keinen
  Song ab.
- Keine Taste, die im Sing-Bildschirm schon belegt ist.

## Ansätze

- **A – Melody-Mania-Mod mit Tasten (gewählt).** Die Mod ändert den Wert
  `VocalsAudioVolumePercent`, den das Spiel live beobachtet (`SingSceneAlternativeAudioPlayer`).
  Laut Quellcode und den mitgelieferten Beispiel-Mods ist das machbar und verlässlich.
- B – Getrennte Mixer-Kanäle: Das Spiel gibt nur einen Strom aus; mit Quadro-Ausgabe
  wäre es zu fummelig. Verworfen.
- C – MIDI-Fader: später, als Erweiterung derselben Mod.

## Verhalten (Mod)

- Aktiv nur im Sing-Bildschirm (`ISceneMod`, `EScene.SingScene`), Muster wie die Beispiel-Mod
  `GapQuickFixer`: ein MonoBehaviour fragt in `Update()` die Tastatur ab
  (`UnityEngine.InputSystem`).
- Tasten (in den Mod-Einstellungen des Spiels änderbar):
  - **F5:** Vocals −10 %.
  - **F6:** Vocals +10 %.
  - **F9:** Umschalter. Steht der Wert über 0, geht er auf 0 („frei singen“). Steht er auf 0,
    geht er auf den letzten Wert über 0 zurück, auf 99 %, wenn es keinen gab.
- **Weich statt sprunghaft** (Wunsch des Nutzers: „Das soll wirklich smooth werden“):
  - Jede Änderung setzt nur einen Zielwert. Die Mod führt `VocalsAudioVolumePercent` Bild für
    Bild dorthin: F5/F6 brauchen etwa 150 ms, der Umschalter F9 blendet in etwa 400 ms über.
    Damit gibt es weder Klicks noch harte Sprünge; die Gesangsspur läuft bei 0 % stumm weiter.
  - Taste gedrückt halten regelt weiter: etwa 25 % pro Sekunde, nach einer kurzen
    Anlaufverzögerung von 300 ms.
  - Obergrenze 99 %, siehe „Geklärt“ unten: der Wechsel zum Original bei 100 % kann knacken.
  - Eine Einblendung erst, wenn das Gleiten zur Ruhe kommt (Meldungen stapeln sich im Spiel).
- Der Wert bleibt immer zwischen 0 und 99. Er ist die globale Spieleinstellung und gilt damit
  auch für den nächsten Song.
- Einblendung bei jeder Änderung: „Vocals: 40 %“. Bei 0 %: „Vocals aus (frei singen)“.
- Beim Songstart wird der aktuelle Wert kurz eingeblendet, damit der nächste Sänger sieht, was
  eingestellt ist.
- Hat der Song keine getrennten Spuren, spielt Melody Mania ohnehin das Original. Die Mod
  blendet dann „Keine getrennten Spuren für diesen Song“ ein, statt so zu tun, als wirke es.
- Jeder Fehler wird mit `Debug.LogException` gefangen und abgefangen.

## Verhalten (App)

- Der Mod-Quelltext liegt im Repo (`melody-mania-mod/VocalsHotkeys/`). Er wird als
  `extraResource` mitgeliefert, genau wie `python-sidecar`.
- Einstellungen → neuer Abschnitt „Melody Mania“:
  - Status: „nicht gefunden“, „Mod nicht installiert“, „installiert“ oder „veraltet“. Den Status
    liest die App aus der Version in `modinfo.yml`.
  - Knopf „Vocals-Tasten installieren“ bzw. „aktualisieren“: kopiert die Mod nach
    `%USERPROFILE%\AppData\LocalLow\melodymania\Melody Mania\Mods\VocalsHotkeys` (unter Linux
    `~/.config/unity3d/melodymania/Melody Mania/Mods/VocalsHotkeys`).
  - Hinweis darunter: welche Tasten es gibt, und dass Melody Mania neu gestartet werden muss.
- Alle Texte in de/en/es; README und TUTORIAL in allen drei Sprachen ergänzen.

## Meine Entscheidungen (bitte prüfen)

- Tasten F5/F6/F9 und Schritte von 10 %.
- Der Wert ist global, nicht pro Sänger. Die Einblendung beim Songstart gleicht das aus.
- Installation über die App, damit andere Nutzer der App die Mod nicht von Hand kopieren müssen.

## Geklärt am Quellcode (UltraStar Play, master) und auf dem Rechner

- `[Inject] private Settings settings;` funktioniert (`CommonSceneObjectsBinder.cs:95`).
  `VocalsAudioVolumePercent` ist ein `int`; eine einfache Zuweisung genügt, weil das Spiel den Wert
  per `ObserveEveryValueChanged` abfragt.
- **Mods sind nicht von selbst aktiv.** Geladen wird nur, was in `Settings.json` unter
  `EnabledMods` steht (Standard: leer). Die App trägt die Mod dort ein, aber nur, wenn Melody Mania
  nicht läuft, weil das Spiel die Datei beim Beenden überschreibt. Läuft es, nennt der Hinweis den
  Weg im Spiel: Optionen → Mods → Haken setzen.
- Datenordner von Melody Mania (auf dem Rechner geprüft):
  `%USERPROFILE%\AppData\LocalLow\melodymania\Melody Mania` (Linux:
  `~/.config/unity3d/melodymania/Melody Mania`); Mods liegen in `Mods/<Name>/` mit `modinfo.yml`.
- F5, F6, F9 sind im Spiel unbelegt (belegt sind F1, F2, F8, F10, F11). F7 öffnet die mitgelieferte
  IngameDebugConsole (im Spiel bemerkt am 22.12.2026), daher F9 als Umschalter.
- `NotificationManager` stapelt Meldungen und kann keine aktualisieren. Deshalb erscheint eine
  Meldung erst, wenn das Gleiten zur Ruhe gekommen ist: höchstens eine pro Tastendruck bzw. pro
  Halten.
- Bei ≥ 100 % spielt das Spiel das Original. Der Wechsel von 100 % abwärts startet die Spuren neu
  und springt an die Songstelle (möglicher Knackser). Deshalb regelt die Mod höchstens bis 99 %.
  Beim Songstart setzt sie 100 % still auf 99 %, wenn der Song Spuren hat; 99 % und 100 % klingen
  gleich. F9 „voll“ heißt 99 %.
- `modinfo.yml` braucht `requiredAssemblies: [Unity.InputSystem]` für die Tastatur.

## Prüfung

Melody Mania starten und im Log nachsehen, ob die Mod ohne Kompilierfehler lädt (das kann ich
selbst). Den Tastendruck im Song testet der Nutzer.

## Nachtrag 28.12.2026: Weg C, MIDI-Fader

**Ziel:** Ein Fader eines MIDI-Controllers (gekauft: Korg nanoKONTROL Studio) stellt die Vocals-Lautstärke direkt ein, unten 0 %, oben 99 %. Ein Knopf schaltet wie F9. Die Tasten bleiben; was zuletzt bewegt wurde, gilt.

**Was das Spiel erlaubt (im Spiel gemessen):**
- Mods kompiliert Melody Mania mit Mono.CSharp. `System.Runtime.InteropServices` und `System.Reflection` sind für Mods nicht sichtbar.
- Mit `requiredAssemblies: [mscorlib]` geht `DllImport` auf `winmm.dll`, aber dann ist jeder genannte mscorlib-Typ doppelt (CS0433: `Exception`, `List`, `Math`, ...).
- `SendMessage` zwischen GameObjects funktioniert über Mod-Grenzen.

**Aufbau:**
- `VocalsMidi` (neue Mod, mit mscorlib): `0-VocalsMidiBridge.cs` öffnet alle MIDI-Eingänge über winmm und merkt sich je Controller den letzten Wert; nur Schlüsselwörter, Primitive und Arrays. `1-VocalsMidiSceneMod.cs` öffnet die Geräte im Song und schickt jeden bewegten Controller per `SendMessage("OnMidiControl", controller << 8 | value)` an `VocalsHotkeysBehaviour`.
- `VocalsHotkeys` (1.1.0, ohne mscorlib): Einstellungen unter Optionen → Mods (`0-VocalsHotkeysModSettings.cs`: MIDI an/aus, Fader-CC, Knopf-CC, empfangene Regler anzeigen) und die ganze Logik. Fader: Zielwert mit 80 ms Gleiten; Benachrichtigung erst, wenn der Fader 0,4 s ruht. Knopf: reagiert auf das Drücken (Wert ≥ 64 nach < 64). MIDI aus: schickt `DisableMidi` an die Brücke, die die Geräte dann nicht öffnet.
- Die App installiert und schaltet beide Mods zusammen ein; Status „installiert“ nur, wenn beide aktuell sind. Beim Installieren werden Dateien, die eine ältere Version hinterlassen hat, entfernt (das Spiel kompiliert jede `.cs` im Ordner).

**Offen bis zum Gerät:** Die Vorgaben Fader-CC 2 und Knopf-CC 29 sind nicht am echten nanoKONTROL Studio geprüft; die Anzeige „Empfangene MIDI-Regler“ zeigt die richtigen Nummern. Getestet am 28.12.2026 im laufenden Song (Mamma Mia) mit einem virtuellen loopMIDI-Gerät: Fader runter/hoch regelt die Vocals ohne Sprünge, der Knopf blendet aus und wieder ein, die Hinweise kommen erst, wenn der Fader ruht.
