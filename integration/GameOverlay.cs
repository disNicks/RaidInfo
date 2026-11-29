using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace RaidInfo
{
    public sealed class GameOverlay : Form
    {
        private const int ClickDelayMs = 320;
        private const int WM_INPUT = 0x00FF;
        private const int RID_INPUT = 0x10000003;
        private readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 16 };
        private readonly Stopwatch clock = Stopwatch.StartNew();
        private readonly QuestPrompt quest;
        private readonly QuestNotice notices;
        private readonly IntPtr input = Marshal.AllocHGlobal(64);
        private readonly Font heading = new Font("Segoe UI", 11, FontStyle.Bold);
        private readonly Font hint = new Font("Segoe UI", 9);
        private readonly JavaScriptSerializer reader = new JavaScriptSerializer { MaxJsonLength = 5 * 1024 * 1024 };
        private readonly JavaScriptSerializer writer = new JavaScriptSerializer();
        private IntPtr gameWindow;
        private IntPtr knownWindow;
        private uint knownPid;
        private bool knownGame;
        private bool mWasDown;
        private bool virtualPointer;
        private PointF pointer;
        private RectangleF mapArea;
        private Bitmap image;
        private string frameId;
        private string context;
        private Mark pending;
        private NotifyIcon tray;
        private ContextMenuStrip trayMenu;
        private Icon trayImage;
        private string appUrl;
        private bool resourcesDisposed;

        private sealed class Mark
        {
            public string Frame, Context;
            public double X, Y;
            public PointF Pointer;
            public long At;
        }

        public sealed class MapFrame
        {
            public bool clear { get; set; }
            public QuestPromptData questPrompt { get; set; }
            public bool? watchQuestNotices { get; set; }
            public string id { get; set; }
            public string context { get; set; }
            public string png { get; set; }
        }

        public static void Run(string url, string trayIconPath)
        {
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
            catch (EntryPointNotFoundException) { SetProcessDPIAware(); }
            Application.EnableVisualStyles();
            using (var window = new GameOverlay())
            {
                window.appUrl = url;
                window.Initialize(trayIconPath);
                Application.Run();
            }
        }

        private GameOverlay()
        {
            quest = new QuestPrompt(Write);
            notices = new QuestNotice(count => Write(new { type = "quest-toast", count }));
            Text = "RaidInfo Overlay";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            TopMost = true;
            Opacity = 0.69;
            DoubleBuffered = true;
            BackColor = Color.FromArgb(14, 24, 21);
            timer.Tick += OnTimer;
        }

        protected override bool ShowWithoutActivation { get { return true; } }

        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                // WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT.
                cp.ExStyle |= 0x08000000 | 0x00080000 | 0x00000080 | 0x00000020;
                return cp;
            }
        }

        private void Initialize(string trayIconPath)
        {
            trayMenu = new ContextMenuStrip();
            trayMenu.Items.Add("Открыть RaidInfo", null, (sender,args) => OpenApp());
            trayMenu.Items.Add(new ToolStripSeparator());
            trayMenu.Items.Add("Завершить RaidInfo", null, (sender,args) => {
                Write(new { type = "quit" });
                Close();
                Application.ExitThread();
            });
            if (File.Exists(trayIconPath))
                trayImage = new Icon(trayIconPath, SystemInformation.SmallIconSize);
            tray = new NotifyIcon { Icon = trayImage ?? SystemIcons.Application, Text = "RaidInfo", ContextMenuStrip = trayMenu, Visible = true };
            tray.DoubleClick += (sender,args) => OpenApp();
            var mouse = new RawDevice { UsagePage = 1, Usage = 2, Flags = 0x100, Target = Handle };
            // INPUTSINK observes a copy of mouse input. Windows still sends it to the game.
            if (!RegisterRawInputDevices(new[] { mouse }, 1, (uint)Marshal.SizeOf(typeof(RawDevice))))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            var receive = new Thread(ReadFrames) { IsBackground = true };
            receive.Start();
            timer.Start();
        }

        private void OpenApp()
        {
            try { Process.Start(new ProcessStartInfo(appUrl) { UseShellExecute = true }); }
            catch (System.ComponentModel.Win32Exception e) { MessageBox.Show(e.Message, "RaidInfo"); }
        }

        private void ReadFrames()
        {
            try
            {
                string line;
                while ((line = Console.ReadLine()) != null)
                {
                    try
                    {
                        var frame = reader.Deserialize<MapFrame>(line);
                        if (frame.questPrompt != null)
                        {
                            BeginInvoke(new Action(() => quest.SetNotice(frame.questPrompt, GameClient(ForegroundGame()), clock.ElapsedMilliseconds)));
                            continue;
                        }
                        if (frame.watchQuestNotices.HasValue)
                        {
                            BeginInvoke(new Action(() => notices.SetEnabled(frame.watchQuestNotices.Value)));
                            continue;
                        }
                        if (frame.clear)
                        {
                            BeginInvoke(new Action(ClearFrame));
                            continue;
                        }
                        using (var bytes = new MemoryStream(Convert.FromBase64String(frame.png)))
                        using (var original = Image.FromStream(bytes))
                        {
                            if (original.Width > 1600 || original.Height > 1600) continue;
                            var copy = new Bitmap(original);
                            try { BeginInvoke(new Action(() => ApplyFrame(frame, copy))); }
                            catch (InvalidOperationException) { copy.Dispose(); return; }
                        }
                    }
                    catch (Exception e)
                    {
                        Console.Error.WriteLine(e.Message);
                    }
                }
            }
            finally
            {
                if (!IsDisposed) try { BeginInvoke(new Action(() => { Close(); Application.ExitThread(); })); }
                catch (InvalidOperationException) { }
            }
        }

        private void ApplyFrame(MapFrame frame, Bitmap bitmap)
        {
            if (resourcesDisposed) { bitmap.Dispose(); return; }
            bool resetPointer = image == null;
            if (context != frame.context && pending != null) Commit(false, pending);
            if (image != null) image.Dispose();
            image = bitmap;
            frameId = frame.id;
            context = frame.context;
            FitMap();
            if (resetPointer) pointer = new PointF(mapArea.X + mapArea.Width / 2, mapArea.Y + mapArea.Height / 2);
            Invalidate();
        }

        private void ClearFrame()
        {
            quest.Clear();
            if (pending != null) Commit(false, pending);
            if (image != null) { image.Dispose(); image = null; }
            frameId = null;
            context = null;
            mapArea = RectangleF.Empty;
            Invalidate();
        }

        private void Write(object value)
        {
            Console.WriteLine(writer.Serialize(value));
        }

        private IntPtr ForegroundGame()
        {
            IntPtr window = GetForegroundWindow();
            if (window == IntPtr.Zero) return window;
            uint pid;
            GetWindowThreadProcessId(window, out pid);
            if (window != knownWindow || pid != knownPid)
            {
                knownWindow = window;
                knownPid = pid;
                knownGame = false;
                try
                {
                    using (var process = Process.GetProcessById((int)pid))
                        knownGame = string.Equals(process.ProcessName, "EscapeFromTarkov", StringComparison.OrdinalIgnoreCase);
                }
                catch (ArgumentException) { }
                catch (System.ComponentModel.Win32Exception) { }
            }
            return knownGame && !IsIconic(window) ? window : IntPtr.Zero;
        }

        private void OnTimer(object sender, EventArgs args)
        {
            IntPtr foreground = ForegroundGame();
            quest.Step(foreground != IntPtr.Zero, quest.Visible ? GameClient(foreground) : Rectangle.Empty, clock.ElapsedMilliseconds);
            if (foreground != IntPtr.Zero && notices.FrameDue(clock.ElapsedMilliseconds))
                notices.Step(GameClient(foreground), clock.ElapsedMilliseconds);
            bool down = (GetAsyncKeyState(0x4D) & 0x8000) != 0;
            bool toggle = down && !mWasDown && (GetAsyncKeyState(0x11) & 0x8000) == 0 &&
                (GetAsyncKeyState(0x12) & 0x8000) == 0;
            mWasDown = down;
            if (Visible && (foreground != gameWindow || toggle)) CloseMap();
            else if (!Visible && toggle && foreground != IntPtr.Zero) OpenMap(foreground);

            if (!Visible) return;
            if (pending != null && clock.ElapsedMilliseconds - pending.At >= ClickDelayMs) Commit(false, pending);
            PositionOverGame();
            var cursor = new CursorState { Size = Marshal.SizeOf(typeof(CursorState)) };
            Rect clip;
            virtualPointer = !GetCursorInfo(ref cursor) || (cursor.Flags & 1) == 0 ||
                (GetClipCursor(out clip) && (clip.Right - clip.Left <= 2 || clip.Bottom - clip.Top <= 2));
            if (!virtualPointer)
            {
                Point p = PointToClient(Cursor.Position);
                if (pointer != p) { pointer = p; Invalidate(); }
            }
        }

        private void OpenMap(IntPtr window)
        {
            gameWindow = window;
            if (!PositionOverGame()) return;
            if (image != null) pointer = new PointF(mapArea.X + mapArea.Width / 2, mapArea.Y + mapArea.Height / 2);
            Show();
            Write(new { type = "show" });
        }

        private void CloseMap()
        {
            if (pending != null) Commit(false, pending);
            Hide();
            Write(new { type = "hide" });
        }

        private bool PositionOverGame()
        {
            Rectangle client = GameClient(gameWindow);
            int width = client.Width, height = client.Height;
            if (width < 240 || height < 180) return false;
            var target = new Rectangle(client.X + width / 12, client.Y + height / 14, width * 5 / 6, height * 6 / 7);
            if (Bounds != target)
            {
                Bounds = target;
                FitMap();
                Invalidate();
            }
            return true;
        }

        private static Rectangle GameClient(IntPtr window)
        {
            Rect area;
            var origin = new XY();
            if (window == IntPtr.Zero || !GetClientRect(window, out area) || !ClientToScreen(window, ref origin)) return Rectangle.Empty;
            return new Rectangle(origin.X, origin.Y, area.Right - area.Left, area.Bottom - area.Top);
        }

        private void FitMap()
        {
            if (image == null) return;
            float scale = Math.Min((ClientSize.Width - 20f) / image.Width, (ClientSize.Height - 67f) / image.Height);
            float width = image.Width * scale, height = image.Height * scale;
            mapArea = new RectangleF((ClientSize.Width - width) / 2, (ClientSize.Height - 33 - height) / 2 + 14, width, height);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBilinear;
            using (var border = new Pen(Color.FromArgb(129, 159, 105)))
                g.DrawRectangle(border, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
            g.DrawString("RAIDINFO  ·  КАРТА РЕЙДА", heading, Brushes.WhiteSmoke, 14, 9);
            g.DrawString("M — закрыть   ·   Колёсико — метка   ·   Двойное нажатие колёсика — враг",
                hint, Brushes.WhiteSmoke, 14, ClientSize.Height - 26);
            if (image == null)
            {
                g.DrawString("Загрузка карты из вкладки RaidInfo…", heading, Brushes.WhiteSmoke, 14, 42);
                return;
            }
            g.DrawImage(image, mapArea);
            if (!mapArea.Contains(pointer)) return;
            using (var outer = new Pen(Color.Black, 4))
            using (var inner = new Pen(Color.White, 2))
            {
                DrawPointer(g, outer);
                DrawPointer(g, inner);
            }
        }

        private void DrawPointer(Graphics g, Pen pen)
        {
            g.DrawEllipse(pen, pointer.X - 6, pointer.Y - 6, 12, 12);
            g.DrawLine(pen, pointer.X - 9, pointer.Y, pointer.X + 9, pointer.Y);
            g.DrawLine(pen, pointer.X, pointer.Y - 9, pointer.X, pointer.Y + 9);
        }

        protected override void WndProc(ref Message message)
        {
            if (message.Msg == WM_INPUT && Visible && GetForegroundWindow() == gameWindow)
                OnRawMouse(message.LParam);
            base.WndProc(ref message);
        }

        private void OnRawMouse(IntPtr handle)
        {
            uint size = 64, header = (uint)(8 + 2 * IntPtr.Size);
            uint read = GetRawInputData(handle, RID_INPUT, input, ref size, header);
            if (read < header + 24 || read == uint.MaxValue || Marshal.ReadInt32(input) != 0) return;
            int offset = (int)header;
            if (virtualPointer && !mapArea.IsEmpty && (Marshal.ReadInt16(input, offset) & 1) == 0)
            {
                int dx = Marshal.ReadInt32(input, offset + 12), dy = Marshal.ReadInt32(input, offset + 16);
                if (dx != 0 || dy != 0)
                {
                    pointer.X = Math.Max(mapArea.Left, Math.Min(mapArea.Right - 1, pointer.X + dx));
                    pointer.Y = Math.Max(mapArea.Top, Math.Min(mapArea.Bottom - 1, pointer.Y + dy));
                    Invalidate();
                }
            }
            if ((Marshal.ReadInt16(input, offset + 4) & 0x10) == 0 || frameId == null) return;
            if (!virtualPointer) pointer = PointToClient(Cursor.Position);
            if (mapArea.Contains(pointer)) MiddleClick();
        }

        private void MiddleClick()
        {
            var mark = new Mark {
                Frame = frameId, Context = context, Pointer = pointer, At = clock.ElapsedMilliseconds,
                X = (pointer.X - mapArea.Left) / mapArea.Width, Y = (pointer.Y - mapArea.Top) / mapArea.Height
            };
            if (pending != null)
            {
                float dx = mark.Pointer.X - pending.Pointer.X, dy = mark.Pointer.Y - pending.Pointer.Y;
                bool pair = mark.Context == pending.Context && mark.At - pending.At <= ClickDelayMs && dx * dx + dy * dy <= 24 * 24;
                if (pair) { Commit(true, mark); return; }
                Commit(false, pending);
            }
            pending = mark;
        }

        private void Commit(bool enemy, Mark mark)
        {
            pending = null;
            Write(new { type = "mark", frame = mark.Frame, kind = enemy ? "enemy" : "pin", x = mark.X, y = mark.Y });
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && !resourcesDisposed)
            {
                resourcesDisposed = true;
                if (tray != null) { tray.Visible = false; tray.Dispose(); }
                if (trayImage != null) trayImage.Dispose();
                if (trayMenu != null) trayMenu.Dispose();
                timer.Dispose();
                quest.Dispose();
                notices.Dispose();
                if (image != null) image.Dispose();
                heading.Dispose();
                hint.Dispose();
                Marshal.FreeHGlobal(input);
            }
            base.Dispose(disposing);
        }

        [StructLayout(LayoutKind.Sequential)] private struct RawDevice { public ushort UsagePage, Usage; public uint Flags; public IntPtr Target; }
        [StructLayout(LayoutKind.Sequential)] private struct Rect { public int Left, Top, Right, Bottom; }
        [StructLayout(LayoutKind.Sequential)] private struct XY { public int X, Y; }
        [StructLayout(LayoutKind.Sequential)] private struct CursorState { public int Size, Flags; public IntPtr Cursor; public XY Position; }
        [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
        [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr window, out Rect rect);
        [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr window, ref XY point);
        [DllImport("user32.dll")] private static extern bool GetCursorInfo(ref CursorState cursor);
        [DllImport("user32.dll")] private static extern bool GetClipCursor(out Rect clip);
        [DllImport("user32.dll", SetLastError = true)] private static extern bool RegisterRawInputDevices(RawDevice[] devices, uint count, uint size);
        [DllImport("user32.dll")] private static extern uint GetRawInputData(IntPtr raw, uint command, IntPtr data, ref uint size, uint headerSize);
        [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr context);
        [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();
    }
}
