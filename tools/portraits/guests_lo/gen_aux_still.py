#!/usr/bin/env python3
"""gen_aux_still.py - r12 (verify-r7 #5: "the uniformed Lark has no portrait of her own"): Lark in the grey signals-
auxiliary uniform, inpainted from HER OWN still (final4/grethe_src.png) with Z-Image-Turbo (Apache-2.0, the model of every
guest portrait): the face (brows to chin) is kept, everything around it - hair, headgear, collar, jacket, backdrop - is
regenerated from the prompt below, so the HUD shows the same woman in either outfit. No real person, no insignia.
  <venv>/bin/python tools/portraits/guests_lo/gen_aux_still.py <src.png> <out_dir> [--seeds 11,22,33,44]
Writes <out>/grethe_aux_<seed>.png (1024²) and <out>/seeds_log.json."""
import os, sys, json, argparse
import torch
from PIL import Image, ImageDraw, ImageFilter
from diffusers import ZImageInpaintPipeline

SUFFIX = ('photorealistic 1940s portrait photograph, 85mm lens, tight head-and-shoulders framing with the face filling '
          'most of the frame, the top of the head near the top edge, eyes level with the upper third, soft film grain, '
          'natural skin texture with pores, muted warm grade, plain warm grey-brown studio backdrop, no text, no insignia, '
          'no badges, no jewellery')
PROMPT = ('photoreal portrait of the same 27-year-old Danish woman in 1943, an oval face with high cheekbones, light '
          'grey-blue eyes, finely pencilled brows, natural muted rose lips in a composed closed-mouth half-smile, now in '
          'the plain field-grey wool uniform jacket of a women\'s signals auxiliary with an open notched collar and no '
          'insignia, a crisp white blouse collar, a plain field-grey wool side cap (a soft folded forage cap without any '
          'badge) worn tilted to her right on top of her head, her brown hair combed back neatly in soft set waves from '
          'her forehead into a low roll at the nape, her ears, jaw and throat uncovered, near-frontal, chin slightly down, '
          'eyes to camera, soft key light from the upper left')


def face_mask(size, cx=0.5, cy=0.622, rx=0.238, ry=0.258, feather=0.022):
    """white = regenerate; the face ellipse (brows to chin, cheek to cheek, in the 512 still's proportions) stays"""
    m = Image.new('L', (size, size), 255)
    d = ImageDraw.Draw(m)
    d.ellipse([(cx - rx) * size, (cy - ry) * size, (cx + rx) * size, (cy + ry) * size], fill=0)
    return m.filter(ImageFilter.GaussianBlur(feather * size))


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('src'); ap.add_argument('out'); ap.add_argument('--seeds', default='11,22,33,44')
    ap.add_argument('--steps', type=int, default=9); ap.add_argument('--strength', type=float, default=1.0)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    pipe = ZImageInpaintPipeline.from_pretrained('Tongyi-MAI/Z-Image-Turbo', torch_dtype=torch.bfloat16)
    pipe.enable_model_cpu_offload()
    pipe.vae.enable_tiling()
    src = Image.open(a.src).convert('RGB').resize((1024, 1024), Image.LANCZOS)
    mask = face_mask(1024)
    mask.save(os.path.join(a.out, 'mask.png'))
    logf = os.path.join(a.out, 'seeds_log.json')
    log = json.load(open(logf)) if os.path.exists(logf) else {}
    for s in [int(x) for x in a.seeds.split(',')]:
        g = torch.Generator('cpu').manual_seed(s)
        im = pipe(prompt=PROMPT + ', ' + SUFFIX, image=src, mask_image=mask, strength=a.strength, height=1024, width=1024,
                  num_inference_steps=a.steps, guidance_scale=0.0, generator=g).images[0]
        p = os.path.join(a.out, f'grethe_aux_{s}.png')
        im.save(p)
        log[os.path.basename(p)] = {'seed': s, 'steps': a.steps, 'strength': a.strength, 'model': 'Tongyi-MAI/Z-Image-Turbo',
                                    'mode': 'inpaint (face kept) from ' + os.path.basename(a.src), 'prompt': PROMPT + ', ' + SUFFIX}
        json.dump(log, open(logf, 'w'), indent=1)
        print('wrote', p, flush=True)


if __name__ == '__main__':
    main()
