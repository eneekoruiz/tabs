/*
 * Quita la voz de un trozo de canción. Es la red «vocals» de Spleeter (2 pistas, de Deezer) escrita
 * a mano para WebAssembly: 12 KB en vez de los 14 MB de un motor de redes de uso general, y tan
 * ligera de memoria que en un móvil caben dos trabajando a la vez.
 *
 * Se le da un trozo de 512 fotogramas (11,9 s) en estéreo a 44,1 kHz y devuelve:
 *   - la música sin la voz, en 16 bits, ya fundida para encajar con el trozo de antes y el de después;
 *   - la voz sola, en mono a 11 kHz, para saber cuándo y qué se canta.
 *
 * Los pesos (voice.bin) y este módulo los prepara scripts/voice/build.sh.
 */
#include <wasm_simd128.h>

typedef v128_t V;
typedef signed char i8;
#define add wasm_f32x4_add
#define sub wasm_f32x4_sub
#define mul wasm_f32x4_mul
#define load wasm_v128_load
#define store wasm_v128_store
#define dup wasm_v128_load32_splat
#define all(x) wasm_f32x4_splat(x)
#define API(name) __attribute__((export_name(#name))) name
/* Los navegadores solo cambian una función por su versión rápida cuando se la vuelve a llamar. Por
 * eso el trabajo va en funciones cortas que se llaman miles de veces, y no en una sola larguísima. */
#define OFTEN __attribute__((noinline))
#define MATH(name) __attribute__((import_module("math"), import_name(#name))) double name(double)
MATH(sin);
MATH(cos);

enum { FRAMES = 512, BANDS = 1024, SIZE = 4096, HOP = 1024, LENGTH = FRAMES * HOP + SIZE, SPAN = FRAMES * HOP };
enum { LAYERS = 6, MAX_RUN = 5 * 5 * 256 };

/* ---------------------------------------------------------------- memoria */

static const int DOWN[LAYERS + 1] = { 2, 16, 32, 64, 128, 256, 512 }; /* canales al bajar */
static const int UP_IN[LAYERS] = { 512, 512, 256, 128, 64, 32 };
static const int UP_OUT[LAYERS] = { 256, 128, 64, 32, 16, 1 };

/* Entrada de cada capa de subida, con un punto de margen: lo que dejó la bajada y lo que sube. */
static float up0[10 * 18 * 512], up1[18 * 34 * 512], up2[34 * 66 * 256], up3[66 * 130 * 128], up4[130 * 258 * 64], up5[258 * 514 * 32];
static float *const UP[LAYERS] = { up0, up1, up2, up3, up4, up5 };
static float act[259 * 515 * 16];          /* entrada de cada capa de bajada, con su margen */
static float last[518 * 1030];             /* salida de la última subida, con tres de margen */
static float mask[FRAMES * BANDS * 2];     /* qué parte de cada banda es voz, por canal */
static float unpacked[MAX_RUN * 8];        /* ocho canales de pesos, en coma flotante */

static float pcm[2][LENGTH], music[2][LENGTH], voice[LENGTH / 4 + SIZE];
static short out[SPAN * 2];
static float window[SIZE], shortWindow[SIZE / 4], cosine[SIZE], sine[SIZE];
static V zr[SIZE], zi[SIZE], tr[SIZE], ti[SIZE], vr[SIZE / 4], vi[SIZE / 4];
static float weights[WEIGHT_BYTES / 4 + 4];

float *API(input)(int channel) { return pcm[channel]; }
short *API(output)(void) { return out; }
float *API(vocals)(void) { return voice; }
float *API(weight)(void) { return weights; }
float *API(net_input)(void) { return act; }
float *API(net_output)(void) { return mask; }

/* ---------------------------------------------------------------- red */

/*
 * El corazón de todo: cuatro puntos de salida y ocho canales de golpe. Cada punto suma R filas de
 * L valores seguidos de la entrada, cada uno por su peso.
 */
