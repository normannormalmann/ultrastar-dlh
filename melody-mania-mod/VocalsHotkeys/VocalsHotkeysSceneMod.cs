using System;
using UniInject;
using UnityEngine;
using UnityEngine.InputSystem;

// Live vocals volume while singing. The game plays the separated vocals and
// instrumental tracks whenever VocalsAudioVolumePercent is below 100 and
// observes that setting every frame, so changing it here takes effect at once.
public class VocalsHotkeysSceneMod : ISceneMod
{
    [Inject]
    private VocalsHotkeysModSettings modSettings;

    public void OnSceneEntered(SceneEnteredContext sceneEnteredContext)
    {
        try
        {
            if (sceneEnteredContext.Scene != EScene.SingScene)
            {
                return;
            }
            GameObject gameObject = new GameObject();
            gameObject.name = nameof(VocalsHotkeysBehaviour);
            VocalsHotkeysBehaviour behaviour = gameObject.AddComponent<VocalsHotkeysBehaviour>();
            sceneEnteredContext.SceneInjector
                .WithBindingForInstance(modSettings)
                .Inject(behaviour);
        }
        catch (Exception e)
        {
            Debug.LogException(e);
        }
    }
}

public class VocalsHotkeysBehaviour : MonoBehaviour, INeedInjection
{
    // At 100 % and above the game switches back to the original audio; the
    // switch from there down restarts the stems and can click. 99 sounds the same.
    private const int MaxPercent = 99;
    private const int StepPercent = 10;
    private const float StepRampSeconds = 0.15f;
    private const float ToggleRampSeconds = 0.4f;
    private const float HoldDelaySeconds = 0.3f;
    private const float HoldPercentPerSecond = 25f;
    // A fader sends up to 128 steps; a short glide hides the steps without lag.
    private const float FaderRampSeconds = 0.08f;
    // No notification while a fader is still moving.
    private const float MidiQuietSeconds = 0.4f;
    private const float ShowInputEverySeconds = 0.25f;

    [Inject]
    private Settings settings;

    [Inject]
    private SingSceneControl singSceneControl;

    [Inject]
    private VocalsHotkeysModSettings modSettings;

    private bool hasStems;
    private float current;
    private float target;
    private float rampPerSecond = 1f;
    private int lastNonZero = MaxPercent;
    private float holdSeconds;
    private bool notifyWhenSettled;

    // Filled by OnMidiControl, used in the next Update.
    private int pendingFader = -1;
    private bool pendingToggle;
    private int toggleValue = -1;
    private int pendingShowController = -1;
    private int pendingShowValue;
    private float shownAt = -1f;
    private float midiActiveUntil;
    private bool toldNoStems;

    private void Start()
    {
        try
        {
            SongMeta songMeta = singSceneControl.SongMeta;
            hasStems = SongMetaUtils.VocalsAudioResourceExists(songMeta)
                       && SongMetaUtils.InstrumentalAudioResourceExists(songMeta);
            if (hasStems && settings.VocalsAudioVolumePercent >= 100)
            {
                // Start on the stems, so the first key press never switches sources.
                settings.VocalsAudioVolumePercent = MaxPercent;
            }
            current = Mathf.Clamp(settings.VocalsAudioVolumePercent, 0, MaxPercent);
            target = current;
            if (current > 0)
            {
                lastNonZero = Mathf.RoundToInt(current);
            }
            if (hasStems)
            {
                Notify(Mathf.RoundToInt(current));
            }
            ApplyMidiSetting();
        }
        catch (Exception e)
        {
            Debug.LogException(e);
            enabled = false;
        }
    }

    private void Update()
    {
        try
        {
            Keyboard keyboard = Keyboard.current;
            if (keyboard != null)
            {
                HandleKeys(keyboard);
            }
            HandleMidi();
            Ramp();
        }
        catch (Exception e)
        {
            Debug.LogException(e);
            enabled = false;
        }
    }

    private void HandleKeys(Keyboard keyboard)
    {
        bool pressed = keyboard.f5Key.wasPressedThisFrame
                       || keyboard.f6Key.wasPressedThisFrame
                       || keyboard.f9Key.wasPressedThisFrame;
        if (pressed && !hasStems)
        {
            NotificationManager.CreateNotification(Translation.Of("Keine getrennten Spuren für diesen Song"));
            return;
        }
        if (!hasStems)
        {
            return;
        }

        if (keyboard.f9Key.wasPressedThisFrame)
        {
            Toggle();
            return;
        }

        int direction = keyboard.f6Key.isPressed ? 1 : keyboard.f5Key.isPressed ? -1 : 0;
        if (keyboard.f5Key.wasPressedThisFrame || keyboard.f6Key.wasPressedThisFrame)
        {
            holdSeconds = 0;
            SetTarget(Mathf.Round(target) + direction * StepPercent, StepRampSeconds);
            return;
        }
        if (direction == 0)
        {
            holdSeconds = 0;
            return;
        }
        // Held: after a short delay the target keeps gliding.
        holdSeconds += Time.unscaledDeltaTime;
        if (holdSeconds > HoldDelaySeconds)
        {
            target = Mathf.Clamp(target + direction * HoldPercentPerSecond * Time.unscaledDeltaTime, 0, MaxPercent);
            rampPerSecond = Mathf.Max(rampPerSecond, HoldPercentPerSecond);
            notifyWhenSettled = true;
        }
    }

