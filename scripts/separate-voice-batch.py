import json, os, subprocess, sys, time, numpy as np
sys.path.insert(0, '/tmp/sep'); import sep
root = '/home/claude/tabs/assets/practice'; packs = json.load(open(root + '/index.json'))['packs']; out = '/tmp/sep/out'; os.makedirs(out, exist_ok=True)
# Bordes que se funden en una décima parte: casi tan bueno como pisar un cuarto y bastante más rápido.
w = np.ones(sep.CHUNK, np.float32); f = sep.CHUNK // 10; w[:f] = np.linspace(0, 1, f + 2)[1:-1]; w[-f:] = w[:f][::-1]
sep.np = np; hann = np.hanning
def flat(n): return np.concatenate([[0], w, [0]]) if n == sep.CHUNK + 2 else hann(n)
class NP:  # misma ventana para todos los trozos
    def __getattr__(self, name): return flat if name == 'hanning' else getattr(np, name)
sep.np = NP(); net = sep.session(2); todo = [p for p in packs if not p['files'].get('instrumental')]; t0 = time.time()
for n, p in enumerate(todo):
    done = f"{out}/{p['id']}.mp3"
    if os.path.exists(done): continue
    mix = sep.read(f"{root}/{p['id']}/{p['files']['original']}"); t = time.time(); music = sep.separate(net, mix, overlap=.1); voice = mix - music
    for x, name, extra in ((music, done + '.part', ['-c:a', 'libmp3lame', '-q:a', '4', '-f', 'mp3']), (voice, f"{out}/{p['id']}.voz.ogg", ['-ac', '1', '-ar', '22050', '-c:a', 'libvorbis', '-q:a', '3'])):
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '2', '-ar', '44100', '-i', '-', *extra, name], input=np.clip(x, -1, 1).T.astype(np.float32).tobytes(), check=True)
    os.rename(done + '.part', done); print(f"{n + 1}/{len(todo)} {p['id']} {mix.shape[1] / 44100:.0f}s en {time.time() - t:.0f}s, total {time.time() - t0:.0f}s", flush=True)
print('HECHO', flush=True)
