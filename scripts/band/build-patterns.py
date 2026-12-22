"""Convierte interpretaciones reales en patrones para la banda: assets/band/patterns.json

Fuentes (CC BY 4.0), descargadas aparte y no incluidas en el repositorio:
  · Groove MIDI Dataset, Google Magenta — https://magenta.tensorflow.org/datasets/groove
  · GuitarSet, Xi et al. — https://zenodo.org/records/3371780 (annotation.zip y audio_mono-mic.zip)

uso: python build-patterns.py CARPETA_GROOVE CARPETA_ANOTACIONES CARPETA_MICRO SALIDA.json
"""
import csv, glob, json, os, sys
import mido, numpy as np, soundfile as sf

GROOVE, ANN, MIC, OUT = sys.argv[1:5]
TICKS = 480
PIECES = ['kick', 'snare', 'rim', 'stick', 'closed', 'loose', 'half', 'open', 'pedal', 'ride', 'bell', 'crash', 'crash2', 'tom1', 'tom2', 'tom3']
NOTE = {36: 'kick', 38: 'snare', 40: 'rim', 37: 'stick', 48: 'tom1', 50: 'tom1', 45: 'tom2', 47: 'tom2', 43: 'tom3', 58: 'tom3', 46: 'open', 26: 'open',
        42: 'closed', 22: 'closed', 44: 'pedal', 49: 'crash', 55: 'crash', 57: 'crash2', 52: 'crash2', 51: 'ride', 59: 'ride', 53: 'bell'}

# id: (toma, estilo, compases). La toma es sesión/número del dataset.
DRUMS = {
    'ballad60': ('drummer7/session3/10', 8), 'ballad65': ('drummer8/eval_session/8', 8), 'ballad75': ('drummer7/session2/27', 8),
    'soul80': ('drummer1/eval_session/4', 8), 'soft83': ('drummer7/session3/11', 8), 'soul86': ('drummer7/eval_session/3', 8), 'hiphop87': ('drummer1/eval_session/6', 8),
    'pop90': ('drummer9/session1/25', 8), 'pop90r': ('drummer9/session1/24', 8), 'pop93': ('drummer7/session1/11', 8),
    'pop100': ('drummer9/session1/1', 8), 'pop100r': ('drummer9/session1/5', 8), 'pop105': ('drummer3/session1/1', 8), 'pop105r': ('drummer3/session1/9', 8),
    'soul105': ('drummer7/eval_session/9', 8), 'rock120': ('drummer3/session1/13', 8), 'rock120r': ('drummer3/session1/12', 8), 'pop120': ('drummer7/session2/1', 8), 'rock120b': ('drummer9/session1/14', 8),
    'pop132': ('drummer7/session2/103', 8), 'pop138': ('drummer8/eval_session/7', 8), 'pop138b': ('drummer7/eval_session/7', 8), 'rock135': ('drummer1/session3/9', 8), 'punk144': ('drummer1/session2/62', 8),
    'motown148': ('drummer7/session2/54', 8), 'half140': ('drummer1/session1/202', 8), 'disco120': ('drummer1/session3/6', 8), 'disco137': ('drummer8/session2/26', 8),
    'train90': ('drummer1/session3/10', 8), 'train114': ('drummer1/session2/10', 8), 'reggae78': ('drummer1/session1/184', 8), 'reggae64': ('drummer1/session1/201', 8),
    'shuffle96': ('drummer8/session2/23', 8), 'shuffle96r': ('drummer8/session2/22', 8), 'shuffle115': ('drummer1/session2/181', 8), 'swing110': ('drummer10/session1/9', 8),
    'six70': ('drummer6/session1/2', 8), 'six80': ('drummer6/session1/4', 8), 'waltz102': ('drummer1/session2/6', 8), 'bossa127': ('drummer5/session1/1', 8), 'latin118': ('drummer8/session2/36', 8),
}
FILLS = ['drummer7/session3/2', 'drummer7/session2/34', 'drummer7/session2/31', 'drummer7/session3/103', 'drummer1/session1/199', 'drummer1/session1/200', 'drummer7/session2/83', 'drummer7/session3/17',
         'drummer7/session3/19', 'drummer7/session3/14', 'drummer7/session1/5', 'drummer7/session2/107', 'drummer7/session1/32', 'drummer1/session2/92', 'drummer1/session2/103', 'drummer1/session2/105',
         'drummer7/session3/137', 'drummer1/session2/151', 'drummer1/session2/25', 'drummer1/session2/12', 'drummer1/session2/195', 'drummer1/session2/182', 'drummer1/session2/143', 'drummer7/session2/61',
         'drummer1/session2/75', 'drummer1/session2/61', 'drummer1/session2/60', 'drummer1/session1/141', 'drummer1/session2/198', 'drummer1/session2/80', 'drummer1/session2/85', 'drummer1/session1/243']