    private void Toggle()
    {
        if (target > 0)
        {
            lastNonZero = Mathf.RoundToInt(target);
            SetTarget(0, ToggleRampSeconds);
        }
        else
        {
            SetTarget(lastNonZero, ToggleRampSeconds);
        }
    }

    private void ApplyMidiSetting()
    {
        if (modSettings.MidiEnabled)
        {
            return;
        }
        // The VocalsMidi mod forwards controllers while singing; tell it to
        // leave the devices alone. Its object may not exist (mod not enabled).
        GameObject forwarder = GameObject.Find("VocalsMidiForwarder");
        if (forwarder != null)
        {
            forwarder.SendMessage("DisableMidi", SendMessageOptions.DontRequireReceiver);
        }
    }

    // Sent by the VocalsMidi mod for every controller that moved: controller
    // number in the high byte, value 0-127 in the low byte.
    private void OnMidiControl(int packed)
    {
        if (!modSettings.MidiEnabled)
        {
            return;
        }
        int controller = packed >> 8;
        int value = packed & 0x7F;
        if (modSettings.ShowMidiInput)
        {
            pendingShowController = controller;
            pendingShowValue = value;
        }
        if (controller == modSettings.FaderController)
        {
            pendingFader = value;
        }
        if (controller == modSettings.ToggleController)
        {
            // A button sends 127 when pressed and 0 when let go; act on the press.
            if (value >= 64 && toggleValue < 64)
            {
                pendingToggle = true;
            }
            toggleValue = value;
        }
    }

    private void HandleMidi()
    {
        if (pendingShowController >= 0)
        {
            ShowMidiInput();
        }
        bool faderMoved = pendingFader >= 0;
        bool togglePressed = pendingToggle;
        int faderValue = pendingFader;
        pendingFader = -1;
        pendingToggle = false;
        if (!faderMoved && !togglePressed)
        {
            return;
        }
        if (!hasStems)
        {
            if (!toldNoStems)
            {
                toldNoStems = true;
                NotificationManager.CreateNotification(Translation.Of("Keine getrennten Spuren für diesen Song"));
            }
            return;
        }
        if (togglePressed)
        {
            Toggle();
            return;
        }
        // Bottom = vocals off, top = 99 %, the fader's position is the volume.
        int percent = Mathf.RoundToInt(faderValue * MaxPercent / 127f);
        if (percent > 0)
        {
            lastNonZero = percent;
        }
        SetTarget(percent, FaderRampSeconds);
        midiActiveUntil = Time.unscaledTime + MidiQuietSeconds;
    }

    // Shows which controller just sent, so its number can be entered in
    // Options -> Mods. Throttled: a moving fader sends dozens of messages.
    private void ShowMidiInput()
    {
        if (Time.unscaledTime - shownAt < ShowInputEverySeconds)
        {
            return;
        }
        shownAt = Time.unscaledTime;
        NotificationManager.CreateNotification(Translation.Of(
            "MIDI-Regler " + pendingShowController + ": " + pendingShowValue));
        pendingShowController = -1;
    }

    private void SetTarget(float value, float rampSeconds)
    {
        target = Mathf.Clamp(value, 0, MaxPercent);
        rampPerSecond = Mathf.Max(Mathf.Abs(target - current) / rampSeconds, 1f);
        notifyWhenSettled = true;
    }

    private void Ramp()
    {
        int actual = settings.VocalsAudioVolumePercent;
        if (Mathf.Approximately(current, target) && actual != Mathf.RoundToInt(current))
        {
            // Changed outside the mod (the game's own vocals slider): glide on
            // from there instead of jumping back to the stale value.
            current = Mathf.Clamp(actual, 0, MaxPercent);
            target = current;
            if (current > 0)
            {
                lastNonZero = Mathf.RoundToInt(current);
            }
        }
        if (!Mathf.Approximately(current, target))
        {
            current = Mathf.MoveTowards(current, target, rampPerSecond * Time.unscaledDeltaTime);
            int rounded = Mathf.RoundToInt(current);
            if (settings.VocalsAudioVolumePercent != rounded)
            {
                settings.VocalsAudioVolumePercent = rounded;
            }
            return;
        }
        // Notifications stack in the game, so show one only once the glide has
        // settled and no key is held any more.
        Keyboard keyboard = Keyboard.current;
        bool held = (keyboard != null && (keyboard.f5Key.isPressed || keyboard.f6Key.isPressed))
                    || Time.unscaledTime < midiActiveUntil;
        if (notifyWhenSettled && !held)
        {
            notifyWhenSettled = false;
            Notify(Mathf.RoundToInt(current));
        }
    }

    private static void Notify(int percent)
    {
        string text = percent == 0 ? "Vocals aus (frei singen)" : $"Vocals: {percent} %";
        NotificationManager.CreateNotification(Translation.Of(text));
    }
}
