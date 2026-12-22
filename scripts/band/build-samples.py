"""Prepara los instrumentos de la banda: assets/band/*.mp3 y assets/band/kit.json

Grabaciones de partida (se descargan aparte; no están en el repositorio):
  martin   Martin HD-28 (2017), Jeff Learman — CC0 — github.com/sfzinstruments/Discord-SFZ-GM-Bank
  strat    EGFxSet, Stratocaster limpia, Pedroza et al. — CC BY 4.0 — zenodo.org/records/7044411
  nylon    Spanish Classical Guitar, FreePats — CC0 — freepats.zenvoid.org
  ukulele  Ukulele, FreePats — CC0
  swag     Swagbass, Karoryfer Samples — CC0;  growly  Growlybass, Karoryfer Samples — CC0
  piano    Salamander Grand Piano V3, Alexander Holm — CC BY 3.0
  vsco     VSCO 2 Community Edition (violines y chelos), Versilian Studios — CC0
  virt     Virtuosity Drums, Versilian Studios — CC0
  muld     MuldjordKit, Lars Muldjord (versión FreePats) — CC BY 4.0
  organ    Drawbar Organ Emulation, FreePats — CC0

uso: python build-samples.py CONFIG.json SALIDA [instrumento …]      (CONFIG: carpeta de cada grabación)
"""
import glob, json, os, re, subprocess, sys, tempfile
import numpy as np, soundfile as sf
from scipy import signal

SRC, OUT, ONLY = json.load(open(sys.argv[1])), sys.argv[2], set(sys.argv[3:])
SR, MARK, GAP = 44100, .02, .05
NOTE = {'c': 0, 'c#': 1, 'db': 1, 'd': 2, 'd#': 3, 'eb': 3, 'e': 4, 'f': 5, 'f#': 6, 'gb': 6, 'g': 7, 'g#': 8, 'ab': 8, 'a': 9, 'a#': 10, 'bb': 10, 'b': 11}
db = lambda x: 10 ** (x / 20)
midi = lambda name, octave, shift=1: NOTE[name.lower()] + 12 * (int(octave) + shift)