static inline void kernel(const float *in, int row, int R, int L, int dx, const float *w, V b0, V b1, float *o, int ox) {
  V a0 = b0, a1 = b1, c0 = b0, c1 = b1, d0 = b0, d1 = b1, e0 = b0, e1 = b1;
  for (int r = 0; r < R; r++) {
    const float *p = in + r * row, *end = p + L;
    for (; p < end; p++, w += 8) {
      const V w0 = load(w), w1 = load(w + 4);
      V x = dup(p);
      a0 = add(a0, mul(x, w0)); a1 = add(a1, mul(x, w1));
      x = dup(p + dx);
      c0 = add(c0, mul(x, w0)); c1 = add(c1, mul(x, w1));
      x = dup(p + 2 * dx);
      d0 = add(d0, mul(x, w0)); d1 = add(d1, mul(x, w1));
      x = dup(p + 3 * dx);
      e0 = add(e0, mul(x, w0)); e1 = add(e1, mul(x, w1));
    }
  }
  store(o, a0); store(o + 4, a1); o += ox;
  store(o, c0); store(o + 4, c1); o += ox;
  store(o, d0); store(o + 4, d1); o += ox;
  store(o, e0); store(o + 4, e1);
}

/* Pesos guardados en 8 bits: se pasan a coma flotante de ocho en ocho canales, justo antes de usarlos. */
static OFTEN void unpack(const i8 *q, const float *scale, int count) {
  const V s0 = load(scale), s1 = load(scale + 4);
  for (int i = 0; i < count; i++, q += 8) {
    const V x = wasm_i16x8_load8x8(q);
    store(unpacked + i * 8, mul(wasm_f32x4_convert_i32x4(wasm_i32x4_extend_low_i16x8(x)), s0));
    store(unpacked + i * 8 + 4, mul(wasm_f32x4_convert_i32x4(wasm_i32x4_extend_high_i16x8(x)), s1));
  }
}

typedef struct { const float *in; int row, R, L, dy, dx; float *out; int oy, ox, H, W, C; } Job;

static OFTEN void stripe(const Job *j, int y, const float *bias, int c) {
  const V b0 = load(bias + c), b1 = load(bias + c + 4);
  for (int x = 0; x < j->W; x += 4) kernel(j->in + y * j->dy + x * j->dx, j->row, j->R, j->L, j->dx, unpacked, b0, b1, j->out + y * j->oy + x * j->ox + c, j->ox);
}

static void convolve(Job j, const i8 *q, const float *scale, const float *bias) {
  const int count = j.R * j.L;
  for (int c = 0; c < j.C; c += 8) {
    unpack(q + (long)c * count, scale + c, count);
    for (int y = 0; y < j.H; y++) stripe(&j, y, bias, c);
  }
}

static OFTEN float dot(const float *in, int row, int R, int L, const float *w) {
  V a = all(0), b = a;
  for (int r = 0; r < R; r++, in += row)
    for (int i = 0; i < L; i += 8, w += 8) { a = add(a, mul(load(in + i), load(w))); b = add(b, mul(load(in + i + 4), load(w + 4))); }
  a = add(a, b);
  return wasm_f32x4_extract_lane(a, 0) + wasm_f32x4_extract_lane(a, 1) + wasm_f32x4_extract_lane(a, 2) + wasm_f32x4_extract_lane(a, 3);
}

static void zero(float *p, long n) { const V z = all(0); long i = 0; for (; i + 4 <= n; i += 4) store(p + i, z); for (; i < n; i++) p[i] = 0; }

/* Normaliza lo que ha salido de bajar y lo deja, con su margen, como entrada de la capa siguiente. */
static OFTEN void activateRow(const float *p, int ox, int W, int C, const float *s, const float *t, float *o) {
  const V leak = all(.2f), none = all(0);
  zero(o, C); o += C;
  for (int x = 0; x < W; x++, o += C, p += ox)
    for (int c = 0; c < C; c += 4) { const V v = add(mul(load(p + c), load(s + c)), load(t + c)); store(o + c, wasm_v128_bitselect(v, mul(v, leak), wasm_f32x4_gt(v, none))); }
  zero(o, 2 * C);
}
static void activate(const float *raw, int oy, int ox, int H, int W, int C, const float *s, const float *t) {
  const int row = (W + 3) * C;
  zero(act, row); zero(act + (H + 1) * row, 2 * row);
  for (int y = 0; y < H; y++) activateRow(raw + y * oy, ox, W, C, s, t, act + (y + 1) * row);
}

