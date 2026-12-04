#!/usr/bin/env python3
"""voices.py - LIGHTS OUT guests' voices (Tonino Esposito, Grethe Holm "Lark"): Kokoro-82M (Apache-2.0) voicepack blends,
no real person cloned. Accent the way the Spy's was made (voices v2): English text read through another language's G2P.
  Tonino  15, light adolescent voice, Neapolitan: hand-written IPA per line (the six's accents were made this way: Italian
          vowels, tapped r, dropped h, 'the' -> de; Italian G2P alone read English by its spelling, 'right' -> rigt, and
          Whisper lost 'I'm hit'), im_nicola + if_sara blend, +2 st; Italian words (Mannaggia, Mamma) through Italian G2P
  Grethe  27, low and dry, a careful foreigner's English: British G2P ('b'), bf_emma + bf_isabella blend, -0.8 st
Writes assets/audio/voice/<char>/{primary,alt,pain}/<rec>.{ogg,m4a,json} (Opus 32 kbps / AAC 40 kbps, 24 kHz mono,
-19 LUFS, peaks <= -1 dBFS; timing json = words / phones / visemes from Kokoro's duration predictor) and prints the
lines.json rows (merge with --merge <lines.json>). Every spoken line has an alt take like the six's (engine.voiceUrl
urgent): the shared and cant / spotted lines an urgent read ('.' -> '!', faster, higher), the death line a fainter, slower
one. --own-alt renders only the own lines' alt takes and patches those rows of --merge (the primaries stay as they are).

  PY=<python with kokoro misaki soundfile librosa pyloudnorm faster_whisper> $PY tools/audio/guests_lo/voices.py \
     assets/audio/voice --ffmpeg <ffmpeg with libopus> [--merge assets/audio/voice/lines.json] [--only tonino] [--own-alt]
"""
import os, sys, json, re, argparse, subprocess, tempfile, difflib, unicodedata
import numpy as np
import soundfile as sf

SR = 24000
FRAME = 0.025          # s per Kokoro pred_dur unit (24 kHz, 600-sample hop)
ap = argparse.ArgumentParser()
ap.add_argument('out'); ap.add_argument('--ffmpeg', required=True); ap.add_argument('--merge'); ap.add_argument('--only')
ap.add_argument('--own-alt', action='store_true')
ap.add_argument('--whisper', default='<projects>/commandos-shots/expansion/narr-model/faster-whisper-small')
A = ap.parse_args()

CAST = {
    'tonino': {'lang': 'i', 'blend': {'im_nicola': 0.62, 'if_sara': 0.38}, 'speed': 1.08, 'pitch': 2.0},
    'grethe': {'lang': 'b', 'blend': {'bf_emma': 0.7, 'bf_isabella': 0.3}, 'speed': 0.96, 'pitch': -0.8},
}
# the shared acknowledgements (src/audio/voice-lines.js ACK; the talking-portrait lines) + each guest's own lines on the
# non-ACK keys (voice-lines.js LINES.<role>: cant / spotted / death are voiced through their rec)
ACK = [('Yes, sir!', 'yes_sir', ['select']), ('Ready.', 'ready', ['select']), ('What now?', 'what_now', ['select']),
       ('On my way.', 'on_my_way', ['ack_move']), ('Right away.', 'right_away', ['ack_move']),
       ('Understood.', 'understood', ['ack_move', 'ack_act']), ('Consider it done.', 'consider_it_done', ['ack_act']),
       ("I'm hit!", 'i_m_hit', ['hurt'])]
