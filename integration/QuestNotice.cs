namespace RaidInfo
{
    using System;
    using System.Drawing;
    using System.Drawing.Imaging;
    using System.Runtime.InteropServices;

    public sealed class QuestNotice : IDisposable
    {
        // High-confidence yellow pixels and holes in the quest notification checkmark.
        private static readonly string[] Icon = {
            ".....+######+....+.", "...+#########+..###", "..+###+++++########",
            ".+###......++#####+" , ".###........+####+.", "+##+.++....+#####..",
            "+##++##+..+######..", "+##+####++#######..", "+##.+########++##..",
            "+##..+######+.+##..", "+##+..+####+.+###..", ".###...+##+..+##+..",
            ".+###...++..+###...", "..+###+++++####....", "...+##########.....",
            "....+#######+......", "......+++++........"
        };
        private readonly Action<int> report;
        private Bitmap bitmap;
        private Graphics graphics;
        private byte[] pixels = new byte[0];
        private byte[] yellow = new byte[0];
        private int[] component = new int[0];
        private int width, height, stride;
        private long next;
        private int previousCount, stableCount, stableFrames;
        internal bool Enabled { get; private set; }

        public QuestNotice(Action<int> reportNotice) { report = reportNotice; }

        internal void SetEnabled(bool enabled)
        {
            Enabled = enabled;
            previousCount = stableCount = stableFrames = 0;
        }
        internal bool FrameDue(long now) { return Enabled && now >= next; }

        internal void Step(Rectangle game, long now)
        {
            if (!Enabled || game.IsEmpty) return;
            if (now < next) return;
            next = now + 190;
            int w = Math.Min(game.Width, Math.Max(320, game.Width * 42 / 100));
            int h = Math.Min(game.Height, Math.Min(185, Math.Max(84, game.Height / 8)));
            try
            {
                if (bitmap == null || bitmap.Width != w || bitmap.Height != h)
                {
                    Dispose();
                    bitmap = new Bitmap(w, h, PixelFormat.Format32bppRgb);
                    graphics = Graphics.FromImage(bitmap);
                }
                graphics.CopyFromScreen(game.Right - w, game.Bottom - h, 0, 0, bitmap.Size);
                Observe(CountNotices(bitmap));
            }
            catch (System.ComponentModel.Win32Exception) { }
        }

        public void Observe(int count)
        {
            if (count != previousCount)
            {
                previousCount = count;
                stableFrames = 1;
                return;
            }
            if (stableFrames < 2 && ++stableFrames == 2)
            {
                int added = count - stableCount;
                stableCount = count;
                if (added > 0) report(added);
            }
        }

        public int CountNotices(Bitmap image)
        {
            width = image.Width;
            height = image.Height;
            var data = image.LockBits(new Rectangle(0, 0, width, height), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
            try
            {
                stride = data.Stride;
                int bytes = stride * height;
                if (pixels.Length < bytes) pixels = new byte[bytes];
                Marshal.Copy(data.Scan0, pixels, 0, bytes);
            }
            finally { image.UnlockBits(data); }
            int size = width * height;
            if (yellow.Length < size)
            {
                yellow = new byte[size];
                component = new int[size];
            }
            for (int y = 0; y < height; y++)
                for (int x = 0, offset = y * stride; x < width; x++, offset += 4)
                {
                    int b = pixels[offset], g = pixels[offset + 1], r = pixels[offset + 2];
                    yellow[y * width + x] = (byte)(r >= 110 && g >= 87 && r - g <= 100 &&
                        g <= r + 16 && g - b >= 52 && r - b >= 71 ? 1 : 0);
                }
            int matches = 0;
            for (int i = 0; i < size; i++)
            {
                if (yellow[i] != 1) continue;
                int count = 0, tail = 0, left = width, right = 0, top = height, bottom = 0;
                Add(i, ref tail);
                while (count < tail)
                {
                    int index = component[count++], x = index % width, y = index / width;
                    left = Math.Min(left, x); right = Math.Max(right, x);
                    top = Math.Min(top, y); bottom = Math.Max(bottom, y);
                    for (int ny = Math.Max(0, y - 1); ny <= Math.Min(height - 1, y + 1); ny++)
                        for (int nx = Math.Max(0, x - 1); nx <= Math.Min(width - 1, x + 1); nx++)
                            Add(ny * width + nx, ref tail);
                }
                int w = right - left + 1, h = bottom - top + 1;
                if (w >= 8 && w <= 48 && h >= 7 && h <= 42 && w >= h * 0.85 && w <= h * 1.42 &&
                    count >= 0.21 * w * h && count < 0.71 * w * h &&
                    MatchesIcon(left, top, w, h) && HasText(right, top, h)) matches++;
            }
            return Math.Min(matches, 5);
        }

        private void Add(int i, ref int tail)
        {
            if (yellow[i] != 1) return;
            yellow[i] = 2;
            component[tail++] = i;
        }

        private bool MatchesIcon(int left, int top, int w, int h)
        {
            int filled = 0, expected = 0, empty = 0, holes = 0;
            for (int y = 0; y < Icon.Length; y++)
                for (int x = 0; x < Icon[y].Length; x++)
                {
                    int px = left + (int)Math.Round(x * (w - 1) / 18.0);
                    int py = top + (int)Math.Round(y * (h - 1) / 16.0);
                    bool marked = yellow[py * width + px] != 0;
                    if (Icon[y][x] == '#') { expected++; if (marked) filled++; }
                    if (Icon[y][x] == '.') { holes++; if (!marked) empty++; }
                }
            return filled * 100 >= expected * 75 && empty * 100 >= holes * 65;
        }

        private bool HasText(int right, int top, int h)
        {
            int left = right + Math.Max(3, h / 3);
            int end = Math.Min(width, left + h * 11);
            int count = 0, columns = 0;
            for (int x = left; x < end; x++)
            {
                int bright = 0;
                for (int y = Math.Max(0, top - h / 3); y < Math.Min(height, top + h + h / 4); y++)
                {
                    int offset = y * stride + x * 4;
                    int b = pixels[offset], g = pixels[offset + 1], r = pixels[offset + 2];
                    if (r >= 155 && g >= 147 && b >= 130 && Math.Max(r, Math.Max(g, b)) - Math.Min(r, Math.Min(g, b)) < 42) bright++;
                }
                count += bright;
                if (bright >= Math.Max(2, h / 6)) columns++;
            }
            return count >= h * h / 3 && columns >= h;
        }

        public void Dispose()
        {
            if (graphics != null) { graphics.Dispose(); graphics = null; }
            if (bitmap != null) { bitmap.Dispose(); bitmap = null; }
        }
    }
}
