#!/usr/bin/env python3
"""A council round for the job board: tiles a walk's frames into captioned contact sheets and has Opus and Sol each
review them blind, as first-time visitors. The reviewers and their isolation are the council skill's
(~/.claude/skills/council); the brief and the sheets are this site's, because the skill's are written for games and
its tiles are too small to read interface text. Read tools/HARNESS.md, "Council rounds", first.

Usage: council.py <frames-dir> <out-dir> --goal TEXT [--note TEXT] [--only opus|sol]
"""
import argparse
import concurrent.futures
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

HERE = pathlib.Path(__file__).resolve().parent / 'council'
OPUS, SOL, EFFORT = 'claude-opus-5-5', 'gpt-6.1-sol', 'high'
BAR = 34

args = argparse.ArgumentParser()
args.add_argument('frames')
args.add_argument('out')
args.add_argument('--goal', required=True)
args.add_argument('--note', default='')
args.add_argument('--only', choices=['opus', 'sol'])
a = args.parse_args()

folder = pathlib.Path(a.frames)
frames = sorted(p for p in folder.iterdir() if p.suffix.lower() == '.png')
if not frames:
    sys.exit(f'No frames in {a.frames}')
captions = json.loads((folder / 'captions.json').read_text()) if (folder / 'captions.json').exists() else {}
out = pathlib.Path(a.out).resolve()
(out / 'sheets').mkdir(parents=True, exist_ok=True)

with Image.open(frames[0]) as first:
    width, height = first.size
portrait = height > width
columns, rows = (4, 1) if portrait else (1, 2)
size = 15 if portrait else 20
try:
    font = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf', size)
except OSError:
    font = ImageFont.load_default(size=size)
measure = ImageDraw.Draw(Image.new('RGB', (1, 1)))


def wrapped(label):
    """A caption is never cut short: what was pressed is the only thing a reviewer is told."""
    lines, line = [], ''
    for word in label.split():
        longer = f'{line} {word}'.strip()
        if line and measure.textlength(longer, font=font) > width - 16:
            lines.append(line)
            line = word
        else:
            line = longer
    return lines + [line]


sheets = []
for start in range(0, len(frames), columns * rows):
    tiles = frames[start:start + columns * rows]
    labels = [wrapped(f'{start + i + 1}. {captions.get(path.name, "")}') for i, path in enumerate(tiles)]
    bar = max(BAR, 14 + (size + 5) * max(len(lines) for lines in labels))
    sheet = Image.new('RGB', (columns * (width + 8) - 8, rows * (height + bar + 8) - 8), (70, 70, 70))
    draw = ImageDraw.Draw(sheet)
    for i, path in enumerate(tiles):
        x, y = i % columns * (width + 8), i // columns * (height + bar + 8)
        draw.rectangle((x, y, x + width - 1, y + bar - 1), fill=(0, 0, 0))
        for n, line in enumerate(labels[i]):
            draw.text((x + 8, y + 7 + n * (size + 5)), line, font=font, fill=(255, 255, 255))
        with Image.open(path) as frame:
            sheet.paste(frame.convert('RGB'), (x, y + bar))
    name = f'sheet-{len(sheets) + 1:02d}.jpg'
    sheet.save(out / 'sheets' / name, quality=90)
    sheets.append(name)
print(f'{len(frames)} frames on {len(sheets)} sheets in {out / "sheets"}')

brief = (HERE / 'brief.md').read_text().format(
    site='Steeple', goal=a.goal.strip(), note=a.note.strip(),
    device='a phone' if portrait else 'a laptop')
listing = f'The contact sheets, in order: {", ".join(sheets)}.'
player = (HERE / 'player.md').read_text()

# An empty folder outside any project, holding only the sheets, so no project instructions or memory reach them.
blind = pathlib.Path(tempfile.mkdtemp(prefix='council-'))
for name in sheets:
    shutil.copy(out / 'sheets' / name, blind / name)
(blind / '.player.md').write_text(player)


def run(command):
    done = subprocess.run(command, cwd=blind, stdin=subprocess.DEVNULL, capture_output=True, text=True)
    if done.returncode:
        raise RuntimeError(f'{command[0]} exited {done.returncode}\n{done.stderr[-4000:]}')
    return done.stdout


def opus():
    return run(['claude', '-p', '--model', OPUS, '--effort', EFFORT, '--system-prompt', player,
                '--setting-sources', 'project', '--tools', 'Read', '--allowedTools', 'Read', '--output-format', 'text',
                f'{brief}\n{listing} They are image files in the current folder; read each one.'])


def sol():
    answer = blind / '.answer.md'
    run(['codex', 'exec', '--skip-git-repo-check', '--ephemeral', '-m', SOL, '-c', f'model_reasoning_effort={EFFORT}',
         '-c', f'model_instructions_file={blind / ".player.md"}', '-s', 'read-only', '-C', str(blind),
         *[f'--image={blind / name}' for name in sheets], '--output-last-message', str(answer),
         '--', f'{brief}\n{listing} They are attached as images in that order.'])
    return answer.read_text()


reviewers = {'opus': opus, 'sol': sol}
names = [a.only] if a.only else list(reviewers)
failed = False
try:
    with concurrent.futures.ThreadPoolExecutor() as pool:
        for name, future in [(n, pool.submit(reviewers[n])) for n in names]:
            try:
                (out / f'{name}.md').write_text(future.result())
                print(f'{name}: {out / f"{name}.md"}')
            except Exception as error:
                failed = True
                print(f'{name} failed: {error}', file=sys.stderr)
finally:
    shutil.rmtree(blind, ignore_errors=True)
sys.exit(1 if failed else 0)