OWN = {
    'tonino': [('Not me, signore.', ['cant']), ('That one is for the grown-ups.', ['cant']), ('Mannaggia!', ['spotted']), ('Mamma…', ['death'])],
    'grethe': [('Not like that.', ['cant']), ("That isn't my line.", ['cant']), ('They know my face.', ['spotted']), ("Tell them… I didn't talk.", ['death'])],
}
PAIN = {   # (rec, text, kind, speed, pitch shift) - short non-verbal takes in the man's own voice
    'tonino': [('pain_hit_1', 'Ahi!', 'pain_hit', 1.25, 1.5), ('pain_hit_2', 'Ah!', 'pain_hit', 1.3, 0.5), ('pain_hit_3', 'Uh!', 'pain_hit', 1.2, 2.5),
               ('pain_death', 'Ahh… mamma…', 'death_gasp', 0.8, -1.0)],
    'grethe': [('pain_hit_1', 'Ah!', 'pain_hit', 1.25, 0.8), ('pain_hit_2', 'Hah!', 'pain_hit', 1.3, 0.0), ('pain_hit_3', 'Uh!', 'pain_hit', 1.2, 1.2),
               ('pain_death', 'Ahh…', 'death_gasp', 0.8, -1.5)],
}


# hand-written IPA (Kokoro phoneme input, stress mark before the vowel as misaki writes it); the urgent alt take swaps the
# final '.' for '!' in both text and IPA. Lines not listed go through the cast's G2P.
IPA = {
    'tonino': {
        'Yes, sir!': 'jˈɛs, sˈɛr!',
        'Ready.': 'rˈɛddi.',
        'What now?': 'wˈɔt nˈau?',
        'On my way.': 'ɔn mˈai wˈɛi.',
        'Right away.': 'rˈait awˈɛi.',
        'Understood.': 'andɛrstˈud.',
        'Consider it done.': 'konsˈidɛr it dˈan.',
        "I'm hit!": 'ˈaim ˈit!',
        'Not me, signore.': 'nˈɔt mˈi, siɲˈɔre.',
        'That one is for the grown-ups.': 'dˈɛt wˈan is fɔr de ɡrˈaun ˈaps.',
    },
}
IPA_ALT = {'tonino': {"I'm hit!": 'ˈaim hˈit!'}}   # the shouted take keeps the h, so one of the two hurt barks reads clearly


def rec_of(text):
    t = unicodedata.normalize('NFD', text)
    t = ''.join(c for c in t if unicodedata.category(c) != 'Mn').lower()
    return re.sub(r'^_+|_+$', '', re.sub(r'[^a-z0-9]+', '_', t))


# ---------------- viseme classes for IPA phones (Oculus set, as the six's timing files)
VIS = [('sil', ' ,.!?…;:—-'), ('PP', 'pbm'), ('FF', 'fv'), ('TH', 'θð'), ('DD', 'tdɾ'), ('kk', 'kɡgŋxʁʀɣ'), ('CH', 'ʃʒʧʤc'),
       ('SS', 'szʦʣ'), ('nn', 'nlɲʎ'), ('RR', 'rɹɻ'), ('aa', 'aɑɐæAɒ'), ('E', 'eɛəɜœøʌ'), ('ih', 'iɪjyIʏ'), ('oh', 'oɔO'), ('ou', 'uʊwWQ')]
def vis_of(ch):
    for v, s in VIS:
        if ch in s:
            return v
    return 'E'


def timing(text, phonemes, pred_dur, offset):
    """words / phones / visemes from Kokoro's per-token durations (tokens = phoneme chars; first/last = boundary)."""
    d = [float(x) * FRAME for x in pred_dur]
    t = offset + d[0]
    phones = []
    chars = list(phonemes)
    for ch, du in zip(chars, d[1:1 + len(chars)]):
        if ch in 'ˈˌːˑ':      # stress / length marks lengthen the neighbouring phone
            if phones: phones[-1][2] = round(phones[-1][2] + du, 3)
            t += du; continue
        name = 'sil' if ch in ' ,.!?…;:—-' else ch
        if phones and phones[-1][0] == 'sil' and name == 'sil':
            phones[-1][2] = round(t + du, 3)
        else:
            phones.append([name, round(t, 3), round(t + du, 3)])
        t += du
    vis = []
    for p, a, b in phones:
        v = vis_of(p) if p != 'sil' else 'sil'
        if vis and vis[-1][0] == v: vis[-1][2] = b
        else: vis.append([v, a, b])
    # words: split the phone stream at silences / spaces, one group per text word (best effort)
    words_t = re.findall(r"[\w'’]+", text)
    groups, cur = [], []
    for p, a, b in phones:
        if p == 'sil':
            if cur: groups.append(cur); cur = []
        else:
            cur.append((a, b))
    if cur: groups.append(cur)
    words = []
    if len(groups) == len(words_t):
        words = [[w, g[0][0], g[-1][1]] for w, g in zip(words_t, groups)]
    elif groups:
        a, b = groups[0][0][0], groups[-1][-1][1]
        n = max(1, len(words_t))
        words = [[w, round(a + (b - a) * i / n, 3), round(a + (b - a) * (i + 1) / n, 3)] for i, w in enumerate(words_t)]
    return words, phones, vis


