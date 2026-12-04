#!/usr/bin/env python3
"""alias_set.py - r12 (verify-r7 #5): give a talk.py render a character id of its own. The uniformed Lark's set is
rendered as `grethe` (her voice timings and pain parameters, talk.py --char grethe=<aux still>) and renamed here to
`grethe_aux`: the folder, every clip / still / poster path in the fragment and every cache key (salted with the new id,
so a session cache never serves one set's clip for the other). Voice paths and `game_id` (the game role whose lines
these are) stay the source character's; the HUD picks the set by outfit (src/ui/talking-portraits.js OUTFIT_CHAR).

  python3 tools/portraits/guests_lo/alias_set.py <talk out dir> grethe grethe_aux
"""
import hashlib, json, os, shutil, sys


def main():
    root, src, dst = sys.argv[1], sys.argv[2], sys.argv[3]
    a, b = os.path.join(root, src), os.path.join(root, dst)
    if os.path.isdir(b):
        shutil.rmtree(b)
    shutil.copytree(a, b)
    fp = os.path.join(b, 'frag.json')
    frag = json.load(open(fp))

    def walk(o):
        if isinstance(o, dict):
            out = {}
            for k, v in o.items():
                if k == 'key' and isinstance(v, str):
                    out[k] = hashlib.md5(f'{dst}|{v}'.encode()).hexdigest()[:16]
                elif k in ('voice', 'voice_m4a'):
                    out[k] = v
                else:
                    out[k] = walk(v)
            return out
        if isinstance(o, list):
            return [walk(x) for x in o]
        if isinstance(o, str) and o.startswith(src + '/'):
            return dst + o[len(src):]
        return o
    frag = walk(frag)
    # the set speaks with its character's own recorded voice (tests/unit/portraits-pain: voice_of)
    for ent in (frag.get('characters') or {}).values() if isinstance(frag.get('characters'), dict) else []:
        if isinstance(ent, dict):
            ent.setdefault('voice_of', src)
    json.dump(frag, open(fp, 'w'), indent=1)
    print('aliased', src, '->', dst, 'in', b)


if __name__ == '__main__':
    main()