def load(path):
    x, sr = sf.read(path, always_2d=True)
    if sr != SR: g = np.gcd(sr, SR); x = signal.resample_poly(x, SR // g, sr // g, axis=0)
    return x

def mix(parts):
    """suma varios micros con su ganancia; un micro mono va al centro"""
    L = [(load(p), g) for p, g in parts]; n = max(len(x) for x, _ in L); out = np.zeros((n, 2))
    for x, g in L: out[:len(x)] += (x if x.shape[1] == 2 else np.repeat(x, 2, 1)) * g
    return out

def level(x, a=.0, b=.2):
    m = x[int(a * SR):int(b * SR)]; return 20 * np.log10(np.sqrt((m ** 2).mean()) + 1e-9)

def cut(x, length, target, threshold=.1, lead=.002, fade=.35, window=.2, peak=.92):
    """desde el ataque, con final suave y al nivel pedido"""
    m = np.abs(x).max(1); on = int(np.argmax(m > m.max() * threshold)); x = x[max(0, on - int(lead * SR)):][:int(length * SR)].copy()
    k = int(lead * SR); x[:k] *= np.linspace(0, 1, k)[:, None]; f = int(len(x) * fade); x[-f:] *= (np.cos(np.linspace(0, np.pi, f))[:, None] * .5 + .5) ** 1.3
    x *= db(target - level(x, 0, window)); p = np.abs(x).max()
    return x * (peak / p) if p > peak else x

def tuned(x, note):
    """nota real de la grabación, con decimales, para tocarla afinada"""
    m = x.mean(1); on = int(np.argmax(np.abs(m) > np.abs(m).max() * .05)); s = m[on + int(.1 * SR):on + int(.7 * SR)]
    if len(s) < .2 * SR: return note
    s = s * np.hanning(len(s)); ac = np.fft.irfft(np.abs(np.fft.rfft(s, 4 * len(s))) ** 2)[:len(s)]; f = 440 * 2 ** ((note - 69) / 12); a, b = int(SR / (f * 1.045)), int(SR / (f * .955)) + 2
    k = a + int(ac[a:b].argmax()); y0, y1, y2 = ac[k - 1:k + 2]; d = (y0 - y2) / (2 * (y0 - 2 * y1 + y2)) if y0 - 2 * y1 + y2 else 0
    off = 12 * np.log2(SR / (k + d) / f); return round(note + (off if abs(off) < .35 else 0), 3)

def looped(x, start, end, blend):
    """funde el final del bucle con su principio para que no se note la vuelta"""
    a, b, c = int(start * SR), int(end * SR), int(blend * SR); w = np.linspace(0, 1, c)[:, None]
    x = x[:b].copy(); x[b - c:b] = x[b - c:b] * np.sqrt(1 - w) + x[a - c:a] * np.sqrt(w); return x

class Sprite:
    def __init__(s, name, channels, rate):
        s.name, s.ch, s.rate, s.parts, s.t = name, channels, rate, [], 0
        n = np.zeros((int(.12 * SR), channels)); k = np.arange(-60, 61); n[int(MARK * SR) - 60:int(MARK * SR) + 61] = (.9 * np.cos(2 * np.pi * 3000 * k / SR) * np.exp(-(k / 18) ** 2))[:, None]; s.push(n)
    def push(s, x):
        s.parts.append(x); s.t += len(x)
    def add(s, x):
        x = x.mean(1, keepdims=True) if s.ch == 1 and x.shape[1] == 2 else np.repeat(x, 2, 1) if s.ch == 2 and x.shape[1] == 1 else x
        at = s.t / SR; s.push(x); s.push(np.zeros((int(GAP * SR), s.ch))); return round(at, 4), round(len(x) / SR, 3)
    def write(s):
        x = np.concatenate(s.parts); wav = tempfile.mktemp('.wav'); sf.write(wav, x, SR, subtype='PCM_24'); mp3 = os.path.join(OUT, s.name + '.mp3')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'libmp3lame', '-b:a', f'{s.rate}k', '-write_xing', '0', '-map_metadata', '-1', '-id3v2_version', '0', mp3], check=True); os.unlink(wav)
        print(f'{s.name:9s} {len(x)/SR:6.1f} s  {os.path.getsize(mp3)/1024:6.0f} KB  {np.abs(x).max():.2f} pico'); return {'file': s.name + '.mp3', 'bytes': os.path.getsize(mp3), 'seconds': round(len(x) / SR, 2), 'channels': s.ch}

def notes(name, items, channels=1, rate=112):
    """items: (nota, capa, audio, extra)"""
    sp = Sprite(name, channels, rate); zones = []
    for note, layer, x, extra in items: at, d = sp.add(x); zones.append([at, d, note, layer] + extra)
    return {**sp.write(), 'zones': zones}

# ── Cuerdas pulsadas ──────────────────────────────────────────────────────────
def steel():
    items = []
    for p in sorted(glob.glob(SRC['martin'] + '/*.wav')):
        n = int(re.search(r'_(\d{3})_', p)[1]); x = load(p); root = tuned(x, n); d = open(p, 'rb').read(); i = d.find(b'smpl'); a, b = (int.from_bytes(d[i + k:i + k + 4], 'little') for k in (52, 56))
        # la grabación acaba en bucle: se alarga apagándose al ritmo que ya traía
        want = 4.2 if n < 60 else 3 if n < 72 else 2; period = x[a:b + 1]
        if len(x) < want * SR:
            slope = (level(x, len(x) / SR - .25, len(x) / SR) - level(x, len(x) / SR * .5, len(x) / SR * .5 + .25)) / max(.2, len(x) / SR * .5 - .25); slope = min(-7, max(-26, slope)); y = [x[:b + 1]]; t = 0
            while sum(map(len, y)) < want * SR: k = (t + np.arange(len(period))) / SR; y.append(period * db(slope * k)[:, None]); t += len(period)
            x = np.concatenate(y)
        items.append((root, 0, cut(x, want, -17 - max(0, n - 52) * .12, .05), []))
    return notes('steel', items, rate=112)