def loud_norm(y, target=-19.0):
    import pyloudnorm as pyln
    m = pyln.Meter(SR, block_size=0.2 if len(y) / SR < 0.5 else 0.4)
    try:
        l = m.integrated_loudness(np.pad(y, (0, max(0, int(0.45 * SR) - len(y)))))
    except Exception:
        l = 20 * np.log10(np.sqrt(np.mean(y ** 2)) + 1e-9)
    if not np.isfinite(l): l = -30.0
    y = y * 10 ** ((target - l) / 20)
    pk = np.max(np.abs(y)) + 1e-9
    lim = 10 ** (-1.2 / 20)
    if pk > lim:   # soft limiter: tanh knee above the threshold
        y = np.where(np.abs(y) > lim * 0.8, np.sign(y) * (lim * 0.8 + (lim * 0.2) * np.tanh((np.abs(y) - lim * 0.8) / (lim * 0.2))), y)
    return y.astype(np.float32)


def trim(y, thr_db=-42, keep=0.06):
    e = np.abs(y); thr = 10 ** (thr_db / 20) * (np.max(e) + 1e-9)
    idx = np.where(e > thr)[0]
    if not len(idx): return y, 0.0
    a = max(0, idx[0] - int(keep * SR)); b = min(len(y), idx[-1] + int(keep * 1.5 * SR))
    z = y[a:b].copy(); f = int(0.012 * SR)
    z[:f] *= np.linspace(0, 1, f); z[-f:] *= np.linspace(1, 0, f)
    return z, a / SR


def encode(wav, stem):
    os.makedirs(os.path.dirname(stem), exist_ok=True)
    subprocess.run([A.ffmpeg, '-y', '-loglevel', 'error', '-i', wav, '-ac', '1', '-ar', '24000', '-c:a', 'libopus', '-b:a', '32k', stem + '.ogg'], check=True)
    subprocess.run([A.ffmpeg, '-y', '-loglevel', 'error', '-i', wav, '-ac', '1', '-ar', '24000', '-c:a', 'aac', '-b:a', '40k', stem + '.m4a'], check=True)


