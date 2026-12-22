"""Prepara los pesos de voice.c a partir de la red «vocals» de Spleeter en ONNX.

    python -I scripts/voice/weights.py spleeter_vocals.onnx assets/voice/voice.bin

Cada filtro se guarda en 8 bits con una escala por canal de salida y en el orden en que lo lee el
módulo (de ocho en ocho canales). Normalizaciones y sesgos van en coma flotante, delante. Escribe
por pantalla las dos constantes que necesita el compilador.
"""
import sys

import numpy as np
import onnx
from onnx import numpy_helper

source, target = sys.argv[1:3]
w = {t.name: numpy_helper.to_array(t).astype(np.float32) for t in onnx.load(source).graph.initializer}
floats, bytes_ = [], []


def norm(name, stats):
    """Normalización por lotes como una multiplicación y una suma."""
    gain = w[f'{name}.weight'] / np.sqrt(w[f'{stats}.running_var'] + 1e-3)
    floats.extend([gain, w[f'{name}.bias'] - w[f'{stats}.running_mean'] * gain])


def pack(k):
    """k: [salida, filas, columnas, entrada] → ocho canales de salida juntos en cada paso."""
    out = k.shape[0]
    return k.reshape(out // 8, 8, -1).transpose(0, 2, 1).ravel()


for i in range(6):
    n = str(i or '')
    k = w[f'conv{n}.weight'].transpose(0, 2, 3, 1)
    scale = np.abs(k).max((1, 2, 3)) / 127
    floats.extend([scale, w[f'conv{n}.bias']])
    bytes_.append(pack(np.round(k / scale[:, None, None, None])).astype(np.int8))
    if i < 5:
        norm(f'bn{n}', f'bn{n}')

for i in range(1, 7):
    k = w[f'up{i}.weight'].transpose(1, 2, 3, 0)
    scale = np.abs(k).max((1, 2, 3)) / 127
    if i < 6:
        floats.append(scale)
    floats.append(w[f'up{i}.bias'])
    # Punto par: filas 3 y 1 del filtro; impar: 4, 2 y 0.
    for rows in ([3, 1], [4, 2, 0]):
        for cols in ([3, 1], [4, 2, 0]):
            part = k[:, rows][:, :, cols]
            if i < 6:
                bytes_.append(pack(np.round(part / scale[:, None, None, None])).astype(np.int8))
            else:
                floats.append(part.ravel())
    # bn5…bn9 comparten medias con las de bajada (bn4…bn), tal y como viene el modelo.
    norm(f'bn{i + 4}', 'bn10' if i == 6 else f'bn{5 - i or ""}')

floats.extend([w['up7.weight'].reshape(2, 16).ravel(), w['up7.bias']])
head = np.concatenate([np.ravel(f) for f in floats]).astype('<f4')
body = np.concatenate(bytes_)
data = head.tobytes() + body.tobytes()
data += b'\0' * (-len(data) % 4)
open(target, 'wb').write(data)
print(f'-DFLOAT_COUNT={len(head)} -DWEIGHT_BYTES={len(data)}')
