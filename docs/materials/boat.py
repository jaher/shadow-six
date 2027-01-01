"""Tile half a metre of coated cotton for the inflatable, in linear data."""
from pathlib import Path
import numpy as np
from derive import blur, luminance, normal_map, source, tile
from data_map import save_data


def coating():
    scan = tile(source("raft-cloth"), seed=142)
    # 512 samples per half metre, with even coverage over the tile cut.
    y = luminance(scan).reshape(512, 2, 512, 2).mean((1, 3))
    broad = blur(y, 18)
    worn = y - broad
    fine = y - blur(y, 1.25)
    pits = np.clip(-fine - 3, 0, 9)
    # The pale marks are scuffs. Limit the relief at a bright change
    # of pigment. The cast rubber picks up a low imprint of the cloth.
    height = blur(.00012*np.tanh(worn*.13) + .000036*fine - .000032*pits, .48)
    # Use a relative linear reflectance, since the base colours of the
    # reinforcement, the patched tube and the straps differ.
    value = ((y + 14.025)/(np.mean(y) + 14.025))**2.4
    rough = .553 + .12*np.tanh(worn*.16) + .014*pits + .07*np.tanh((broad - 81)*.15)
    # Store slopes about neutral at 4x gain. Reduce before using.
    normal = (normal_map(height, .5)[:, :, :2] - 127.5)*4 + 127.5
    return np.dstack((normal, value*126, rough*255))


if __name__ == "__main__":
    out = Path(__file__).resolve().parents[2] / "assets/textures/fleet/raft-cloth.webp"
    save_data(out, coating(), normal=True, bits=5)
    print(out, out.stat().st_size)
