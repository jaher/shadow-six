#!/usr/bin/env python3
"""gen_stills.py - LIGHTS OUT guests' portrait stills with Z-Image-Turbo (Apache-2.0), the model the six's portraits used
(docs/talking-portraits.md §5: 9 steps, cfg 0, 1024²). Text prompts only: no face reference, no real person, no actor;
the human review gate (character-bible V.3) rejects any face a reviewer can name, or one that recalls the 1999 expansion's
guests. bf16 with model CPU offload (one component on the shared GPU at a time); --nf4 = 4-bit transformer + encoder.
  <venv>/bin/python tools/portraits/guests_lo/gen_stills.py <out_dir> [--seeds 101,202,303,404] [--only tonino] [--nf4]
Writes <out>/<char>_<seed>.png and <out>/seeds_log.json (prompt, seed, steps, model per image).
Lark's kerchief: generated mustard-ochre (the prompt below, kept as the generation record), then recoloured to a dark
moss wool by recolour_kerchief.py (verify-r1: from the top-down game camera the mustard kerchief read as blonde hair).
"""
import os, sys, json, argparse
import torch
from diffusers import ZImagePipeline

# shared suffix: the six's look (tight head-and-shoulders, warm grey-brown backdrop, 85 mm, film grain)
SUFFIX = ('photorealistic 1940s portrait photograph, 85mm lens, tight head-and-shoulders framing with the face filling '
          'most of the frame, the top of the head near the top edge, eyes level with the upper third, soft film grain, '
          'natural skin texture with pores, muted warm grade, plain warm grey-brown studio backdrop, no text, no insignia, '
          'no badges, no jewellery')
PROMPTS = {
    'tonino': ('photoreal portrait of a slight, wiry 15-year-old street boy from Naples in 1943, a teenager and not a small '
               'child, sun-browned olive skin with a little grime, a lean boyish face with sharp dark brown eyes narrowed in a '
               'cheeky lopsided grin, a chipped front tooth, a short snub nose, ears that stick out, a thick black curly mop of '
               'hair spilling out from under a sun-bleached pale cream cotton flat cap worn pushed back on his head, a faded '
               'dark-wine knitted jumper with a V neck over a grubby collarless off-white shirt, a faded blue-grey cotton rag '
               'knotted at the side of his neck, three-quarter view, head and shoulders turned to his left, eyes to camera, low '
               'warm key light from the upper left'),
    'grethe': ('photoreal portrait of a 27-year-old Danish woman in 1943, a telephone switchboard operator, an oval face with high '
               'cheekbones, a straight narrow nose, light grey-blue eyes, finely pencilled arched brows, natural muted rose '
               'lips in a composed closed-mouth half-smile, no glamour, chestnut-brown hair set in a 1940s front roll above her '
               'forehead, the rest of her hair covered by a mustard-ochre wool kerchief folded into a triangle, laid over the top '
               'and back of her head and knotted behind her head at the nape of her neck, its knot hidden behind her head, her '
               'ears, jaw, chin and throat uncovered, the wide collar of a dark petrol teal (blue-green) wool coat turned up, a '
               'small cream blouse collar, near-frontal, chin slightly down, eyes to camera, soft key light from the upper left'),
}


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('out'); ap.add_argument('--seeds', default='101,202,303,404'); ap.add_argument('--only')
    ap.add_argument('--steps', type=int, default=9); ap.add_argument('--nf4', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    kw = {}
    if a.nf4:
        from diffusers.quantizers import PipelineQuantizationConfig
        kw['quantization_config'] = PipelineQuantizationConfig(
            quant_backend='bitsandbytes_4bit',
            quant_kwargs={'load_in_4bit': True, 'bnb_4bit_quant_type': 'nf4', 'bnb_4bit_compute_dtype': torch.bfloat16},
            components_to_quantize=['transformer', 'text_encoder'])
    pipe = ZImagePipeline.from_pretrained('Tongyi-MAI/Z-Image-Turbo', torch_dtype=torch.bfloat16, **kw)
    mode = os.environ.get("ZI_OFFLOAD", "model")
    if mode == "sequential":
        pipe.enable_sequential_cpu_offload()   # one layer on the GPU at a time: works beside other jobs on a full GPU
    elif mode == "none":
        pipe.to("cuda")                        # NF4: ~7 GB resident, no offload hooks (bitsandbytes 4-bit cannot move)
    else:
        pipe.enable_model_cpu_offload()
    pipe.vae.enable_tiling()
    logf = os.path.join(a.out, 'seeds_log.json')
    log = json.load(open(logf)) if os.path.exists(logf) else {}
    for cid, p in PROMPTS.items():
        if a.only and cid not in a.only.split(','):
            continue
        prompt = p + ', ' + SUFFIX
        for s in [int(x) for x in a.seeds.split(',')]:
            if os.path.exists(os.path.join(a.out, f'{cid}_{s}.png')):
                continue   # resumable: a retry after an OOM skips what is done
            img = pipe(prompt=prompt, height=1024, width=1024, num_inference_steps=a.steps, guidance_scale=0.0,
                       generator=torch.Generator('cuda').manual_seed(s)).images[0]
            f = os.path.join(a.out, f'{cid}_{s}.png'); img.save(f); print('wrote', f, flush=True)
            log[f'{cid}_{s}'] = {'seed': s, 'prompt': prompt, 'steps': a.steps, 'cfg': 0.0,
                                 'model': 'Tongyi-MAI/Z-Image-Turbo' + (' (NF4)' if a.nf4 else ' (bf16)')}
            json.dump(log, open(logf, 'w'), indent=1)


main()