def strat():
    items, openings = [], [64, 59, 55, 50, 45, 40]
    for p in sorted(glob.glob(SRC['strat'] + '/*.wav'), key=lambda p: [int(k) for k in os.path.basename(p)[:-4].split('-')]):
        s, f = map(int, os.path.basename(p)[:-4].split('-'))
        if f in ((0, 3, 5, 9) if s > 3 else (0, 3, 7, 12)): x = load(p); n = openings[s - 1] + f; items.append((tuned(x, n), 0, cut(x, 3 if s > 3 else 2.4, -17, .05), [6 - s]))
    return notes('strat', items, rate=112)

def crunch():
    items, openings = [], [64, 59, 55, 50, 45, 40]
    for p in sorted(glob.glob(SRC['strat_bridge'] + '/*.wav')):
        s, f = map(int, os.path.basename(p)[:-4].split('-'))
        if f in (0, 3, 7): x = load(p); n = openings[s - 1] + f; items.append((tuned(x, n), 0, cut(x, 3, -17, .05), [6 - s]))
    return notes('crunch', items, rate=112)

def nylon():
    items = []
    for p in glob.glob(SRC['nylon'] + '/**/*.flac', recursive=True):
        m = re.match(r'([A-G]#?)(\d)', os.path.basename(p)); n = midi(m[1], m[2], 2)
        if n in (43, 46, 49, 52, 55, 57, 60, 62, 64, 67, 70, 73, 76): x = load(p); items.append((tuned(x, n), 0, cut(x, 3 if n < 60 else 2.2, -17 - max(0, n - 52) * .1, .05), []))
    return notes('nylon', sorted(items, key=lambda i: i[0]), rate=112)

def ukulele():
    items = []
    for p in glob.glob(SRC['ukulele'] + '/**/*.flac', recursive=True):
        m = re.match(r'([A-G]#?)(\d)\.flac', os.path.basename(p))
        if m: x = load(p); n = midi(m[1], m[2]); items.append((tuned(x, n), 0, cut(x, 2, -18, .05), []))
    return notes('ukulele', sorted(items, key=lambda i: i[0]), rate=96)

# ── Bajo ──────────────────────────────────────────────────────────────────────
def bass():
    items = []
    for name in ('eb2', 'gb2', 'a2', 'c3', 'eb3', 'gb3', 'a3', 'c4'):
        for layer, tag in enumerate(('p', 'f', 'fff')):
            for r in (1, 2) if layer == 1 else (1,):
                p = f"{SRC['swag']}/{name}_{tag}_rr{r}.wav"
                if os.path.exists(p): x = load(p); n = midi(name[:-1], name[-1], 0); items.append((tuned(x, n), layer, cut(x, 2.2 if layer else 1.6, -17, .05, window=.35), []))
    return notes('bass', items, rate=96)

def bassrock():
    items = []
    for name in ('e2', 'gb2', 'a2', 'c3', 'eb3', 'gb3', 'a3', 'c4'):
        for layer, tag in enumerate(('p', 'f', 'ff')):
            for r in (1, 2):
                p = f"{SRC['growly']}/{name}_{tag}_rr{r}.wav"
                if os.path.exists(p) and (layer == 1 or r == 1): x = load(p); n = midi(name[:-1], name[-1], 0); items.append((tuned(x, n), layer, cut(x, 2.2, -17, .05, window=.35), []))
    return notes('bassrock', items, rate=96)

# ── Teclas y cuerdas frotadas ─────────────────────────────────────────────────
def piano():
    items = []
    for p in glob.glob(SRC['piano'] + '/**/*.flac', recursive=True):
        m = re.match(r'([A-G]#?)(\d)v(5|10)\.flac', os.path.basename(p))
        if m:
            n = midi(m[1], m[2])
            if 30 <= n <= 84: x = load(p); items.append((tuned(x, n), 0 if m[3] == '5' else 1, cut(x, 3.6 if n < 52 else 2.8 if n < 66 else 2.2, -19 - max(0, n - 60) * .12, .04, fade=.5), []))
    return notes('piano', sorted(items, key=lambda i: (i[1], i[0])), channels=2, rate=128)

