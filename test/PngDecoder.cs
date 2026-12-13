using System.Buffers.Binary;
using System.IO.Compression;

namespace PenHarness;

public sealed record DecodedPng(int Width, int Height, byte[] Rgba);

public static class PngDecoder
{
    public static DecodedPng Decode(byte[] pngBytes)
    {
        if (pngBytes.Length < 8 ||
            pngBytes[0] != 137 || pngBytes[1] != 80 || pngBytes[2] != 78 || pngBytes[3] != 71 ||
            pngBytes[4] != 13 || pngBytes[5] != 10 || pngBytes[6] != 26 || pngBytes[7] != 10)
        {
            throw new InvalidDataException("Not a valid PNG signature.");
        }

        int width = 0, height = 0, bitDepth = 0, colorType = 0;
        using var idatStream = new MemoryStream();
        int offset = 8;
        while (offset + 12 <= pngBytes.Length)
        {
            int length = BinaryPrimitives.ReadInt32BigEndian(pngBytes.AsSpan(offset, 4));
            string type = System.Text.Encoding.ASCII.GetString(pngBytes, offset + 4, 4);
            int dataStart = offset + 8;
            if (type == "IHDR")
            {
                width = BinaryPrimitives.ReadInt32BigEndian(pngBytes.AsSpan(dataStart, 4));
                height = BinaryPrimitives.ReadInt32BigEndian(pngBytes.AsSpan(dataStart + 4, 4));
                bitDepth = pngBytes[dataStart + 8];
                colorType = pngBytes[dataStart + 9];
                if (bitDepth != 8 || (colorType != 2 && colorType != 6))
                    throw new NotSupportedException($"Unsupported PNG bitDepth={bitDepth}, colorType={colorType}");
            }
            else if (type == "IDAT")
            {
                idatStream.Write(pngBytes, dataStart, length);
            }
            else if (type == "IEND")
            {
                break;
            }
            offset = dataStart + length + 4;
        }

        int bpp = colorType == 6 ? 4 : 3;
        int stride = width * bpp;
        byte[] raw;
        idatStream.Position = 0;
        using (var zlib = new ZLibStream(idatStream, CompressionMode.Decompress))
        using (var outMs = new MemoryStream((stride + 1) * height))
        {
            zlib.CopyTo(outMs);
            raw = outMs.ToArray();
        }

        var recon = new byte[height * stride];
        for (int y = 0; y < height; y++)
        {
            int srcRow = y * (stride + 1);
            byte filter = raw[srcRow];
            int dstRow = y * stride;
            for (int x = 0; x < stride; x++)
            {
                byte f = raw[srcRow + 1 + x];
                byte a = x >= bpp ? recon[dstRow + x - bpp] : (byte)0;
                byte b = y > 0 ? recon[dstRow - stride + x] : (byte)0;
                byte c = (x >= bpp && y > 0) ? recon[dstRow - stride + x - bpp] : (byte)0;
                byte val = filter switch
                {
                    0 => f,
                    1 => (byte)(f + a),
                    2 => (byte)(f + b),
                    3 => (byte)(f + ((a + b) >> 1)),
                    4 => (byte)(f + Paeth(a, b, c)),
                    _ => throw new InvalidDataException($"Unknown PNG filter {filter}")
                };
                recon[dstRow + x] = val;
            }
        }

        if (bpp == 4)
            return new DecodedPng(width, height, recon);

        var rgba = new byte[width * height * 4];
        for (int i = 0, j = 0; i < recon.Length; i += 3, j += 4)
        {
            rgba[j] = recon[i];
            rgba[j + 1] = recon[i + 1];
            rgba[j + 2] = recon[i + 2];
            rgba[j + 3] = 255;
        }
        return new DecodedPng(width, height, rgba);
    }

    private static byte Paeth(byte a, byte b, byte c)
    {
        int p = a + b - c;
        int pa = Math.Abs(p - a);
        int pb = Math.Abs(p - b);
        int pc = Math.Abs(p - c);
        if (pa <= pb && pa <= pc) return a;
        if (pb <= pc) return b;
        return c;
    }
}
