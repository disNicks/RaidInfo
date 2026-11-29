namespace RaidInfo
{
    using System;
    using System.Drawing;
    using System.Runtime.InteropServices;
    using System.Windows.Forms;

    public sealed class QuestPromptData
    {
        public string id { get; set; }
        public string message { get; set; }
        public QuestPromptItem[] items { get; set; }
    }

    public sealed class QuestPromptItem
    {
        public string task { get; set; }
        public string description { get; set; }
    }

    internal sealed class QuestPrompt : Form
    {
        private const int Rows = 5;
        private const int RowHeight = 62;
        private readonly Font title = new Font("Segoe UI", 11, FontStyle.Bold);
        private readonly Font body = new Font("Segoe UI", 10);
        private readonly Action<object> send;
        private QuestPromptData notice;
        private long expires;
        private int selected;
        private int previousKeys;
        private bool disposed;

        internal QuestPrompt(Action<object> sendMessage)
        {
            send = sendMessage;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            TopMost = true;
            Opacity = 0.96;
            DoubleBuffered = true;
            BackColor = Color.FromArgb(21, 31, 24);
        }

        protected override bool ShowWithoutActivation { get { return true; } }

        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                cp.ExStyle |= 0x08000000 | 0x00080000 | 0x00000080 | 0x00000020;
                return cp;
            }
        }

        private bool HasChoices { get { return notice != null && notice.items != null && notice.items.Length > 0; } }

        internal void SetNotice(QuestPromptData data, Rectangle game, long now)
        {
            if (game.Width < 240 || game.Height < 180 || (data.id == null && String.IsNullOrEmpty(data.message)))
            {
                Clear();
                return;
            }
            notice = data;
            selected = 0;
            expires = now + (HasChoices ? 30000 : 3000);
            Place(game);
            if (!Visible) Show();
            Invalidate();
        }

        internal void Clear()
        {
            notice = null;
            if (Visible) Hide();
        }

        internal void Step(bool foreground, Rectangle game, long now)
        {
            int keys = (Down(0x77) ? 1 : 0) | (Down(0x26) || Down(0x25) ? 2 : 0) |
                (Down(0x28) || Down(0x27) ? 4 : 0) | (Down(0x1B) ? 8 : 0);
            int pressed = keys & ~previousKeys;
            previousKeys = keys;
            if (!foreground) { Clear(); return; }
            if (notice != null && ((pressed & 8) != 0 || now >= expires)) Clear();
            if (Visible) Place(game);
            if (Down(0x10) || Down(0x11) || Down(0x12) || Down(0x5B) || Down(0x5C)) return;
            if ((pressed & 1) != 0)
            {
                send(new { type = "quest-confirm", id = HasChoices ? notice.id : null, index = selected });
                Clear();
                return;
            }
            if (!HasChoices || (pressed & 6) == 0) return;
            selected = (selected + ((pressed & 2) != 0 ? -1 : 1) + notice.items.Length) % notice.items.Length;
            Invalidate();
        }

        private void Place(Rectangle game)
        {
            if (game.Width < 240 || game.Height < 180) return;
            int width = Math.Min(470, game.Width - 32);
            int height = HasChoices ? 64 + RowHeight * Math.Min(Rows, notice.items.Length) : 54;
            var target = new Rectangle(game.Right - width - 24, game.Top + 36, width, height);
            if (Bounds != target) Bounds = target;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            if (notice == null) return;
            var g = e.Graphics;
            using (var border = new Pen(Color.FromArgb(139, 166, 103)))
                g.DrawRectangle(border, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
            using (var format = new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap })
            using (var description = new StringFormat { Trimming = StringTrimming.EllipsisWord, FormatFlags = StringFormatFlags.LineLimit })
            using (var highlight = new SolidBrush(Color.FromArgb(56, 76, 44)))
            using (var muted = new SolidBrush(Color.FromArgb(184, 204, 163)))
            {
                if (!HasChoices)
                {
                    g.DrawString(notice.message, body, Brushes.WhiteSmoke, new RectangleF(14, 17, Width - 28, 24), format);
                    return;
                }
                g.DrawString("Какую цель ты выполнил?", title, Brushes.WhiteSmoke, 14, 10);
                int first = Math.Max(0, Math.Min(selected - Rows / 2, notice.items.Length - Rows));
                int end = Math.Min(first + Rows, notice.items.Length);
                for (int i = first; i < end; i++)
                {
                    int y = 34 + (i - first) * RowHeight;
                    if (i == selected)
                    {
                        g.FillRectangle(highlight, 8, y, Width - 16, RowHeight - 3);
                        g.DrawString("›", title, muted, Width - 31, y + 13);
                    }
                    g.DrawString(notice.items[i].task, title, Brushes.WhiteSmoke, new RectangleF(15, y + 3, Width - 51, 21), format);
                    g.DrawString(notice.items[i].description, body, muted, new RectangleF(15, y + 24, Width - 51, 34), description);
                }
                g.DrawString("↑ ↓   Выбрать     F8   Подтвердить", body, muted, 14, Height - 25);
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && !disposed)
            {
                disposed = true;
                title.Dispose();
                body.Dispose();
            }
            base.Dispose(disposing);
        }

        private static bool Down(int key) { return (GetAsyncKeyState(key) & 0x8000) != 0; }
        [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    }
}