def strings():
    items = []
    for folder, tag, group in (('Violin Section/susVib', '_v2.wav', 1), ('Cello Section/susvib', '_v1_1.wav', 0)):
        for p in glob.glob(f"{SRC['vsco']}/Strings/{folder}/*{tag}"):
            m = re.search(r'_([A-G]#?)(\d)_v', p); n = midi(m[1], m[2], 2)
            if n in ((57, 62, 66, 69, 72, 76, 79) if group else (36, 43, 47, 50, 53, 57, 60)):
                x = load(p); m2 = np.abs(x).max(1); on = int(np.argmax(m2 > m2.max() * .06)); x = x[max(0, on - 200):][:int(6 * SR)].copy(); x[:200] *= np.linspace(0, 1, 200)[:, None]
                x *= db(-24 - level(x, .8, 3)); x = looped(x, 1.6, 4.6, .5); items.append((tuned(x[int(.6 * SR):], n), group, x, [1.6, 4.6]))
    return notes('strings', sorted(items, key=lambda i: (i[1], i[0])), rate=96)

def organ():
    items = []; F = sorted(glob.glob(SRC['organ'] + '/**/*.wav', recursive=True) + glob.glob(SRC['organ'] + '/**/*.flac', recursive=True))
    for p in F:
        m = re.search(r'([A-G]#?)(\d)[^/]*$', os.path.basename(p))
        if not m: continue
        n = midi(m[1], m[2])
        if 36 <= n <= 84:
            x = load(p); x = x[:int(2.6 * SR)].copy()
            if len(x) < 2.5 * SR: continue
            x[:120] *= np.linspace(0, 1, 120)[:, None]; x *= db(-22 - level(x, .3, 2)); items.append((tuned(x, n), 0, looped(x, .8, 2.4, .3), [.8, 2.4]))
    return notes('organ', items, rate=80)

# ── Baterías ──────────────────────────────────────────────────────────────────
def kit(name, plan):
    sp = Sprite(name, 2, 160); hits = {}
    for piece, layers, length, target, extra in plan:
        hits[piece] = []
        for i, files in enumerate(layers):
            for f in files: at, d = sp.add(cut(mix(f), length, target, extra.get('threshold', .1), fade=extra.get('fade', .4), window=extra.get('window', .12))); hits[piece].append([at, d, i])
    return {**sp.write(), 'hits': hits}

def muld(folder, number):
    base = 'Snare' if folder.startswith('Snare') else folder
    for n in (number, number + 1, number - 1):
        p = f"{SRC['muld']}/{folder}/{n}-{base}.flac"
        if os.path.exists(p): return [(p, 1)]
    raise FileNotFoundError(p)

def virt(piece, tail, close=0, room=.35):
    V = SRC['virt'] + '/Samples'; parts = [(f'{V}/oh/{piece}/oh_{tail}.flac', 1)]
    if room: parts.append((f'{V}/room/{piece}/room_{tail}.flac', room))
    if close: parts.append((f'{V}/snaremic/{piece}/snaremic_{tail}.flac', close))
    return parts

def perc(tail):
    return [(f"{SRC['virt']}/Samples/perc/{m}/{tail[0]}/{tail[1]}_{e}.wav", g) for m, e, g in (('close', 'Close', 1), ('oh', 'Overhead', .6))]

def kicks(rows): return [[muld('KdrumL', n) for n in r] for r in rows]
def toms(): return [(f'tom{i+1}', [[muld(t, n) for n in a], [muld(t, n) for n in b]], .9, -17, {'window': .15}) for i, (t, a, b) in enumerate((('Tom1', (4, 5), (8, 9)), ('Tom3', (6, 7), (11, 12)), ('Tom4', (8, 9), (15, 16))))]

