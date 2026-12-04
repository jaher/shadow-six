#!/usr/bin/env python3
"""ship.py - copy a talk.py render (<out>/<char>/: clips, stills, frag.json) into the game's HUD tier and merge the
fragment into assets/portraits/manifest.json (characters.<char>; the entry's 'name' is kept).

  python3 tools/portraits/guests_lo/ship.py <talk.py out dir> tonino grethe

Only the files the fragment names are copied (each clip's 256 px .webm/.mp4/.jpg poster, the pain and downed stills).
"""
import json, os, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
ASSETS = os.path.join(ROOT, 'assets', 'portraits')


def clips_of(frag):
    out = []
    def clip(e):
        if isinstance(e, dict) and 'clip' in e:
            out.append(e['clip'])
            if isinstance(e.get('alt'), dict):
                clip(e['alt'])
    for k in ('idle', 'talk_loop'):
        clip(frag.get(k))
    for e in frag.get('lines', {}).values():
        clip(e)
    pain = frag.get('pain', {})
    for e in pain.get('flinch', []):
        clip(e)
    clip(pain.get('wounded'))
    stills = [pain[k] for k in ('still', 'downed') if pain.get(k)]
    return out, stills


def main():
    src, chars = sys.argv[1], sys.argv[2:]
    mf = os.path.join(ASSETS, 'manifest.json')
    man = json.load(open(mf))
    for cid in chars:
        frag = json.load(open(os.path.join(src, cid, 'frag.json')))
        clips, stills = clips_of(frag)
        n = 0
        for c in clips:
            stem = c.replace('{size}', '256')
            for ext in ('.webm', '.mp4', '.jpg'):
                shutil.copyfile(os.path.join(src, stem + ext), os.path.join(ASSETS, stem + ext)); n += 1
        for s in stills:
            p = s.replace('{size}', '256')
            shutil.copyfile(os.path.join(src, p), os.path.join(ASSETS, p)); n += 1
        ent = man['characters'].setdefault(cid, {})
        name = ent.get('name')
        ent.update(frag)
        if name:
            ent['name'] = name
        print(cid, 'copied', n, 'files;', len(clips), 'clips,', len(stills), 'stills')
    with open(mf, 'w') as f:
        json.dump(man, f, indent=1, ensure_ascii=False)
        f.write('\n')


if __name__ == '__main__':
    main()