/* Y lo que ha salido de subir. */
static OFTEN void rectify(float *p, int ox, int W, int C, const float *s, const float *t) {
  const V none = all(0);
  for (int x = 0; x < W; x++, p += ox) for (int c = 0; c < C; c += 4) store(p + c, add(mul(wasm_f32x4_max(load(p + c), none), load(s + c)), load(t + c)));
}

static inline V expo(V x) { /* e^x, con el error de un float */
  x = wasm_f32x4_min(wasm_f32x4_max(x, all(-87.f)), all(87.f));
  const V n = wasm_f32x4_nearest(mul(x, all(1.44269504088896341f)));
  x = sub(sub(x, mul(n, all(.693359375f))), mul(n, all(-2.12194440e-4f)));
  V p = all(1.9875691500e-4f);
  p = add(mul(p, x), all(1.3981999507e-3f)); p = add(mul(p, x), all(8.3334519073e-3f)); p = add(mul(p, x), all(4.1665795894e-2f));
  p = add(mul(p, x), all(1.6666665459e-1f)); p = add(mul(p, x), all(5.0000001201e-1f));
  p = add(add(mul(mul(p, x), x), x), all(1.f));
  return mul(p, wasm_i32x4_shl(wasm_i32x4_add(wasm_i32x4_trunc_sat_f32x4(n), wasm_i32x4_splat(127)), 23));
}

/* La última capa: de cada punto y sus vecinos, qué parte es voz en cada canal. */
static OFTEN void decide(int y, const float *w, const float *bias) {
  const int row = BANDS + 6;
  const V one = all(1.f);
  for (int x = 0; x < BANDS; x += 4) {
    const float *p = last + y * row + x; /* centro en +3,+3; el filtro mira cada dos puntos */
    V a = all(bias[0]), b = all(bias[1]);
    for (int i = 0; i < 16; i++) { const V v = load(p + (i >> 2) * 2 * row + (i & 3) * 2); a = add(a, mul(v, all(w[i]))); b = add(b, mul(v, all(w[16 + i]))); }
    a = wasm_f32x4_div(one, add(one, expo(wasm_f32x4_neg(a)))); b = wasm_f32x4_div(one, add(one, expo(wasm_f32x4_neg(b))));
    store(mask + (y * BANDS + x) * 2, wasm_i32x4_shuffle(a, b, 0, 4, 1, 5)); store(mask + (y * BANDS + x) * 2 + 4, wasm_i32x4_shuffle(a, b, 2, 6, 3, 7));
  }
}

static const float *take(const float **at, int n) { const float *p = *at; *at += n; return p; }