def studio():
    S = lambda n: virt('snare', f'snare_center_vl{n}', .55, .3)
    return kit('studio', [
        ('kick', kicks([(6, 8, 10), (12, 14, 16), (19, 21, 23)]), .45, -13, {}),
        ('snare', [[S(n) for n in r] for r in ((4, 6, 8), (11, 13), (17, 19, 21), (25, 27, 29), (32, 34, 36))], .6, -16, {}),
        ('stick', [[virt('snare', f'snare_crossstick_vl{n}', .5, .3) for n in r] for r in ((6, 8, 10), (12, 14, 16))], .35, -20, {'window': .08}),
        ('closed', [[virt('hh', f'hh_closed_vl{v}_rr{r}', .15) for r in (1, 2, 3)] for v in (1, 2, 3, 4)], .3, -24, {'window': .08}),
        ('loose', [[virt('hh', f'hh_34_vl{v}_rr{r}', .15) for r in (1, 2)] for v in (2, 3, 4)], .9, -24, {}),
        ('half', [[virt('hh', f'hh_half_vl{v}_rr{r}', .15) for r in (1, 2)] for v in (2, 3, 4)], .7, -24, {}),
        ('open', [[virt('hh', f'hh_open_vl{v}_rr{r}', .15) for r in (1, 2)] for v in (2, 3)], 1.3, -22, {}),
        ('pedal', [[virt('hh', f'hh_pedal_vl2_rr{r}', .3) for r in (1, 2, 3)]], .3, -27, {'threshold': .35, 'window': .08}),
        ('ride', [[virt('ride', f'ride_ride_vl{v}_rr{r}') for r in (1, 2, 3)] for v in (1, 2, 3)], 1.9, -25, {'fade': .6}),
        ('bell', [[virt('ride', f'ride_bell_vl{v}_rr1')] for v in (2, 3)], 1.6, -23, {'fade': .6}),
        ('crash', [[virt('crash', f'crash_crash_vl{v}_rr{r}') for r in (1, 2)] for v in (2, 3)], 2.8, -19, {'fade': .7}),
        *toms(),
        ('shakerD', [[perc(('shaker', f'LShaker_Shake1D_rr{r}')) for r in range(1, 6)]], .22, -27, {'threshold': .25}),
        ('shakerU', [[perc(('shaker', f'LShaker_Shake1U_rr{r}')) for r in range(1, 6)]], .22, -28, {'threshold': .25}),
        ('tamb', [[perc(('tambourine', f'Tamb1_Shake_rr{r}')) for r in range(1, 7)]], .35, -26, {'threshold': .2}),
    ])

def rock():
    return kit('rock', [
        ('kick', kicks([(9, 11, 13), (15, 17, 18), (21, 23, 25)]), .45, -13, {}),
        ('snare', [[muld('Snare1', n) for n in r] for r in ((8, 10, 12), (22, 24), (34, 36, 38), (44, 46, 48), (52, 54, 56))], .65, -15, {}),
        ('stick', [[virt('snare', f'snare_crossstick_vl{n}', .5, .3) for n in r] for r in ((6, 8, 10), (12, 14, 16))], .35, -20, {'window': .08}),
        ('closed', [[muld('HihatClosed', n) for n in r] for r in ((4, 6), (11, 13), (18, 20, 22), (25, 27))], .3, -24, {'window': .08}),
        ('open', [[muld('HihatOpen', n) for n in r] for r in ((8, 10), (16, 18), (25, 27))], 1.1, -22, {}),
        ('ride', [[muld('RideL', n) for n in r] for r in ((2, 3), (5, 6), (8, 9))], 1.9, -25, {'fade': .6}),
        ('bell', [[muld('RideLBell', 1), muld('RideLBell', 2)]], 1.4, -23, {'fade': .6}),
        ('crash', [[muld('CrashL', 5), muld('CrashR', 7)], [muld('CrashL', 8), muld('CrashR', 11)]], 3, -19, {'fade': .7}),
        *toms(),
        ('tamb', [[perc(('tambourine', f'Tamb1_Shake_rr{r}')) for r in range(1, 7)]], .35, -26, {'threshold': .2}),
    ])

ALL = {f.__name__: f for f in (steel, strat, crunch, nylon, ukulele, bass, bassrock, piano, strings, organ, studio, rock)}

def build(name): return name, ALL[name]()

if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    os.makedirs(OUT, exist_ok=True); path = os.path.join(OUT, 'kit.json'); data = json.load(open(path)) if os.path.exists(path) else {}
    with ProcessPoolExecutor(4) as pool: made = dict(pool.map(build, [n for n in sorted(ALL, key=lambda n: n not in ('studio', 'rock', 'piano')) if not ONLY or n in ONLY]))
    old = data.get('instruments', {}); data = {'v': 1, 'mark': MARK, 'rate': SR, 'instruments': {n: made.get(n) or old[n] for n in ALL if n in made or n in old}}
    json.dump(data, open(path, 'w'), separators=(',', ':'))
    print('kit.json', round(os.path.getsize(path) / 1024, 1), 'KB; total', round(sum(i['bytes'] for i in data['instruments'].values()) / 1e6, 2), 'MB')
