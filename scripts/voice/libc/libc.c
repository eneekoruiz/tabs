/*
 * Lo justo de la biblioteca de C para compilar Shine sin instalar wasi-libc. Un codificador por
 * módulo y por canción: la memoria se pide y no se devuelve, se va entera con el hilo.
 */
#include <stdlib.h>
#include <string.h>

extern unsigned char __heap_base;
static size_t top;

void *malloc(size_t n) {
  if (!top) top = (size_t)&__heap_base;
  const size_t at = ((top + 15) & ~(size_t)15) + 16; /* delante, cuánto se pidió */
  const size_t have = (size_t)__builtin_wasm_memory_size(0) << 16;
  if (at + n > have && __builtin_wasm_memory_grow(0, (at + n - have + 65535) >> 16) == (size_t)-1) return NULL;
  top = at + n;
  ((size_t *)at)[-1] = n;
  return (void *)at;
}
void free(void *p) { (void)p; }
void *calloc(size_t count, size_t size) { void *p = malloc(count * size); return p ? memset(p, 0, count * size) : NULL; }
void *realloc(void *p, size_t n) {
  void *q = malloc(n);
  if (p && q) { const size_t old = ((size_t *)p)[-1]; memcpy(q, p, old < n ? old : n); }
  return q;
}
void *memcpy(void *to, const void *from, size_t n) { unsigned char *a = to; const unsigned char *b = from; while (n--) *a++ = *b++; return to; }
void *memmove(void *to, const void *from, size_t n) {
  unsigned char *a = to; const unsigned char *b = from;
  if (a < b) while (n--) *a++ = *b++;
  else while (n--) a[n] = b[n];
  return to;
}
void *memset(void *to, int c, size_t n) { unsigned char *a = to; while (n--) *a++ = (unsigned char)c; return to; }
size_t strlen(const char *s) { size_t n = 0; while (s[n]) n++; return n; }
int strcmp(const char *a, const char *b) { while (*a && *a == *b) a++, b++; return *(const unsigned char *)a - *(const unsigned char *)b; }
