#!/usr/bin/env python3
"""pack.py art <folder> <art.xz>                       the screens as raw BGRX: the first one in every language, then the second…
pack.py setup <stub.exe> <folder> <setup.exe>       stub + xz(files) + length + mark"""
import lzma, os, struct, subprocess, sys
from PIL import Image
if sys.argv[1] == 'art':
    raw = b''.join(Image.open(p).convert('RGB').tobytes('raw', 'BGRX') for p in (f'{sys.argv[2]}/{i}{l}.png' for i in '012' for l in ('en', 'hu', 'de', 'es', 'fr')))
    open(sys.argv[3], 'wb').write(lzma.compress(raw, preset=6))
else:
    stub, folder, out = sys.argv[2:5]
    def entries():
        for d, _, fs in os.walk(folder):
            for f in sorted(fs):
                p = os.path.join(d, f); n = os.path.relpath(p, folder).replace(os.sep, '\\').encode()
                yield struct.pack('<HQ', len(n), os.path.getsize(p)) + n; yield p
        yield struct.pack('<HQ', 0, 0)
    with open(out, 'wb') as o:
        o.write(open(stub, 'rb').read()); start = o.tell(); o.flush()
        # the x86 filter makes DLLs about 8% smaller
        xz = subprocess.Popen(['nice', 'xz', '-c', '-T4', '--x86', '--lzma2=preset=6'], stdin=subprocess.PIPE, stdout=o)
        for e in entries():
            if isinstance(e, bytes): xz.stdin.write(e)
            else:
                with open(e, 'rb') as f:
                    while b := f.read(1 << 20): xz.stdin.write(b)
        xz.stdin.close(); assert xz.wait() == 0
        o.seek(0, 2); o.write(struct.pack('<Q', o.tell() - start) + b'PRIZMA01')
    print(out, os.path.getsize(out) >> 20, 'MB')