GUITAR = {
    'strum90': '00_Rock1-90-C#', 'strum85': '00_Rock2-85-F', 'strum117': '00_Rock3-117-Bb', 'strum117b': '04_Rock3-117-Bb', 'strum148': '00_Rock3-148-C', 'strum148b': '03_Rock3-148-C', 'strum130': '00_Rock1-130-A',
    'strum84': '02_SS3-84-Bb', 'strum98': '03_SS3-98-C', 'strum100': '03_SS1-100-C#', 'folk100': '01_SS1-100-C#', 'strum107': '03_SS2-107-Ab',
    'pick68': '05_SS1-68-E', 'pick88': '05_SS2-88-F', 'pick98': '05_SS3-98-C', 'pick100': '04_SS1-100-C#', 'pick107': '04_SS2-107-Ab', 'pick85': '04_Rock2-85-F',
    'drive90': '05_Rock1-90-C#', 'drive85': '05_Rock2-85-F', 'drive117': '05_Rock3-117-Bb', 'drive130': '05_Rock1-130-A', 'drive142': '05_Rock2-142-D',
    'boom84': '05_SS3-84-Bb', 'boom107': '05_SS2-107-Ab', 'bossa129': '05_BN1-129-Eb', 'bossa119': '05_BN3-119-G',
    'funk97': '01_Funk1-97-C', 'funk98': '04_Funk3-98-A', 'funk108': '01_Funk2-108-Eb', 'funk112': '00_Funk3-112-C#', 'funk119': '00_Funk2-119-G',
}

def index():
    return {r['id']: r for r in csv.DictReader(open(os.path.join(GROOVE, 'info.csv')))}

def drum_hits(path):
    m = mido.MidiFile(os.path.join(GROOVE, path)); out = []
    for tr in m.tracks:
        t, cc = 0, 90
        for e in tr:
            t += e.time
            if e.type == 'control_change' and e.control == 4: cc = e.value
            if e.type == 'note_on' and e.velocity and e.note in NOTE:
                p = NOTE[e.note]
                if p == 'open': p = 'open' if cc < 30 else 'half' if cc < 72 else 'loose'
                out.append([t / m.ticks_per_beat, p, e.velocity])
    return sorted(out)

def is_triplet(ts):
    ts = np.array(ts)
    return np.abs(ts * 3 - np.round(ts * 3)).mean() / 3 < .8 * np.abs(ts * 4 - np.round(ts * 4)).mean() / 4

def tighten(t, div, keep):
    """acerca un golpe a la rejilla sin quitarle la mano humana"""
    g = round(t * div) / div
    return g + (t - g) * keep

def normalise(h):
    """fuerza comparable entre bateristas: bombo y caja de contratiempo cerca de 100, platos en su sitio"""
    def ref(ps, q): 
        v = [x[2] for x in h if x[1] in ps]; return np.percentile(v, q) if v else None
    for ps, q, target in ((('kick',), 60, 98), (('snare', 'rim'), 75, 102), (('stick',), 70, 92), (('closed', 'loose', 'half', 'open', 'ride', 'bell'), 75, 84), (('pedal',), 60, 64), (('tom1', 'tom2', 'tom3'), 60, 98)):
        r = ref(ps, q)
        if r:
            for x in h:
                if x[1] in ps: x[2] = float(np.clip(x[2] * (target / r) ** .85, 12, 127))
    return h

