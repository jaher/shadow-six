"""Register photographic studies to the rigs' rest landmarks, outside the game."""
import argparse
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.interpolate import PchipInterpolator
from PIL import Image
from derive import ATLAS, normal_map, save, source

# Original observations at 320 px, left eye in the image, right eye, then
# septum, lip cleft and chin. See face-study.js for the inverse mapping.
HEADS = [
    ("marten", 128,140,187,141, 156,191,154,211,258),
    ("heath", 128,129,195,130, 161,176,161,201,254),
    ("miles", 121,122,187,123, 155,166,154,191,247),
    ("birch", 124,93,200,94, 161,148,161,172,222),
    ("tino", 127,124,205,131, 166,183,160,211,263),
    ("walker", 128,122,183,121, 156,160,156,180,235),
    ("miner", 120,120,192,116, 157,165,159,197,261),
    ("sailor", 127,138,186,138, 157,185,158,206,257),
    ("sand", 126,140,197,144, 157,193,156,224,283),
    ("radio", 126,125,199,126, 162,180,162,210,271),
    ("sentry", 137,135,200,136, 167,185,166,207,247),
    ("veteran", 127,111,206,111, 165,173,166,202,256),
]

def fade(x, a, b):
    t = np.clip((x-a)/(b-a), 0., 1.)
    return t*t*(3-2*t)

def panel(landmarks, inspection):
    key, left, yl, right, yr, nose, yn, mouth, ym, yc = landmarks
    rgb = source(key, 1536)/255
    # 3x oversampling. Bend the local chart into the cheek at the temples.
    size = 768
    y, x = (np.indices((size, size), dtype=np.float32)+.5)/size
    x, y = x*168-84, y*200-72
    cx, cy = (left+right)/2, (yl+yr)/2
    axis = [-72,0,48,72,114]
    scale = (right-left)/62.
    uv = [cy-scale*72,cy,yn,ym,yc]
    px = PchipInterpolator(axis,[cx,cx,nose,mouth,mouth])(y) + x*scale
    py = PchipInterpolator(axis,uv)(y) + x*((yr-yl)/62.)
    coord = np.stack([py,px])*4.8-.5
    image = np.stack([map_coordinates(v,coord,order=1,mode='nearest') for v in rgb.transpose(2,0,1)])
    r, g, b = np.log(.06+image)
    lum = r*.28 + g*.6 + b*.12
    def blur(v, mm):
        return gaussian_filter(v,mm*size/188., mode='nearest')
    # Reject features that belong to the rig, especially photographed eye
    # whites, highlights and teeth. The edges of every chart are neutral.
    a = np.abs(x)
    eye = np.hypot((a-31)/15.7,(y+.14)/7.35)
    weight = fade(eye,.95,1.36) * fade(y,-51,-30) * fade(y,103,90)
    weight *= fade(a,58-21*fade(y,34,94),44-20*fade(y,32,94))
    weight *= fade(np.hypot((a-9)/6.,(y-44)/3.6),.73,1.5)
    weight *= fade(np.hypot(x/22.,(y-72)/2.6),.81,1.37)
    # Suppress glare on the bridge and reflected light under the nostrils.
    weight *= .19+.81*fade(np.hypot(x/14.,(y-32)/17.),.78,1.67)
    if key in ("miles","sailor"):
        weight *= fade(np.hypot(x/23.,(y-18)/38.),.7,1.13)
    # The miner has a curled moustache. Keep the character's original cut.
    if key in ("miner","veteran"):
        weight *= fade(np.hypot(x/39.,(y-64)/12.),1.,1.44)
    if key == "heath":
        weight *= 1.-fade(y,80,92)*fade(a,31,18)
    # Recover local contrast without retaining large-scale studio lighting.
    # Preserve the directional detail of real brows, wrinkles and stubble.
    broad = blur(lum,5.2)
    micro = lum-blur(lum,.72)
    dark = np.minimum(lum-broad,0.)
    reflectance = np.clip((lum-broad)*1.13 + .35*micro,-.83,.50)
    flush = np.clip((r-g)-blur(r-g,12.),-.21,.21)
    relief = np.clip(micro+.24*dark,-.27,.18)
    if inspection:
        directory = inspection/key
        directory.mkdir(exist_ok=True,parents=True)
        pigment = reflectance*weight
        blood = flush*weight
        displacement = .00082*relief*weight
        # Diagnostic colour only. Game colour comes from the individual rig.
        base = np.stack([185+82*pigment+26*blood,134+73*pigment-69*blood,
                         108+62*pigment-62*blood],axis=-1)
        save(directory/"albedo.png",base)
        save(directory/"normal.png",normal_map(displacement,.184))
        save(directory/"height.png",128+displacement*450000)
        save(directory/"arm.png",np.stack([1+weight*.25*dark,.53-weight*.58*micro,x*0],axis=-1)*255)
    pack = np.stack([reflectance*143,flush*418,relief*445],axis=-1)*weight[...,None]
    pack = pack.reshape(256,3,256,3,3).mean(axis=(1,3))
    return np.clip(128+np.rint(pack/3)*3,0,255).astype(np.uint8)

def bake(out, inspection):
    charts = [panel(landmarks,inspection) for landmarks in HEADS]
    sheet = np.concatenate([np.concatenate(charts[i:i+4],axis=1) for i in range(0,len(charts),4)])
    assert sheet.shape == (768,1024,3)
    assert all(np.all(a[[0,-1]]==128) and np.all(a[:,[0,-1]]==128) for a in charts)
    save(out, sheet, lossless=True, method=6)
    with Image.open(out) as data:
        assert np.array_equal(np.array(data),sheet)
    print(len(charts),out,out.stat().st_size)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--inspect",type=Path)
    parser.add_argument("--out",type=Path,default=ATLAS.with_name("faces.webp"))
    args = parser.parse_args()
    bake(args.out,args.inspect)