/* `act` trae la fuerza de cada banda de los 512 fotogramas; deja en `mask` qué parte es voz. */
void API(separate)(void) {
  const float *f = weights;
  const i8 *q = (const i8 *)(weights + FLOAT_COUNT);

  for (int k = 0; k < LAYERS; k++) {
    const int in = DOWN[k], C = DOWN[k + 1], H = FRAMES >> (k + 1), W = BANDS >> (k + 1), u = LAYERS - 1 - k;
    const int row = (2 * W + 3) * in, ox = UP_IN[u], oy = (W + 2) * ox;
    const float *scale = take(&f, C), *bias = take(&f, C);
    float *raw = UP[u] + oy + ox;
    convolve((Job){ act, row, 5, 5 * in, 2 * row, 2 * in, raw, oy, ox, H, W, C }, q, scale, bias);
    q += 25L * in * C;
    if (k < LAYERS - 1) { const float *s = take(&f, C), *t = take(&f, C); activate(raw, oy, ox, H, W, C, s, t); }
  }

  for (int k = 0; k < LAYERS; k++) {
    const int in = UP_IN[k], C = UP_OUT[k], H = 8 << k, W = 16 << k, row = (W + 2) * in, end = k == LAYERS - 1;
    const int ox = end ? 1 : UP_IN[k + 1], oy = end ? 2 * W + 6 : (2 * W + 2) * ox;
    float *o = end ? last + 3 * oy + 3 : UP[k + 1] + oy + ox + C;
    const float *scale = end ? 0 : take(&f, C), *bias = take(&f, C);
    /* Al subir al doble, los puntos pares y los impares usan trozos distintos del mismo filtro. */
    for (int py = 0; py < 2; py++) for (int px = 0; px < 2; px++) {
      const int R = 2 + py, L = (2 + px) * in;
      float *to = o + py * oy + px * ox;
      if (end) {
        const float *w = take(&f, R * L);
        for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) to[2 * (y * oy + x)] = dot(UP[k] + y * row + x * in, row, R, L, w) + bias[0];
      } else {
        convolve((Job){ UP[k], row, R, L, row, in, to, 2 * oy, 2 * ox, H, W, C }, q, scale, bias);
        q += (long)R * L * C;
      }
    }
    const float *s = take(&f, C), *t = take(&f, C);
    /* La última capa tiene un solo canal: se recorre como si fueran cuatro puntos seguidos. */
    float s4[4], t4[4];
    if (end) { store(s4, all(s[0])); store(t4, all(t[0])); }
    for (int y = 0; y < 2 * H; y++) { if (end) rectify(o + y * oy, 4, W / 2, 4, s4, t4); else rectify(o + y * oy, ox, 2 * W, C, s, t); }
  }

  const float *w = take(&f, 32), *bias = take(&f, 2);
  for (int y = 0; y < FRAMES; y++) decide(y, w, bias);
}

/* ---------------------------------------------------------------- sonido */

/*
 * Transformada de Fourier de cuatro señales a la vez (n = 1024 o 4096). Con el canal izquierdo en la
 * parte real y el derecho en la imaginaria, salen los dos canales de cuatro fotogramas de una vez.
 * Deja el resultado en *re, *im: es uno de los dos pares de memoria que recibe.
 */
static OFTEN void fourier(V **re, V **im, V *sr, V *si, int n) {
  const int table = SIZE / n;
  V *xr = *re, *xi = *im, *yr = sr, *yi = si;
  for (int m = n, s = 1; m > 1; m /= 4, s *= 4) {
    const int q1 = m / 4, step = table * (n / m);
    for (int p = 0; p < q1; p++) {
      const V c1 = all(cosine[p * step]), s1 = all(sine[p * step]), c2 = all(cosine[2 * p * step]), s2 = all(sine[2 * p * step]), c3 = all(cosine[3 * p * step]), s3 = all(sine[3 * p * step]);
      for (int q = 0; q < s; q++) {
        const int i = q + s * p, o = q + s * 4 * p, d = s * q1;
        const V ar = xr[i], ai = xi[i], br = xr[i + d], bi = xi[i + d], cr = xr[i + 2 * d], ci = xi[i + 2 * d], dr = xr[i + 3 * d], di = xi[i + 3 * d];
        const V pr = add(ar, cr), pi = add(ai, ci), mr = sub(ar, cr), mi = sub(ai, ci), qr = add(br, dr), qi = add(bi, di);
        const V jr = sub(di, bi), ji = sub(br, dr); /* i·(b − d) */
        yr[o] = add(pr, qr); yi[o] = add(pi, qi);
        const V ur = sub(mr, jr), ui = sub(mi, ji), vr_ = sub(pr, qr), vi_ = sub(pi, qi), wr = add(mr, jr), wi = add(mi, ji);
        yr[o + s] = add(mul(ur, c1), mul(ui, s1)); yi[o + s] = sub(mul(ui, c1), mul(ur, s1));
        yr[o + 2 * s] = add(mul(vr_, c2), mul(vi_, s2)); yi[o + 2 * s] = sub(mul(vi_, c2), mul(vr_, s2));
        yr[o + 3 * s] = add(mul(wr, c3), mul(wi, s3)); yi[o + 3 * s] = sub(mul(wi, c3), mul(wr, s3));
      }
    }
    V *t = xr; xr = yr; yr = t; t = xi; xi = yi; yi = t;
  }
  *re = xr; *im = xi;
}

