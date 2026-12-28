using UnityEngine;

// While a song is sung: opens every MIDI input and forwards each controller
// that sent since the last frame to VocalsHotkeys, by name with Unity's
// SendMessage (mods cannot reference each other or use reflection).
// Like 0-VocalsMidiBridge.cs, this file names no mscorlib type (see there).
public class VocalsMidiSceneMod : ISceneMod
{
    public void OnSceneEntered(SceneEnteredContext sceneEnteredContext)
    {
        if (sceneEnteredContext.Scene != EScene.SingScene)
        {
            return;
        }
        GameObject gameObject = new GameObject();
        gameObject.name = "VocalsMidiForwarder";
        gameObject.AddComponent<VocalsMidiForwarder>();
    }
}

public class VocalsMidiForwarder : MonoBehaviour
{
    // Must match the GameObject name and method in VocalsHotkeys.
    private const string Receiver = "VocalsHotkeysBehaviour";
    private const string Method = "OnMidiControl";
    // VocalsHotkeys can switch MIDI off; give its Start a frame to say so
    // before the devices are taken (an open input is exclusive on Windows).
    private const int OpenAfterFrames = 2;

    private readonly int[] seen = new int[128];
    private int openAtFrame;
    private bool opened;
    private bool disabled;
    private GameObject receiver;

    private void Start()
    {
        openAtFrame = Time.frameCount + OpenAfterFrames;
    }

    // Called by VocalsHotkeys when MIDI is switched off in Options -> Mods.
    public void DisableMidi()
    {
        disabled = true;
        if (opened)
        {
            VocalsMidiBridge.Close();
            opened = false;
        }
    }

    private void Update()
    {
        if (disabled)
        {
            return;
        }
        if (!opened)
        {
            if (Time.frameCount < openAtFrame)
            {
                return;
            }
            int count = VocalsMidiBridge.Open();
            Debug.Log("VocalsMidi: MIDI inputs opened: " + count);
            if (count <= 0)
            {
                // Nothing to read (no device, or no winmm on this system).
                disabled = true;
                return;
            }
            opened = true;
            // Ignore what earlier songs left behind.
            for (int controller = 0; controller < 128; controller++)
            {
                seen[controller] = VocalsMidiBridge.Stamp(controller);
            }
            return;
        }
        Forward();
    }

    private void Forward()
    {
        for (int controller = 0; controller < 128; controller++)
        {
            int stamp = VocalsMidiBridge.Stamp(controller);
            if (stamp == seen[controller])
            {
                continue;
            }
            seen[controller] = stamp;
            if (receiver == null)
            {
                receiver = GameObject.Find(Receiver);
                if (receiver == null)
                {
                    return;
                }
            }
            // One int: controller number in the high byte, value 0-127 below.
            int packed = (controller << 8) | VocalsMidiBridge.Value(controller);
            receiver.SendMessage(Method, packed, SendMessageOptions.DontRequireReceiver);
        }
    }

    private void OnDestroy()
    {
        if (opened)
        {
            VocalsMidiBridge.Close();
            opened = false;
        }
    }
}
