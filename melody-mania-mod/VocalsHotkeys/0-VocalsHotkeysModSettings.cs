using System.Collections.Generic;

// Options -> Mods. The game stores these values and injects them into the
// scene mod. Controller numbers are MIDI control change (CC) numbers.
public class VocalsHotkeysModSettings : IModSettings
{
    public bool MidiEnabled { get; set; } = true;
    public int FaderController { get; set; } = VocalsMidiDefaults.FaderController;
    public int ToggleController { get; set; } = VocalsMidiDefaults.ToggleController;
    public bool ShowMidiInput { get; set; } = false;

    public List<IModSettingControl> GetModSettingControls()
    {
        return new List<IModSettingControl>()
        {
            new BoolModSettingControl(() => MidiEnabled, newValue => MidiEnabled = newValue) { Label = "MIDI-Regler nutzen" },
            new IntModSettingControl(() => FaderController, newValue => FaderController = newValue) { Label = "Fader für Vocals (CC-Nummer)" },
            new IntModSettingControl(() => ToggleController, newValue => ToggleController = newValue) { Label = "Knopf Ein/Aus (CC-Nummer, -1 = keiner)" },
            new BoolModSettingControl(() => ShowMidiInput, newValue => ShowMidiInput = newValue) { Label = "Empfangene MIDI-Regler anzeigen" },
        };
    }
}

public static class VocalsMidiDefaults
{
    // Korg nanoKONTROL Studio as delivered (measured on a real unit): fader of
    // track 1 sends CC 91, its M button CC 29.
    public const int FaderController = 91;
    public const int ToggleController = 29;
}