void API(prepare)(void) {
  const double turn = 6.283185307179586 / SIZE;
  for (int i = 0; i < SIZE; i++) { cosine[i] = (float)cos(turn * i); sine[i] = (float)sin(turn * i); window[i] = (float)(.5 - .5 * cos(turn * i)); }
  for (int i = 0; i < SIZE / 4; i++) shortWindow[i] = window[i * 4];
}

/* Cuatro fotogramas seguidos de los dos canales, en frecuencias. */
static OFTEN void analyse(int frame, V **re, V **im) {
  const float *l = pcm[0] + frame * HOP, *r = pcm[1] + frame * HOP;
  for (int i = 0; i < SIZE; i++) {
    const V w = dup(window + i);
    zr[i] = mul(w, wasm_f32x4_make(l[i], l[i + HOP], l[i + 2 * HOP], l[i + 3 * HOP]));
    zi[i] = mul(w, wasm_f32x4_make(r[i], r[i + HOP], r[i + 2 * HOP], r[i + 3 * HOP]));
  }
  *re = zr; *im = zi;
  fourier(re, im, tr, ti, SIZE);
}

typedef struct { V lr, li, rr, ri; } Pair;
static inline Pair channels(const V *re, const V *im, int k) {
  const int m = (SIZE - k) & (SIZE - 1);
  const V half = all(.5f);
  return (Pair){ mul(add(re[k], re[m]), half), mul(sub(im[k], im[m]), half), mul(add(im[k], im[m]), half), mul(sub(re[m], re[k]), half) };
}

/* Parte de la banda que se queda como música. Se resta un poco más de voz de la que dice la red:
 * medido con 50 canciones, quita 1,5 dB más y casi no toca lo demás. Por debajo de 75 Hz no hay voz. */
#define BITE 1.15f
#define LOWEST 7
#define SURE 900 /* de aquí hacia arriba la red ve menos: las bandas que no mira siguen a estas */
#define SURE_END 1000

/* Funde el principio y el final con los trozos vecinos, que se pisan 64 fotogramas. */
#define EDGE (4 * HOP)
#define FADE (56 * HOP)
static inline float fade(int t, int first, int final) {
  float g = 1;
  if (!first && t < EDGE + FADE) g = t <= EDGE ? 0 : (float)(t - EDGE) / FADE;
  if (!final && t >= SPAN - 64 * HOP) { const int u = t - (SPAN - 64 * HOP); g = u <= EDGE ? 1 : u >= EDGE + FADE ? 0 : 1 - (float)(u - EDGE) / FADE; }
  return g;
}