def main():
    os.environ.setdefault('HF_HUB_OFFLINE', '1')
    import torch, librosa
    from kokoro import KPipeline
    asr = None
    try:
        from faster_whisper import WhisperModel
        asr = WhisperModel(A.whisper, device='cpu', compute_type='int8')
    except Exception as e:
        print('no ASR check:', e)
    rows = []
    for char, cfg in CAST.items():
        if A.only and char not in A.only.split(','): continue
        pipe = KPipeline(lang_code=cfg['lang'], repo_id='hexgrad/Kokoro-82M')
        voice = sum(w * pipe.load_voice(v) for v, w in cfg['blend'].items())

        def say(text, speed, pitch, stem, nonverbal=False, ipa=None):
            seg, ph, pd = [], '', None
            gen = pipe.generate_from_tokens(ipa, voice=voice, speed=speed) if ipa else pipe(text, voice=voice, speed=speed)
            for r in gen:
                a = r.output.audio.numpy() if hasattr(r.output.audio, 'numpy') else np.asarray(r.output.audio)
                seg.append(a); ph += r.phonemes; pd = r.output.pred_dur if pd is None else torch.cat([pd, r.output.pred_dur])
            y = np.concatenate(seg).astype(np.float32)
            if pitch: y = librosa.effects.pitch_shift(y, sr=SR, n_steps=pitch, res_type='soxr_hq').astype(np.float32)
            y, off = trim(y)
            y = loud_norm(y, -20.5 if nonverbal else -19.0)
            with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tf: sf.write(tf.name, y, SR)
            encode(tf.name, stem)
            words, phones, vis = timing(text, ph, pd.tolist(), -off)
            dur = round(len(y) / SR, 3)
            sim = None
            if asr and not nonverbal:
                segs, _ = asr.transcribe(librosa.resample(y, orig_sr=SR, target_sr=16000), language='en', beam_size=3)   # array: PyAV-free
                heard = ' '.join(s.text for s in segs)
                n = lambda s: re.sub(r'[^a-z ]', '', s.lower()).strip()
                sim = round(difflib.SequenceMatcher(None, n(heard), n(text)).ratio(), 3)
            os.unlink(tf.name)
            tj = {'text': text, 'lang': 'en', 'timing_source': 'kokoro-pred_dur', 'ipa': ph, 'words': words, 'phones': phones,
                  'visemes': vis, 'duration': dur}
            json.dump(tj, open(stem + '.json', 'w'), ensure_ascii=False)
            print(f'{char:7s} {os.path.basename(os.path.dirname(stem)):7s} {os.path.basename(stem):32s} {dur:5.2f}s asr={sim} ipa={ph}')
            return dur, sim
        base = os.path.join(A.out, char)
        ipa = IPA.get(char, {})

        def own_alt(text, keys):
            """the alt take of an own line: urgent for cant / spotted, fainter and slower for the death line"""
            rec = rec_of(text)
            if keys == ['death']:
                return rec, say(text, cfg['speed'] * 0.84, cfg['pitch'] - 0.4, f'{base}/alt/{rec}', ipa=ipa.get(text))
            urgent = text[:-1] + '!' if text.endswith('.') else text
            ui = IPA_ALT.get(char, {}).get(text) or ipa.get(text)
            ui = ui[:-1] + '!' if ui and ui.endswith('.') else ui
            return rec, say(urgent, cfg['speed'] * 1.12, cfg['pitch'] + 0.7, f'{base}/alt/{rec}', ipa=ui)

        def alt_fields(rec, s2):
            return {'alt': [f'{char}/alt/{rec}.ogg', f'{char}/alt/{rec}.m4a'], 'alt_timing': f'{char}/alt/{rec}.json', 'alt_asr_sim': s2}
        if A.own_alt:
            for text, keys in OWN[char]:
                rec, (_, s2) = own_alt(text, keys)
                rows.append({'speaker': char, 'rec': rec, **alt_fields(rec, s2)})
            continue
        for text, rec, keys in ACK:
            d, s = say(text, cfg['speed'], cfg['pitch'], f'{base}/primary/{rec}', ipa=ipa.get(text))
            urgent = text.replace('.', '!') if text.endswith('.') else text
            ui = IPA_ALT.get(char, {}).get(text) or ipa.get(text)
            ui = ui[:-1] + '!' if ui and ui.endswith('.') else ui
            d2, s2 = say(urgent, cfg['speed'] * 1.12, cfg['pitch'] + 0.7, f'{base}/alt/{rec}', ipa=ui)
            rows.append({'speaker': char, 'voice': 1, 'rec': rec, 'text': text, 'lang': 'en', 'duration': d, 'asr_sim': s,
                         'files': [f'{char}/primary/{rec}.ogg', f'{char}/primary/{rec}.m4a'], 'timing': f'{char}/primary/{rec}.json', 'keys': keys,
                         'alt': [f'{char}/alt/{rec}.ogg', f'{char}/alt/{rec}.m4a'], 'alt_timing': f'{char}/alt/{rec}.json', 'alt_asr_sim': s2})
        for text, keys in OWN[char]:
            rec = rec_of(text)
            d, s = say(text, cfg['speed'] * (0.92 if keys == ['death'] else 1.0), cfg['pitch'], f'{base}/primary/{rec}', ipa=ipa.get(text))
            _, (_, s2) = own_alt(text, keys)
            rows.append({'speaker': char, 'voice': 1, 'rec': rec, 'text': text, 'lang': 'en', 'duration': d, 'asr_sim': s,
                         'files': [f'{char}/primary/{rec}.ogg', f'{char}/primary/{rec}.m4a'], 'timing': f'{char}/primary/{rec}.json', 'keys': keys,
                         **alt_fields(rec, s2)})
        for rec, text, kind, sp, pt in PAIN[char]:
            d, _ = say(text, cfg['speed'] * sp, cfg['pitch'] + pt, f'{base}/pain/{rec}', nonverbal=True)
            rows.append({'speaker': char, 'voice': 1, 'rec': rec, 'text': '', 'lang': '', 'nonverbal': True, 'kind': kind, 'loop': False,
                         'duration': d, 'files': [f'{char}/pain/{rec}.ogg', f'{char}/pain/{rec}.m4a'], 'timing': f'{char}/pain/{rec}.json'})
        # wounded breathing loop: shaped band noise (inhale / exhale) under a low voiced hum, seamless at 2.8 s
        rng = np.random.default_rng(7 if char == 'tonino' else 11)
        n = int(2.8 * SR); t = np.arange(n) / SR
        noise = rng.standard_normal(n).astype(np.float32)
        import scipy.signal as ss
        b, a = ss.butter(2, [350 / (SR / 2), 2400 / (SR / 2)], 'band'); br = ss.lfilter(b, a, noise)
        env = 0.55 + 0.45 * np.sin(2 * np.pi * t / 1.4 - 0.6) ** 2
        f0 = (190 if char == 'tonino' else 175) * (1 + 0.02 * np.sin(2 * np.pi * t / 1.4))
        hum = 0.18 * np.sin(2 * np.pi * np.cumsum(f0) / SR) * np.clip(np.sin(2 * np.pi * t / 1.4), 0, 1) ** 3
        y = (br * env + hum).astype(np.float32)
        y = loud_norm(y, -26.0)
        stem = f'{base}/pain/pain_breath_loop'
        with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tf: sf.write(tf.name, y, SR)
        encode(tf.name, stem); os.unlink(tf.name)
        json.dump({'text': '', 'lang': '', 'timing_source': 'procedural', 'words': [], 'phones': [['sil', 0, 2.8]], 'visemes': [['sil', 0, 2.8]], 'duration': 2.8}, open(stem + '.json', 'w'))
        rows.append({'speaker': char, 'voice': 1, 'rec': 'pain_breath_loop', 'text': '', 'lang': '', 'nonverbal': True, 'kind': 'pain_loop', 'loop': True,
                     'duration': 2.8, 'files': [f'{char}/pain/pain_breath_loop.ogg', f'{char}/pain/pain_breath_loop.m4a'], 'timing': f'{char}/pain/pain_breath_loop.json'})
    if A.merge and A.own_alt:
        L = json.load(open(A.merge))
        patch = {(r['speaker'], r['rec']): r for r in rows}
        n = 0
        for r in L['lines']:
            p = patch.get((r['speaker'], r['rec']))
            if p: r.update({k: v for k, v in p.items() if k.startswith('alt')}); n += 1
        assert n == len(rows), f'patched {n} of {len(rows)} rows'
        json.dump(L, open(A.merge, 'w'), indent=1, ensure_ascii=False)
        print('patched', n, 'alt takes into', A.merge)
    elif A.merge:
        L = json.load(open(A.merge))
        chars = {r['speaker'] for r in rows}
        L['lines'] = [r for r in L['lines'] if r['speaker'] not in chars] + rows
        note = '; LIGHTS OUT guests (tonino, grethe): Kokoro-82M voicepack blends, accents from hand-written IPA (Tonino) and British G2P (Grethe) (tools/audio/guests_lo/voices.py)'
        ga = re.sub(r'; LIGHTS OUT guests \(tonino, grethe\):[^;]*$', '', L['engines']['generated audio'].rstrip('.'))
        L['engines']['generated audio'] = ga + note
        json.dump(L, open(A.merge, 'w'), indent=1, ensure_ascii=False)
        print('merged', len(rows), 'rows into', A.merge)
    else:
        print(json.dumps(rows, indent=1))


main()
