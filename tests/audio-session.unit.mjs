import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeMicrophone, describeMicrophoneProblem, openMicrophone, preparePlayback, resumeAudio } from '../src/audio/AudioSession.js';

const realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const fakeStream = () => {
  const track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
  return { getTracks: () => [track] };
};
let session, request;

beforeEach(() => {
  session = { type: 'auto' };
  request = async () => fakeStream();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { audioSession: session, mediaDevices: { getUserMedia: (...args) => request(...args) } } });
});
afterEach(() => { Object.defineProperty(globalThis, 'navigator', realNavigator); });

test('music is heard with the iPhone in silent mode', () => {
  preparePlayback();
  assert.equal(session.type, 'playback');
});

test('the microphone asks for a recording session first and gives the volume back when it closes', async () => {
  let typeWhenAsked;
  request = async () => { typeWhenAsked = session.type; return fakeStream(); };
  const stream = await openMicrophone({ audio: true });
  assert.equal(typeWhenAsked, 'play-and-record');
  preparePlayback();
  assert.equal(session.type, 'play-and-record', 'playing a backing track must not cut the open microphone');
  closeMicrophone(stream);
  assert.equal(session.type, 'playback');
  assert.equal(stream.getTracks()[0].readyState, 'ended');
});

test('a stream that ended on its own does not keep the session recording', async () => {
  const stream = await openMicrophone({ audio: true });
  stream.getTracks()[0].stop();
  preparePlayback();
  assert.equal(session.type, 'playback');
});

test('a denied permission restores playback and explains what to do on each device', async () => {
  const denied = Object.assign(new Error('no'), { name: 'NotAllowedError' });
  request = async () => { throw denied; };
  await assert.rejects(openMicrophone({ audio: true }), denied);
  assert.equal(session.type, 'playback');
  const media = { getUserMedia() {} };
  assert.match(describeMicrophoneProblem(denied, { userAgent: 'iPhone', mediaDevices: media }), /Ajustes del sitio web/);
  assert.match(describeMicrophoneProblem(denied, { userAgent: 'Linux', mediaDevices: media }), /ajustes de este sitio/);
  assert.match(describeMicrophoneProblem({ name: 'NotReadableError' }, { mediaDevices: media }), /Otra app/);
  assert.match(describeMicrophoneProblem(new TypeError('x'), {}), /Safari o Chrome/);
});

test('a resume() that never resolves does not block, and it is retried on the next change', async () => {
  let attempts = 0; const listeners = {};
  globalThis.document = { addEventListener: (name, fn) => { listeners[name] = fn; }, removeEventListener: name => { delete listeners[name]; } };
  try {
    const context = { state: 'interrupted', resume: () => { attempts += 1; return new Promise(() => {}); }, addEventListener: (name, fn) => { listeners[name] = fn; }, removeEventListener: name => { delete listeners[name]; } };
    const started = Date.now();
    await resumeAudio(context, { timeoutMs: 40 });
    assert.ok(Date.now() - started < 400);
    assert.equal(attempts, 1);
    listeners.pointerdown();
    assert.equal(attempts, 2, 'the next tap tries again');
    context.state = 'running';
    listeners.statechange();
    assert.deepEqual(Object.keys(listeners), [], 'nothing stays listening once it runs');
  } finally { delete globalThis.document; }
});

test('browsers without the audio session API work as before', async () => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => fakeStream() } } });
  preparePlayback();
  closeMicrophone(await openMicrophone({ audio: true }));
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  await assert.rejects(openMicrophone({ audio: true }), { name: 'NotSupportedError' });
});