/* El trozo entero: `first` y `final` dicen si no hay nada antes o después con lo que fundirlo. */
void API(run)(int first, int final) {
  const int row = (BANDS + 3) * 2;
  V *re, *im;
  zero(act, (FRAMES + 3) * row);
  for (int t = 0; t < FRAMES; t += 4) {
    analyse(t, &re, &im);
    float *o = act + (t + 1) * row + 2;
    for (int k = 0; k < BANDS; k++, o += 2) {
      const Pair p = channels(re, im, k);
      const V l = wasm_f32x4_sqrt(add(mul(p.lr, p.lr), mul(p.li, p.li))), r = wasm_f32x4_sqrt(add(mul(p.rr, p.rr), mul(p.ri, p.ri)));
      const V a = wasm_i32x4_shuffle(l, r, 0, 4, 1, 5), b = wasm_i32x4_shuffle(l, r, 2, 6, 3, 7);
      wasm_v128_store64_lane(o, a, 0); wasm_v128_store64_lane(o + row, a, 1); wasm_v128_store64_lane(o + 2 * row, b, 0); wasm_v128_store64_lane(o + 3 * row, b, 1);
    }
  }
  separate();

  zero(music[0], LENGTH); zero(music[1], LENGTH); zero(voice, LENGTH / 4 + SIZE);
  const V bite = all(BITE), one = all(1), none = all(0), half = all(.5f);
  for (int t = 0; t < FRAMES; t += 4) {
    const float *g = mask + t * BANDS * 2;
    V hl = none, hr = none, gl = none, gr = none;
    #define GAINS(k) { const float *a = g + (k) * 2, *b = a + BANDS * 2, *c = b + BANDS * 2, *d = c + BANDS * 2; gl = wasm_f32x4_make(a[0], b[0], c[0], d[0]); gr = wasm_f32x4_make(a[1], b[1], c[1], d[1]); }
    #define KEEP(x) wasm_f32x4_max(none, sub(one, mul(bite, x)))
    for (int k = SURE; k < SURE_END; k++) { GAINS(k) hl = add(hl, KEEP(gl)); hr = add(hr, KEEP(gr)); }
    hl = mul(hl, all(1.f / (SURE_END - SURE))); hr = mul(hr, all(1.f / (SURE_END - SURE)));

    analyse(t, &re, &im);
    for (int k = 0; k <= SIZE / 2; k++) {
      const Pair p = channels(re, im, k);
      const int m = (SIZE - k) & (SIZE - 1);
      V kl = hl, kr = hr;
      if (k < BANDS) {
        GAINS(k)
        kl = k < LOWEST ? one : KEEP(gl); kr = k < LOWEST ? one : KEEP(gr);
        if (k < SIZE / 8) { /* la voz sola, en mono y con un cuarto de las muestras */
          const V a = mul(add(mul(p.lr, gl), mul(p.rr, gr)), half), b = mul(add(mul(p.li, gl), mul(p.ri, gr)), half);
          vr[k] = a; vi[k] = b; if (k) { vr[SIZE / 4 - k] = a; vi[SIZE / 4 - k] = wasm_f32x4_neg(b); }
        }
      }
      const V lr = mul(p.lr, kl), li = mul(p.li, kl), rr = mul(p.rr, kr), ri = mul(p.ri, kr);
      re[k] = sub(lr, ri); im[k] = add(li, rr);
      re[m] = add(lr, ri); im[m] = sub(rr, li);
    }
    /* Con la parte real y la imaginaria cambiadas, la misma cuenta deshace la transformada. */
    V *a = im, *b = re;
    fourier(&a, &b, re == zr ? tr : zr, re == zr ? ti : zi, SIZE);
    const float level = 1.f / (1.5f * SIZE);
    float *l = music[0] + t * HOP, *r = music[1] + t * HOP;
    for (int i = 0; i < SIZE; i++) {
      const V w = all(window[i] * level), x = mul(b[i], w), y = mul(a[i], w);
      l[i] += wasm_f32x4_extract_lane(x, 0); l[i + HOP] += wasm_f32x4_extract_lane(x, 1); l[i + 2 * HOP] += wasm_f32x4_extract_lane(x, 2); l[i + 3 * HOP] += wasm_f32x4_extract_lane(x, 3);
      r[i] += wasm_f32x4_extract_lane(y, 0); r[i + HOP] += wasm_f32x4_extract_lane(y, 1); r[i + 2 * HOP] += wasm_f32x4_extract_lane(y, 2); r[i + 3 * HOP] += wasm_f32x4_extract_lane(y, 3);
    }
    vr[SIZE / 8] = vi[SIZE / 8] = none;
    V *c = vi, *d = vr;
    fourier(&c, &d, zi, zr, SIZE / 4);
    float *v = voice + t * HOP / 4;
    for (int i = 0; i < SIZE / 4; i++) {
      const V x = mul(d[i], all(shortWindow[i] * level));
      v[i] += wasm_f32x4_extract_lane(x, 0); v[i + HOP / 4] += wasm_f32x4_extract_lane(x, 1); v[i + HOP / 2] += wasm_f32x4_extract_lane(x, 2); v[i + 3 * HOP / 4] += wasm_f32x4_extract_lane(x, 3);
    }
  }

  const float *l = music[0] + SIZE / 2, *r = music[1] + SIZE / 2, *v = voice + SIZE / 8;
  for (int i = 0; i < SPAN; i++) {
    const float gain = fade(i, first, final) * 32767.f;
    const V x = wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_nearest(wasm_f32x4_make(l[i] * gain, r[i] * gain, 0, 0)));
    wasm_v128_store32_lane(out + i * 2, wasm_i16x8_narrow_i32x4(x, x), 0);
  }
  for (int i = 0; i < SPAN / 4; i++) voice[i] = v[i] * fade(i * 4, first, final);
}
