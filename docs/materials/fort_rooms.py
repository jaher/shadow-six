"""Bake the four back walls seen behind the fort's glazing. Requires Pillow."""
from hashlib import sha256
import json
from pathlib import Path
from PIL import Image, ImageOps


def bake(size=384):
    here = Path(__file__).resolve().parent
    src = here / 'sources/fort-rooms.png'
    assert sha256(src.read_bytes()).hexdigest() == json.loads(src.with_suffix('.json').read_text())['sha256']
    room = Image.open(src).convert('RGB')
    w, h = room.width // 2, room.height // 2
    dst = Image.new('RGB', (2 * size, 2 * size))
    for i in range(4):
        # Filter separately. Discard the small join and any image border.
        x, y = i % 2 * w, i // 2 * h
        box = x + 7, y + 7, x + w - 7, y + h - 7
        cell = ImageOps.fit(room.crop(box), (size, size), Image.Resampling.LANCZOS)
        dst.paste(cell, (i % 2 * size, i // 2 * size))
    out = here.parents[1] / 'assets/textures/fort/rooms.webp'
    out.parent.mkdir(parents=True, exist_ok=True)
    dst.save(out, 'WEBP', quality=94, method=6)
    print(dst.size, out.stat().st_size, sha256(out.read_bytes()).hexdigest())


if __name__ == '__main__':
    bake()
