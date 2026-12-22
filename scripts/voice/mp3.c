/*
 * Guarda en MP3 la música que sale sin voz: 1,4 MB por minuto en vez de los 10 del WAV. Es Shine
 * (LGPL 2 o posterior, https://github.com/toots/shine) con lo justo para llamarlo desde la app.
 * Su código, tal como se ha compilado aquí, está en shine.tar.gz.
 */
#include "shine.h"

#define API(name) __attribute__((export_name(#name))) name

static int16_t pcm[2 * SHINE_MAX_SAMPLES];
static shine_t encoder;
static int written;

/* Abre un codificador estéreo y devuelve dónde se le deja cada bloque de 1.152 muestras. */
int16_t *API(open)(int rate, int kbps) {
  shine_config_t config;
  shine_set_config_mpeg_defaults(&config.mpeg);
  config.wave.channels = 2;
  config.wave.samplerate = rate;
  config.mpeg.mode = SHINE_JOINT_STEREO;
  config.mpeg.bitrate = kbps;
  config.mpeg.quality = SHINE_QUALITY_MAX;
  encoder = shine_initialise(&config);
  return encoder ? pcm : 0;
}

/* Bytes que ha dejado la última llamada (−1 si se ha quedado sin memoria). */
int API(size)(void) { return written; }
unsigned char *API(encode)(void) { return shine_encode_buffer_interleaved(encoder, pcm, &written); }
unsigned char *API(finish)(void) { return shine_flush(encoder, &written); }
/* La cabecera dice cuánto dura: así ningún reproductor añade un silencio al principio. Se escribe
 * al abrir, para guardar el sitio, y otra vez al terminar. */
unsigned char *API(header)(int samples) { return shine_info_frame(encoder, 0, samples, &written); }
