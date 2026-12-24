/**
 * Las piezas que vienen con el profesor de piano, de menos a más. Todas son tradicionales o de dominio público, con
 * arreglos propios escritos para dos manos. Cómo se escriben: `readHand` en `PianoPiece.js`.
 */
const twice = text => `${text} | ${text}`;

const STAR_A = ['C4 C4 G4 G4 | A4 A4 G4/2 | F4 F4 E4 E4 | D4 D4 C4/2', 'C3/4 | F3/2 C3/2 | F3/2 C3/2 | G3/2 C3/2'];
const STAR_B = ['G4 G4 F4 F4 | E4 E4 D4/2', 'C3/2 F3/2 | C3/2 G3/2'];
const ODE_A = 'E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4';
const ODE_A_END = `${ODE_A} | D4/1.5 C4/.5 C4/2`;
const ODE_LEFT = 'C3/4 | G3/4 | C3/4 | G3/2 C3/2';
const BELLS = 'E4 E4 E4/2 | E4 E4 E4/2 | E4 G4 C4/1.5 D4/.5 | E4/4 | F4 F4 F4/1.5 F4/.5 | F4 E4 E4 E4/.5 E4/.5';
const BELLS_LEFT = 'C3/4 | C3/4 | C3/4 | C3/4 | F3/4 | C3/4';
const MINUET = 'D5 G4/.5 A4/.5 B4/.5 C5/.5 | D5 G4 G4 | E5 C5/.5 D5/.5 E5/.5 F#5/.5 | G5 G4 G4 | C5 D5/.5 C5/.5 B4/.5 A4/.5 | B4 C5/.5 B4/.5 A4/.5 G4/.5';
const ELISE = 'E5/.25 D#5/.25 | E5/.25 D#5/.25 E5/.25 B4/.25 D5/.25 C5/.25 | A4/.5 -/.25 C4/.25 E4/.25 A4/.25 | B4/.5 -/.25';
const ELISE_LEFT = '-/.5 | -/1.5 | A2/.25 E3/.25 A3/.25 -/.75 | E2/.25 E3/.25 G#3/.25 -/.75';