def drums():
    I, out = index(), {}
    for name, (src, bars) in DRUMS.items():
        r = I[src]; a, b = map(int, r['time_signature'].split('-')); L = a * 4 / b
        h = normalise(drum_hits(r['midi_filename'])); tri = L == 4 and is_triplet([x[0] for x in h]); div = 3 if tri else 4
        n = int(max(x[0] for x in h) // L)
        main = [x[0] for x in h if x[1] in ('kick', 'snare', 'rim', 'stick') and x[2] > 60]
        off = float(np.median([t - round(t * div) / div for t in main]))
        for x in h: x[0] -= off
        steps = int(L * div); fam = {'snare': 1, 'rim': 1, 'stick': 1, 'kick': 0, 'closed': 2, 'loose': 2, 'half': 2, 'open': 3, 'ride': 4, 'bell': 4, 'pedal': 5, 'crash': 6, 'crash2': 6, 'tom1': 7, 'tom2': 7, 'tom3': 7}
        M = np.zeros((n + 2, 8, steps)); W = np.array([1.2, 1.2, .5, .6, .5, .2, .6, 1.2])[:, None]
        for t, p, v in h:
            s = round(t * div); k, c = divmod(s, steps)
            if 0 <= k < n + 2: M[k, fam[p], c] = max(M[k, fam[p], c], min(v, 95) / 95)
        # Compases que cortan el ritmo: un redoble o un hueco en los platos. Se busca un tramo sin ninguno.
        cymbal, hitsnare, toms = (M[:, 2:5] > .3).sum((1, 2)), (M[:, 1] > .55).sum(1), (M[:, 7] > 0).sum(1)
        usual, back = np.median(cymbal[:n]), np.median(hitsnare[:n])
        broken = ((cymbal < .7 * usual) & (usual >= 3)) | (hitsnare > back + 2) | (toms > 1)
        best = None
        for size in (bars, 4):
            for i in range(0, max(1, n - size + 1)):
                w = M[i:i + size]; med = np.median(w, 0); same = 1 - (np.abs(w - med) * W).sum((1, 2)).mean() / ((med * W).sum() + 1e-6)
                one = (w[:, 0, 0] > 0).mean(); bad = int(broken[i:i + size].sum()); score = same + .25 * one - .5 * bad - (.12 if size < bars else 0)
                if best is None or score > best[0]: best = (score, i, same, size, bad)
        i, bars = best[1], best[3]; hits = []
        lead = max(('closed', 'loose', 'half', 'open', 'ride'), key=lambda k: sum(1 for x in h if x[1] == k and i * L <= x[0] < (i + bars) * L)); level = float(np.median([x[2] for x in h if x[1] == lead] or [80]))
        for t, p, v in h:
            u = t - i * L
            if not -.12 <= u < bars * L - .12: continue
            if p in ('crash', 'crash2'):
                # Donde el batería dio un plato grande, el pulso sigue en el plato de siempre.
                if usual < 3 or any(abs(x[0] - t) < .12 and x[1] in ('closed', 'loose', 'half', 'open', 'ride', 'bell') for x in h): continue
                p, v = lead, level
            hits += [round(tighten(u, div, .75) * TICKS), PIECES.index(p), round(v)]
        out[name] = {'bpm': int(r['bpm']), 'beats': L, 'bars': bars, 'feel': 'triplet' if tri else 'straight', 'by': src, 'hits': hits}
        print(f"{name:11s} {r['style']:14.14s} {r['bpm']:>3s} bpm compás {i:3d}/{n:3d} x{bars} parecido {best[2]:.2f} rotos {best[4]} {'tresillos' if tri else ''} {len(hits)//3} golpes, platos {usual:.0f}/compás")
    return out

def fills():
    I, out = index(), []
    for src in FILLS:
        r = I[src]; h = normalise(drum_hits(r['midi_filename'])); tri = is_triplet([x[0] for x in h]); div = 3 if tri else 4
        off = float(np.median([x[0] - round(x[0] * div) / div for x in h])); toms = sum(x[1][:3] == 'tom' for x in h)
        hits = [v for t, p, vel in h if -.12 <= t - off < 3.95 for v in (round(tighten(t - off, div, .75) * TICKS), PIECES.index(p), round(vel))]
        out.append({'bpm': int(r['bpm']), 'feel': 'triplet' if tri else 'straight', 'size': round(min(1, (len(h) + toms) / 30), 2), 'by': src, 'hits': hits})
    return out

def amplitude(x, sr, f0, a, b):
    """nivel de una nota: energía en sus tres primeros armónicos entre dos instantes"""
    a, b = max(0, int(a * sr)), max(1, int(b * sr)); s = x[a:b]
    if len(s) < 64: return 1e-9
    t = np.arange(len(s)) / sr; w = np.hanning(len(s)); e = 0
    for k in (1, 2, 3): e += abs((s * w * np.exp(-2j * np.pi * f0 * k * t)).sum()) ** 2
    return e ** .5 / w.sum()

def guitar():
    out = {}
    for name, src in GUITAR.items():
        j = json.load(open(os.path.join(ANN, src + '_comp.jams'))); bpm = int(src.split('-')[1]); x, sr = sf.read(os.path.join(MIC, src + '_comp_mic.wav'))
        notes, beats, s = [], None, 0
        for a in j['annotations']:
            if a['namespace'] == 'note_midi':
                notes += [[d['time'], d['duration'], d['value'], s] for d in a['data']]; s += 1
            if a['namespace'] == 'beat_position': beats = [(d['time'], d['value']['position']) for d in a['data']]
        notes.sort(); bt = np.array([b[0] for b in beats]); first = beats[0][1] - 1; spb = 60 / bpm
        beat = lambda t: float(np.interp(t, bt, np.arange(len(bt)))) if bt[0] <= t <= bt[-1] else (t - bt[0]) / spb if t < bt[0] else len(bt) - 1 + (t - bt[-1]) / spb
        for n in notes:
            f = 440 * 2 ** ((n[2] - 69) / 12); n.append(20 * np.log10(max(1e-6, amplitude(x, sr, f, n[0] + .004, n[0] + .07) - .7 * amplitude(x, sr, f, n[0] - .06, n[0] - .004))))
        for st in range(6):
            v = [n[4] for n in notes if n[3] == st]; m = np.median(v) if v else 0
            for n in notes:
                if n[3] == st: n[4] -= m
        ev = []
        for n in notes:
            if ev and n[0] - ev[-1][-1][0] < .045 and n[0] - ev[-1][0][0] < .12 and n[3] not in [m[3] for m in ev[-1]]: ev[-1].append(n)
            else: ev.append([n])
        E = []
        for g in ev:
            t0 = g[0][0]; mid = t0 + .4 * (g[-1][0] - t0); lvl = float(np.mean([n[4] for n in g]))
            E.append([beat(mid) + first, [[n[3], (n[0] - mid) * 1000, lvl + .5 * (n[4] - lvl), n[1] / spb] for n in g]])
        off = float(np.median([e[0] - round(e[0] * 4) / 4 for e in E]))
        for e in E: e[0] -= off
        n = int(max(e[0] for e in E) // 4); M = np.zeros((n + 2, 16))
        for t, g in E:
            k, c = divmod(round(t * 4), 16)
            if 0 <= k < n + 2: M[k, c] = max(M[k, c], len(g) / 6 + .4)
        bars = 8 if n >= 9 else 4; best = None
        for i in range(0, max(1, n - bars + 1)):
            w = M[i:i + bars]; med = np.median(w, 0); empty = ((w > 0).sum(1) < 3).sum(); sc = 1 - np.abs(w - med).sum(1).mean() / (med.sum() + 1e-6) - .5 * empty + .1 * (w[:, 0] > 0).mean()
            if best is None or sc > best[0]: best = (sc, i)
        i = best[1]; events = []
        for t, g in E:
            u = t - i * 4
            if -.12 <= u < bars * 4 - .12:
                events.append([round(tighten(u, 4, .65) * TICKS), [v for m in g for v in (m[0], round(m[1]), int(np.clip(round(88 + 2.2 * m[2]), 30, 122)), round(min(m[3], 6) * TICKS))]])
        out[name] = {'bpm': bpm, 'beats': 4, 'bars': bars, 'by': src, 'events': events}
        acc = [np.mean([np.mean(g[2::4]) for t, g in events if round(t / 120) % 16 == c] or [0]) for c in range(16)]
        print(f"{name:10s}{src:18s} compás {i:2d}/{n:2d} x{bars} {len(events):3d} golpes  fuerza por semicorchea {' '.join(f'{a:3.0f}' if a else ' ··' for a in acc)}")
    return out

data = {'v': 1, 'ticks': TICKS, 'pieces': PIECES, 'drums': drums(), 'fills': fills(), 'guitar': guitar(),
        'credits': 'Groove MIDI Dataset (Google Magenta) y GuitarSet (Xi, Bittner, Pauwels, Ye, Bello), CC BY 4.0'}
os.makedirs(os.path.dirname(OUT), exist_ok=True); json.dump(data, open(OUT, 'w'), separators=(',', ':'), ensure_ascii=False); print(os.path.getsize(OUT) / 1024, 'KB')
