// MIDI input for the VocalsHotkeys mod: Windows' winmm driver, every input
// device at once, the latest value of every controller.
//
// This mod needs mscorlib in requiredAssemblies for DllImport, and with it the
// game's compiler sees every other mscorlib type twice (error CS0433 on
// Exception, List, Math, ...). So this file names no library type at all:
// only keywords, primitives and arrays. It is read by
// its own scene mod (1-VocalsMidiSceneMod.cs), which forwards every message
// to VocalsHotkeys with Unity's SendMessage: mods cannot use reflection.

public delegate void VocalsMidiInProc(ulong handle, uint message, ulong instance, ulong param1, ulong param2);

public static class VocalsMidiBridge
{
    private const uint CallbackFunction = 0x30000;
    private const uint MimData = 0x3C3;
    private const int MaxDevices = 16;

    [System.Runtime.InteropServices.DllImportAttribute("winmm.dll")]
    private static extern uint midiInGetNumDevs();

    [System.Runtime.InteropServices.DllImportAttribute("winmm.dll")]
    private static extern uint midiInOpen(out ulong handle, uint deviceId, VocalsMidiInProc callback, ulong instance, uint flags);

    [System.Runtime.InteropServices.DllImportAttribute("winmm.dll")]
    private static extern uint midiInStart(ulong handle);

    [System.Runtime.InteropServices.DllImportAttribute("winmm.dll")]
    private static extern uint midiInStop(ulong handle);

    [System.Runtime.InteropServices.DllImportAttribute("winmm.dll")]
    private static extern uint midiInClose(ulong handle);

    // Kept in a static field: the driver calls it from its own thread for as
    // long as a device is open, so the garbage collector must never take it.
    private static readonly VocalsMidiInProc callback = OnMessage;

    private static readonly ulong[] handles = new ulong[MaxDevices];
    private static int openCount;

    // Written by the driver thread, read by the game thread. Single ints, so
    // every read sees a whole value. values[cc] is -1 until the controller
    // sends; stamps[cc] counts its messages so a repeated value still shows.
    private static readonly int[] values = NewValues();
    private static readonly int[] stamps = new int[128];
    private static volatile int lastController = -1;

    private static int[] NewValues()
    {
        int[] result = new int[128];
        for (int i = 0; i < 128; i++)
        {
            result[i] = -1;
        }
        return result;
    }

    private static void OnMessage(ulong handle, uint message, ulong instance, ulong param1, ulong param2)
    {
        if (message != MimData)
        {
            return;
        }
        int status = (int)(param1 & 0xF0);
        int controller = (int)((param1 >> 8) & 0x7F);
        int value = (int)((param1 >> 16) & 0x7F);
        if (status != 0xB0)
        {
            return;
        }
        values[controller] = value;
        stamps[controller] = stamps[controller] + 1;
        lastController = controller;
    }

    /// <summary>Number of input devices on the system; -1 without winmm (Linux).</summary>
    public static int DeviceCount()
    {
        try
        {
            return (int)midiInGetNumDevs();
        }
        catch
        {
            return -1;
        }
    }

    /// <summary>Opens every input device. Returns how many opened; -1 without winmm.</summary>
    public static int Open()
    {
        Close();
        try
        {
            uint count = midiInGetNumDevs();
            for (uint id = 0; id < count && openCount < MaxDevices; id++)
            {
                ulong handle;
                if (midiInOpen(out handle, id, callback, 0, CallbackFunction) != 0)
                {
                    continue;
                }
                if (midiInStart(handle) != 0)
                {
                    midiInClose(handle);
                    continue;
                }
                handles[openCount] = handle;
                openCount++;
            }
            return openCount;
        }
        catch
        {
            return -1;
        }
    }

    public static void Close()
    {
        try
        {
            for (int i = 0; i < openCount; i++)
            {
                midiInStop(handles[i]);
                midiInClose(handles[i]);
                handles[i] = 0;
            }
        }
        catch
        {
        }
        openCount = 0;
    }

    /// <summary>Latest value 0-127 of a controller (CC number), -1 if none yet.</summary>
    public static int Value(int controller)
    {
        return controller >= 0 && controller < 128 ? values[controller] : -1;
    }

    /// <summary>Message count of a controller; changes whenever it sends.</summary>
    public static int Stamp(int controller)
    {
        return controller >= 0 && controller < 128 ? stamps[controller] : 0;
    }

    /// <summary>The controller that sent last, -1 if none yet.</summary>
    public static int LastController()
    {
        return lastController;
    }
}