export const PIANO_LESSONS = Object.freeze([
  { id: 'cinco-notas', title: 'Tus primeras cinco notas', artist: 'Ejercicio', level: 1, about: 'Un dedo para cada tecla, sin mover la mano', tempo: 80, beatsPerBar: 4,
    right: 'C4 D4 E4 F4 | G4 F4 E4 D4 | C4 E4 D4 F4 | E4 G4 F4 D4 | C4/4' },
  { id: 'oda-a-la-alegria', title: 'Oda a la alegría', artist: 'Ludwig van Beethoven', level: 1, about: 'Casi todo son notas vecinas', tempo: 100, beatsPerBar: 4,
    right: `${ODE_A} | E4/1.5 D4/.5 D4/2 | ${ODE_A_END} | D4 D4 E4 C4 | D4 E4/.5 F4/.5 E4 C4 | D4 E4/.5 F4/.5 E4 D4 | C4 D4 G3/2 | ${ODE_A_END}`,
    left: `C3/4 | G3/4 | C3/4 | G3/4 | ${ODE_LEFT} | G2/4 | G2/4 | G2/4 | A2/2 G2/2 | ${ODE_LEFT}` },
  { id: 'estrellita', title: 'Estrellita, ¿dónde estás?', artist: 'Tradicional', level: 1, about: 'La primera con las dos manos', tempo: 92, beatsPerBar: 4,
    right: `${STAR_A[0]} | ${twice(STAR_B[0])} | ${STAR_A[0]}`, left: `${STAR_A[1]} | ${twice(STAR_B[1])} | ${STAR_A[1]}` },
  { id: 'cuatro-acordes', title: 'Los cuatro acordes del pop', artist: 'Ejercicio', level: 2, about: 'Do, Sol, La menor y Fa: con ellos se tocan cientos de canciones', tempo: 76, beatsPerBar: 4,
    right: twice('C4+E4+G4/2 C4+E4+G4/2 | B3+D4+G4/2 B3+D4+G4/2 | C4+E4+A4/2 C4+E4+A4/2 | C4+F4+A4/2 C4+F4+A4/2'), left: twice('C3/4 | G2/4 | A2/4 | F2/4') },
  { id: 'jingle-bells', title: 'Jingle Bells', artist: 'James Lord Pierpont', level: 2, about: 'El estribillo, con cinco dedos', tempo: 116, beatsPerBar: 4,
    right: `${BELLS} | E4 D4 D4 E4 | D4/2 G4/2 | ${BELLS} | G4 G4 F4 D4 | C4/4`, left: `${BELLS_LEFT} | D3/4 | G3/4 | ${BELLS_LEFT} | G3/4 | C3/4` },
  { id: 'cumpleanos', title: 'Cumpleaños feliz', artist: 'Tradicional', level: 2, about: 'Para la próxima tarta', tempo: 104, beatsPerBar: 3,
    right: 'G4/.75 G4/.25 | A4 G4 C5 | B4/2 G4/.75 G4/.25 | A4 G4 D5 | C5/2 G4/.75 G4/.25 | G5 E5 C5 | B4 A4 F5/.75 F5/.25 | E5 C5 D5 | C5/3',
    left: '-/1 | C3/3 | G3/3 | G3/3 | C3/3 | C3/3 | F3/3 | C3/2 G3/1 | C3/3' },
  { id: 'noche-de-paz', title: 'Noche de paz', artist: 'Franz Xaver Gruber', level: 2, about: 'Despacio y con la izquierda en acordes', tempo: 84, beatsPerBar: 3,
    right: 'G4/1.5 A4/.5 G4 | E4/3 | G4/1.5 A4/.5 G4 | E4/3 | D5/2 D5 | B4/3 | C5/2 C5 | G4/3 | A4/2 A4 | C5/1.5 B4/.5 A4 | G4/1.5 A4/.5 G4 | E4/3 | A4/2 A4 | C5/1.5 B4/.5 A4 | G4/1.5 A4/.5 G4 | E4/3 | D5/2 D5 | F5/1.5 D5/.5 B4 | C5/3 | E5/3 | C5 G4 E4 | G4/1.5 F4/.5 D4 | C4/3',
    left: [...'CCCCGGCCFFCCFFCCGGCCCGC'].map(root => ({ C: 'C3+E3+G3/3', G: 'B2+D3+G3/3', F: 'C3+F3+A3/3' })[root]).join(' | ') },
  { id: 'canon', title: 'Canon en Re', artist: 'Johann Pachelbel', level: 3, about: 'Ocho notas de la izquierda que se repiten siempre', tempo: 72, beatsPerBar: 4,
    right: 'F#5/2 E5/2 | D5/2 C#5/2 | B4/2 A4/2 | B4/2 C#5/2 | D5/2 C#5/2 | B4/2 A4/2 | G4/2 F#4/2 | G4/2 E4/2 | D4 F#4 A4 G4 | F#4 D4 F#4 E4 | D4 B3 D4 A4 | G4 B4 A4 G4 | F#4/4',
    left: `${twice('D3/2 A2/2 | B2/2 F#2/2 | G2/2 D2/2 | G2/2 A2/2')} | D3/2 A2/2 | B2/2 F#2/2 | G2/2 D2/2 | G2/2 A2/2 | D3/4` },
  { id: 'minueto', title: 'Minueto en Sol', artist: 'Christian Petzold', level: 3, about: 'Las dos manos se contestan', tempo: 104, beatsPerBar: 3,
    right: `${MINUET} | F#4 G4/.5 A4/.5 B4/.5 G4/.5 | A4/3 | ${MINUET} | A4 B4/.5 A4/.5 G4/.5 F#4/.5 | G4/3`,
    left: 'G3+B3+D4/2 A3 | B3/3 | C4/3 | B3/3 | A3/3 | G3/3 | D4 B3 G3 | D4 D3/.5 C4/.5 B3/.5 A3/.5 | B3/2 A3 | G3 B3 G3 | C4/3 | B3 C4/.5 B3/.5 A3/.5 G3/.5 | A3/2 F#3 | G3/2 B3 | C4 D4 D3 | G3/2 G2' },
  { id: 'para-elisa', title: 'Para Elisa', artist: 'Ludwig van Beethoven', level: 3, about: 'El comienzo, el que conoce todo el mundo', tempo: 66, beatsPerBar: 1.5,
    right: `${ELISE} E4/.25 G#4/.25 B4/.25 | C5/.5 -/.25 E4/.25 ${ELISE} E4/.25 C5/.25 B4/.25 | A4/1.5`,
    left: `${ELISE_LEFT} | A2/.25 E3/.25 A3/.25 -/.75 | -/1.5 | ${ELISE_LEFT.split(' | ').slice(2).join(' | ')} | A2/.25 E3/.25 A3/1` },
]);

export const LEVELS = { 1: 'Para empezar', 2: 'Cuando ya sale', 3: 'Con más manos' };
