"""
Records docs/demo.gif and docs/demo.cast by driving `scripts/demo.ts`, which only has invented data.
macOS only (it uses the Menlo font). It is not part of the app; run it in a virtual environment:

    python3 -m venv /tmp/demo-venv && /tmp/demo-venv/bin/pip install pyte==0.8.2 pillow
    /tmp/demo-venv/bin/python scripts/record_demo.py
"""
import codecs
import fcntl
import json
import os
import pty
import select
import struct
import termios
import time
from pathlib import Path

import pyte
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
COLS, ROWS = 126, 30
KEYS = {'enter': '\r', 'esc': '\x1b', 'up': '\x1b[A', 'down': '\x1b[B', 'right': '\x1b[C', 'left': '\x1b[D'}

# Key to press and seconds to wait after it.
STEPS = [
    ('', 2.6),
    # P&L chart
    ('enter', 2.6), *[('left', .09)] * 22, ('', 1.2), ('u', 1.8), ('3', 1.8), ('5', 2.0), ('u', 1.2),
    ('down', 1.8), ('down', 1.8), ('esc', 1.0),
    # P&L by period: months, then years, then years in %
    ('down', .6), ('enter', 2.8), ('m', 2.2), ('u', 2.8), ('esc', .8),
    # Funds: since the beginning, by year and by month
    ('down', .4), ('down', .6), ('enter', 2.8), ('left', 2.2), ('left', 2.8), ('m', 2.2), ('left', 1.4), ('m', 1.0),
    ('right', .7), ('right', 1.2), ('down', .35), ('down', .35), ('down', .7), ('enter', 2.6), ('esc', .8),
    # If you sold today
    *[('down', .3)] * 3, ('', .4), ('enter', 4.0), ('esc', 1.4),
]


def record():
    """Runs the demo in a terminal; returns its output events and the distinct screens with their times."""
    pid, fd = pty.fork()
    if pid == 0:
        os.environ.pop('CI', None)
        os.environ.update(TERM='xterm-256color', COLORTERM='', FORCE_COLOR='1', TZ='Europe/Madrid')
        time.sleep(.4)  # Lets the parent set the window size first.
        os.execvp('node', ['node', str(ROOT / 'scripts/demo.ts')])
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', ROWS, COLS, 0, 0))
    screen = pyte.Screen(COLS, ROWS)
    stream = pyte.ByteStream(screen)
    decoder = codecs.getincrementaldecoder('utf8')()
    events, frames, start = [], [], time.time()
    for key, seconds in STEPS:
        if key:
            os.write(fd, KEYS.get(key, key).encode())
        until = time.time() + seconds
        while time.time() < until:
            changed = False
            while select.select([fd], [], [], .02)[0]:
                data = os.read(fd, 65536)
                stream.feed(data)
                events.append((time.time() - start, decoder.decode(data)))
                changed = True
            if changed:
                frame = [[(c.data, c.fg, c.bold, c.reverse) for c in (screen.buffer[y][x] for x in range(COLS))] for y in range(ROWS)]
                if not frames or frames[-1][1] != frame:
                    frames.append((time.time() - start, frame))
    end = time.time() - start
    os.write(fd, b'q')
    os.waitpid(pid, 0)
    return events, [f for f in frames if any(c[0].strip() for row in f[1] for c in row)], end


CW, CH, PAD = 9, 19, 14
BACKGROUND, DIM, TEXT = (22, 26, 33), (110, 120, 134), (205, 214, 224)
COLORS = {'green': (74, 200, 120), 'red': (240, 98, 98), 'cyan': (86, 196, 220), 'brown': (240, 200, 80), 'yellow': (240, 200, 80)}
SCAN_LINES = {'⎺': .06, '⎻': .28, '─': .5, '⎼': .72, '⎽': .94}
BLOCKS = '▁▂▃▄▅▆▇█'
REGULAR, BOLD = (ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 15, index=i) for i in (0, 1))


def draw(frame):
    """Line and block characters are drawn by hand so that neighbouring cells join."""
    image = Image.new('RGB', (COLS * CW + 2 * PAD, ROWS * CH + 2 * PAD), BACKGROUND)
    d = ImageDraw.Draw(image)
    for row, cells in enumerate(frame):
        for col, (char, fg, bold, reverse) in enumerate(cells):
            x, y = PAD + col * CW, PAD + row * CH
            right, bottom = x + CW - 1, y + CH - 1
            color = DIM if fg in ('black', 'brightblack') else COLORS.get(fg, TEXT)
            if reverse:
                d.rectangle([x, y, right, bottom], fill=color)
                color = BACKGROUND
            if char in SCAN_LINES:
                line = y + int(SCAN_LINES[char] * (CH - 2))
                d.rectangle([x, line, right, line + 1], fill=color)
            elif char == '│':
                d.rectangle([x + 4, y, x + 5, bottom], fill=color)
            elif char == '└':
                d.rectangle([x + 4, y, x + 5, y + 9], fill=color)
                d.rectangle([x + 4, y + 8, right, y + 9], fill=color)
            elif char == '▌':
                d.rectangle([x, y, x + 4, bottom], fill=color)
            elif char == '▐':
                d.rectangle([x + 4, y, right, bottom], fill=color)
            elif char and char in BLOCKS:
                d.rectangle([x, y + CH - max(2, CH * (BLOCKS.index(char) + 1) // 8), right, bottom], fill=color)
            elif char.strip():
                d.text((x, y + 1), char, font=BOLD if bold else REGULAR, fill=color)
    return image


events, frames, end = record()
first = frames[0][0]
with open(ROOT / 'docs/demo.cast', 'w') as cast:
    cast.write(json.dumps({'version': 2, 'width': COLS, 'height': ROWS, 'env': {'TERM': 'xterm-256color'}}) + '\n')
    for at, text in events:
        cast.write(json.dumps([max(0, round(at - first, 3)), 'o', text], ensure_ascii=False) + '\n')

# Screens shown for less than 40 ms are flicker.
ends = [at for at, _ in frames[1:]] + [end]
frames = [f for f, until in zip(frames, ends) if until - f[0] >= .04]
ends = [at for at, _ in frames[1:]] + [end + 1.2]
images = [draw(frame) for _, frame in frames]
# One palette for the whole recording, taken from four moments of it.
sheet = Image.new('RGB', (images[0].width, images[0].height * 4))
for i in range(4):
    sheet.paste(images[i * (len(images) - 1) // 3], (0, i * images[0].height))
palette = sheet.quantize(64)
gif = [image.quantize(palette=palette, dither=0) for image in images]
durations = [int(1000 * (until - at)) for (at, _), until in zip(frames, ends)]
gif[0].save(ROOT / 'docs/demo.gif', save_all=True, append_images=gif[1:], duration=durations, loop=0, optimize=True)
print(f'{len(gif)} frames, {sum(durations) / 1000:.0f} s, {(ROOT / "docs/demo.gif").stat().st_size // 1024} KB')
