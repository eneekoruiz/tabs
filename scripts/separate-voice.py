# Separa la música de la voz con UVR-MDX-NET-Inst_HQ_3. python3 sep.py entrada salida.wav [hilos]
import sys, time, subprocess, numpy as np, onnxruntime as ort
RATE, NFFT, HOP, BINS, FRAMES, COMP = 44100, 6144, 1024, 3072, 256, 1.022
CHUNK, TRIM = HOP * (FRAMES - 1), NFFT // 2
WIN = np.hanning(NFFT + 1)[:-1].astype(np.float32)
NORM = None
def session(threads):
    o = ort.SessionOptions(); o.intra_op_num_threads = threads; o.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return ort.InferenceSession('/tmp/sep/hq3.onnx', o, providers=['CPUExecutionProvider'])
def read(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(RATE), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).T
def stft(x):
    x = np.pad(x, ((0, 0), (TRIM, TRIM)), mode='reflect')
    frames = np.lib.stride_tricks.sliding_window_view(x, NFFT, axis=1)[:, ::HOP] * WIN
    s = np.fft.rfft(frames, axis=2).astype(np.complex64).transpose(0, 2, 1)
    return s
def istft(s, length):
    global NORM
    frames = np.fft.irfft(s.transpose(0, 2, 1), NFFT, axis=2).astype(np.float32) * WIN
    out = np.zeros((2, NFFT + HOP * (frames.shape[1] - 1)), np.float32); 
    for i in range(frames.shape[1]): out[:, i * HOP:i * HOP + NFFT] += frames[:, i]
    if NORM is None or NORM.shape[0] != out.shape[1]:
        NORM = np.zeros(out.shape[1], np.float32)
        for i in range(frames.shape[1]): NORM[i * HOP:i * HOP + NFFT] += WIN * WIN
        NORM[NORM < 1e-8] = 1
    return (out / NORM)[:, TRIM:TRIM + length]
def separate(net, mix, overlap=.25, log=None):
    peak = max(1e-6, np.abs(mix).max()); mix = mix / peak
    gen = CHUNK - 2 * TRIM; step = int(CHUNK * (1 - overlap)) if overlap else gen
    x = np.pad(mix, ((0, 0), (TRIM, CHUNK))); L = x.shape[1]; out = np.zeros_like(x); weight = np.zeros(L, np.float32); w = np.hanning(CHUNK + 2)[1:-1].astype(np.float32)
    starts = list(range(0, max(1, L - CHUNK + step), step)); t = time.time()
    for n, a in enumerate(starts):
        part = x[:, a:a + CHUNK]; size = part.shape[1]
        if size < CHUNK: part = np.pad(part, ((0, 0), (0, CHUNK - size)))
        s = stft(part); s = s[:, :, :FRAMES]
        inp = np.empty((1, 4, BINS, FRAMES), np.float32); inp[0, 0], inp[0, 1], inp[0, 2], inp[0, 3] = s[0, :BINS].real, s[0, :BINS].imag, s[1, :BINS].real, s[1, :BINS].imag; inp[:, :, :3] = 0
        y = net.run(None, {'input': inp})[0][0]
        spec = np.zeros((2, NFFT // 2 + 1, FRAMES), np.complex64); spec[0, :BINS] = y[0] + 1j * y[1]; spec[1, :BINS] = y[2] + 1j * y[3]
        wave = istft(spec, CHUNK)[:, :size]; ww = w[:size]
        out[:, a:a + size] += wave * ww; weight[a:a + size] += ww
        if log and n % 10 == 0: print(f'{log} {n}/{len(starts)} {time.time() - t:.0f}s', flush=True)
    weight[weight < 1e-6] = 1
    return (out / weight)[:, TRIM:TRIM + mix.shape[1]] * peak * COMP
if __name__ == '__main__':
    import soundfile as sf
    net = session(int(sys.argv[3]) if len(sys.argv) > 3 else 2); mix = read(sys.argv[1]); mix = mix[:, :RATE * int(sys.argv[4])] if len(sys.argv) > 4 else mix
    t = time.time(); music = separate(net, mix, log='trozo'); print('segundos de música', mix.shape[1] / RATE, 'tardó', time.time() - t)
    sf.write(sys.argv[2], music.T, RATE); sf.write(sys.argv[2].replace('.wav', '-voz.wav'), (mix - music).T, RATE)
    v = mix - music; rms = lambda a: 20 * np.log10(max(1e-9, np.sqrt((a ** 2).mean()))); print('rms mezcla %.1f música %.1f voz %.1f dB' % (rms(mix), rms(music), rms(v)))
