"""Build the Paris window atlases from the adjacent Higgsfield sources.

Run with Pillow. Each cell is filtered independently. The 3.5% inset in
paris-windows.js hides joins, including on the original cameras near a shop.
"""
from hashlib import sha256
import json
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / 'assets' / 'textures' / 'paris'


def bake(key, columns, rows, w, h):
    stem = HERE / 'sources' / ('paris-' + key)
    record = json.loads(stem.with_suffix('.json').read_bytes())
    source = stem.with_suffix('.png')
    assert sha256(source.read_bytes()).hexdigest() == record['sha256']
    src = Image.open(source).convert('RGB')
    sw, sh = src.width / columns, src.height / rows
    dst = Image.new('RGB', (columns * w, rows * h))
    for y in range(rows):
        for x in range(columns):
            cell = src.crop((x * sw, y * sh, (x + 1) * sw, (y + 1) * sh))
            dst.paste(cell.resize((w, h), Image.Resampling.LANCZOS), (x * w, y * h))
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / (key + '.webp')
    dst.save(path, 'WEBP', method=6, quality=94)
    print(path.name, dst.size, path.stat().st_size, sha256(path.read_bytes()).hexdigest())


if __name__ == '__main__':
    bake('shops', 3, 2, 416, 416)
    bake('interiors', 2, 2, 288, 384)
    bake('aisles', 3, 2, 176, 224)

    # A soft reflection in wavy glass. Crop at the ends of the repeating
    # street, where the wall faces have a similar colour and profile.
    src = HERE / 'sources' / 'boulevard.png'
    assert sha256(src.read_bytes()).hexdigest() == json.loads(src.with_suffix('.json').read_bytes())['sha256']
    a = Image.open(src).convert('RGB')
    a = a.crop((int(a.width*.132), 0, int(a.width*.895), a.height))
    a.resize((512, 288), Image.Resampling.LANCZOS).save(OUT / 'street.webp', method=6, quality=86)
