/**
 * @file BandStyles.js
 * @description Qué toca cada músico según el estilo. Las tomas de batería y de guitarra son
 * interpretaciones reales (assets/band/patterns.json); aquí solo se dice cuáles pegan con cada
 * estilo y en qué momento de la canción entra cada instrumento.
 */

// Tomas de batería por estilo. `calm` para estrofas (charles cerrado) y `full` para estribillos
// (plato o charles abierto). Se elige la de tempo más parecido al de la canción.
const POP_CALM = ['ballad60', 'ballad65', 'ballad75', 'soul80', 'soul86', 'pop90', 'pop93', 'pop100', 'pop105', 'soul105', 'rock120', 'pop120', 'pop132', 'pop138', 'rock135'];
const POP_FULL = ['ballad60', 'ballad65', 'ballad75', 'soul80', 'soft83', 'pop90r', 'pop93', 'pop100r', 'pop105r', 'rock120r', 'pop120', 'rock120b', 'pop132', 'pop138b', 'punk144'];
const ROCK_CALM = ['ballad60', 'ballad75', 'pop90', 'pop93', 'pop100', 'pop105', 'rock120', 'rock135', 'pop138', 'motown148'];
const ROCK_FULL = ['ballad60', 'ballad75', 'pop90r', 'pop100r', 'pop105r', 'rock120r', 'rock120b', 'rock135', 'punk144'];

const STRUMS = ['strum84', 'strum85', 'strum90', 'strum98', 'strum100', 'strum107', 'strum117', 'strum117b', 'strum130', 'strum148', 'strum148b'];
const PICKS = ['pick68', 'pick85', 'pick88', 'pick98', 'pick100', 'pick107'];
const DRIVES = ['drive85', 'drive90', 'drive117', 'drive130', 'drive142'];

/**
 * parts: músicos en orden. `from`/`to` = energía (0–1) entre la que tocan.
 */
export const BAND_STYLES = Object.freeze({
  acustica: {
    label: 'Acústica', hint: 'Guitarra acústica, bajo y percusión de mano', kit: 'studio',
    parts: [
      { play: 'guitar', inst: 'steel', takes: PICKS, to: .58, pan: -.18 },
      { play: 'guitar', inst: 'steel', takes: STRUMS, from: .58, pan: -.6 },
      { play: 'guitar', inst: 'steel', takes: STRUMS, from: .72, pan: .6, second: true },
      { play: 'bass', inst: 'bass', line: 'soft', from: .42 },
      { play: 'shaker', from: .5 },
      { play: 'drums', calm: POP_CALM, full: POP_CALM, from: .74, hush: .8 },
      { play: 'piano', line: 'pads', from: .8 },
    ],
  },
  balada: {
    label: 'Balada', hint: 'Piano, cuerdas y batería suave', kit: 'studio',
    parts: [
      { play: 'piano', line: 'ballad' },
      { play: 'bass', inst: 'bass', line: 'soft', from: .44 },
      { play: 'drums', calm: POP_CALM, full: POP_FULL, from: .5, hush: .66 },
      { play: 'guitar', inst: 'steel', takes: PICKS, from: .55, to: .75, pan: .4 },
      { play: 'guitar', inst: 'steel', takes: STRUMS, from: .75, pan: .55 },
      { play: 'strings', from: .62 },
    ],
  },
  pop: {
    label: 'Pop', hint: 'Acústica, piano, bajo y batería', kit: 'studio',
    parts: [
      { play: 'drums', calm: POP_CALM, full: POP_FULL, from: .4, hush: .5 },
      { play: 'bass', inst: 'bass', line: 'kick', from: .4 },
      { play: 'guitar', inst: 'steel', takes: STRUMS, pan: -.55 },
      { play: 'guitar', inst: 'steel', takes: STRUMS, from: .74, pan: .6, second: true },
      { play: 'piano', line: 'pop', from: .55 },
      { play: 'strings', from: .84 },
      { play: 'tambourine', from: .78 },
    ],
  },
  poprock: {
    label: 'Pop rock', hint: 'Eléctrica limpia, acústica, bajo y batería', kit: 'rock',
    parts: [
      { play: 'drums', calm: ROCK_CALM, full: ROCK_FULL, from: .4 },
      { play: 'bass', inst: 'bassrock', line: 'kick', from: .4 },
      { play: 'guitar', inst: 'strat', takes: DRIVES, to: .72, pan: .45 },
      { play: 'guitar', inst: 'steel', takes: STRUMS, pan: -.5 },
      { play: 'crunch', from: .72, takes: DRIVES, pan: .75, level: .8 },
      { play: 'organ', from: .8 },
      { play: 'tambourine', from: .82 },
    ],
  },
  rock: {
    label: 'Rock', hint: 'Dos guitarras con distorsión, bajo y batería', kit: 'rock',
    parts: [
      { play: 'drums', calm: ROCK_CALM, full: ROCK_FULL, from: .36 },
      { play: 'bass', inst: 'bassrock', line: 'eighths', from: .36 },
      { play: 'guitar', inst: 'strat', takes: DRIVES, to: .62, pan: -.4 },
      { play: 'crunch', from: .5, takes: DRIVES, pan: -.8 },
      { play: 'crunch', from: .66, takes: DRIVES, pan: .8, second: true },
    ],
  },
  funk: {
    label: 'Funk y disco', hint: 'Guitarra rítmica, bajo con octavas y órgano', kit: 'studio',
    parts: [
      { play: 'drums', calm: ['soul80', 'soul86', 'hiphop87', 'soul105', 'disco120', 'disco137'], full: ['soul80', 'soul86', 'soul105', 'disco120', 'disco137'], from: .3 },
      { play: 'bass', inst: 'bass', line: 'funk', from: .3 },
      { play: 'guitar', inst: 'strat', takes: ['funk97', 'funk98', 'funk108', 'funk112', 'funk119'], pan: .5, high: true, tight: true },
      { play: 'organ', from: .6 },
      { play: 'piano', line: 'pop', from: .78 },
      { play: 'tambourine', from: .7 },
    ],
  },
  soul: {
    label: 'Soul', hint: 'Órgano, piano, guitarra limpia y batería', kit: 'studio',
    parts: [
      { play: 'drums', calm: ['ballad65', 'soul80', 'soul86', 'hiphop87', 'soul105', 'motown148'], full: ['ballad65', 'soul80', 'soul86', 'pop100r', 'soul105', 'motown148'], from: .36 },
      { play: 'bass', inst: 'bass', line: 'kick', from: .3 },
      { play: 'piano', line: 'ballad', to: .7 },
      { play: 'piano', line: 'pop', from: .7 },
      { play: 'organ', from: .45 },
      { play: 'guitar', inst: 'strat', takes: ['funk97', 'funk98', 'strum98', 'strum84'], from: .5, pan: .5, high: true, tight: true },
      { play: 'strings', from: .85 },
    ],
  },
  folk: {
    label: 'Folk y country', hint: 'Bajo y rasgueo alternos, batería de tren', kit: 'studio',
    parts: [
      { play: 'guitar', inst: 'steel', takes: ['boom84', 'boom107', 'folk100'], pan: -.35 },
      { play: 'guitar', inst: 'steel', takes: STRUMS, from: .7, pan: .55, second: true },
      { play: 'bass', inst: 'bass', line: 'two', from: .4 },
      { play: 'drums', calm: ['train90', 'train114'], full: ['train90', 'train114'], from: .5 },
      { play: 'piano', line: 'pop', from: .85 },
    ],
  },
  rumba: {
    label: 'Rumba', hint: 'Dos españolas, bajo y percusión', kit: 'studio',
    parts: [
      { play: 'guitar', inst: 'nylon', hand: 'rumba', pan: -.5 },
      { play: 'guitar', inst: 'nylon', hand: 'rumba', from: .6, pan: .55, second: true },
      { play: 'bass', inst: 'bass', line: 'tumbao', from: .38 },
      { play: 'shaker', from: .38 },
      { play: 'drums', calm: ['latin118', 'pop105'], full: ['latin118', 'pop105r'], from: .62, hush: .7 },
    ],
  },
  latina: {
    label: 'Bossa y latina', hint: 'Española, bajo y percusión ligera', kit: 'studio',
    parts: [
      { play: 'guitar', inst: 'nylon', takes: ['bossa119', 'bossa129'], pan: -.3 },
      { play: 'bass', inst: 'bass', line: 'bossa', from: .3 },
      { play: 'drums', calm: ['bossa127'], full: ['bossa127', 'latin118'], from: .36 },
      { play: 'shaker', from: .5 },
      { play: 'piano', line: 'pads', from: .7 },
    ],
  },
  reggae: {
    label: 'Reggae', hint: 'Guitarra al contratiempo, órgano y bajo al frente', kit: 'studio',
    parts: [
      { play: 'drums', calm: ['reggae64', 'reggae78'], full: ['reggae64', 'reggae78'], from: .2 },
      { play: 'bass', inst: 'bass', line: 'reggae', from: .2 },
      { play: 'guitar', inst: 'strat', hand: 'skank', pan: .45, high: true, tight: true },
      { play: 'organ', line: 'bubble', from: .4 },
      { play: 'piano', line: 'skank', from: .55 },
    ],
  },
  blues: {
    label: 'Blues y swing', hint: 'Todo con balanceo de tresillo', kit: 'studio', swing: true,
    parts: [
      { play: 'drums', calm: ['shuffle96', 'shuffle115', 'swing110'], full: ['shuffle96r', 'shuffle115', 'swing110'], from: .3 },
      { play: 'bass', inst: 'bass', line: 'walk', from: .3 },
      { play: 'guitar', inst: 'strat', takes: DRIVES, pan: .4 },
      { play: 'piano', line: 'pop', from: .5 },
      { play: 'organ', from: .75 },
    ],
  },
});

export const STYLE_IDS = Object.freeze(Object.keys(BAND_STYLES));

const plain = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^the /, '').replace(/[^a-z0-9]+/g, ' ').trim();

// El estilo con el que se conoce a cada artista. Es un punto de partida: en la canción se cambia con un toque.
const ARTISTS = {
  acustica: 'Bob Dylan|James Taylor|Cat Stevens|John Mayer|Jack Johnson|Jason Mraz|Simon & Garfunkel|Tracy Chapman|Neil Young|Ed Sheeran|Zach Bryan|Joaquín Sabina|Indigo Girls|Don McLean|Dan Fogelberg|Jackson Browne|America|Bread|Ingrid Michaelson|George Harrison|Iwan Fals|Christy Moore|Pablo Alborán|Kansas|Manuel Carrasco|Freddie Aguilar',
  balada: 'Adele|Celine Dion|Whitney Houston|Mariah Carey|Barbra Streisand|Air Supply|Carpenters|Andrea Bocelli|Il Divo|Josh Groban|Luis Miguel|Sam Smith|Christina Perri|John Legend|Alicia Keys|Lana Del Rey|Billie Eilish|Engelbert Humperdinck|Cliff Richard|Don Moen|Hillsong|Hillsong United|Israel Houghton|Evanescence|Enya|Elton John|Billy Joel|Bette Midler|Idina Menzel|Aiza Seguerra|Erik Santos|Gary Valenciano|Alejandro Sanz|Chayanne|David Pomeranz|Lorde|Olivia Rodrigo|Keane|Il Divo|Aled Jones|Children|Annie|Beauty And The Beast|High School Musical|Carol Banawa|Ariel Rivera|Hozier|SZA|Christmas Songs',
  poprock: 'Coldplay|Bruce Springsteen|Bryan Adams|Tom Petty|Fleetwood Mac|Eagles|The Eagles|Don Henley|Heart|Oasis|Blur|R.E.M.|U2|The Cranberries|Snow Patrol|The Police|Sting|INXS|Counting Crows|Everclear|Cheap Trick|Bob Seger|Dire Straits|The Beatles|The Rolling Stones|Creedence Clearwater Revival|Hombres G|El Canto del Loco|Amaral|Izal|Love of Lesbian|Vetusta Morla|Duncan Dhu|Los Secretos|Nacha Pop|Jarabe de Palo|Los Rodríguez|Andrés Calamaro|Fito Páez|Los Enanitos Verdes|Soda Stereo|Babasónicos|Café Tacvba|Leiva|Pereza|Fito & Fitipaldis|Enrique Bunbury|Radio Futura|Crowded House|Hollies|Faces|Fastball|OneRepublic|Paramore|Avril Lavigne|Kings of Leon|The Killers|The Strokes|Arctic Monkeys|Weezer|Panic! At The Disco|My Chemical Romance|Fall Out Boy|Imagine Dragons|David Bowie|Electric Light Orchestra|Genesis|Doobie Brothers|Grateful Dead|Allman Brothers Band|Lynyrd Skynyrd|Dave Matthews Band|Elvis Costello|Pink Floyd|Radiohead|Morat|La Oreja de Van Gogh|The Neighbourhood|Tame Impala|Dewa 19|Imago|Eppu Normaali|Toto|Journey|Alan Parsons Project|Ian Hunter|Guided By Voices|Housemartins|Beautiful South|The Jam|Mecano',
  rock: 'Aerosmith|Iggy Pop|Foo Fighters|Bon Jovi|Iron Maiden|Deep Purple|Helloween|Clash|The Clash|Incubus|Green Day|Alice Cooper|HIM|Black Sabbath|Cinderella|Def Leppard|Face To Face|Guns N\' Roses|Dream Theater|Extreme|Alice In Chains|Europe|Foreigner|Faith No More|Grand Funk Railroad|Red Hot Chili Peppers|Nirvana|Linkin Park|AC/DC|Led Zeppelin|Blink-182|Free|Death|Metallica|Extremoduro|Marea|Slipknot|Pearl Jam|Queen|System Of A Down|Avenged Sevenfold|Ozzy Osbourne|Muse|The Offspring|Ramones|Judas Priest|Scorpions|The Who|KISS|Van Halen|The Smashing Pumpkins|Los Suaves|Molotov|Korn|Soundgarden|The Black Keys|Platero y Tú|Boston|Survivor|Barricada|Héroes del Silencio|Iron Butterfly|Doors|Cake|Devo|Frank Zappa|Eddie Cochran|Everlast',
  funk: 'Chaka Khan|Donna Summer|Bee Gees|Gloria Gaynor|Bruno Mars|Michael Jackson|Isley Brothers|Incognito|Diana Ross|Boney M.|Dua Lipa|ABBA|Stevie Wonder|Culture Club|Freestyle|Gino Vannelli|Lady Gaga|Doja Cat|Fatboy Slim|Kool & The Gang|Prince|Jamiroquai|Fangoria|Erasure|Depeche Mode|Human League|Gary Numan|Alphaville|Eurythmics|Howard Jones|Frankie Goes To Hollywood|Ace Of Base|Inna|Rihanna|Britney Spears|Christina Aguilera|David Guetta|Falco|Bosson',
  soul: 'Etta James|Aretha Franklin|Otis Redding|Marvin Gaye|Bill Withers|Ray Charles|Amy Winehouse|Nina Simone|Dusty Springfield|Daniel Caesar|Frank Ocean|Indiana Bible College|Israel|Divine|Fiona Apple|Chicago|The Weeknd|Beyoncé|Chris Brown|Drake|J Cole|Fabolous|Eminem|Ice Cube|Gucci Mane|Flo-Rida|Insane Clown Posse|Post Malone',
  folk: 'Alabama|George Strait|Hank Williams|Hank Williams Jr.|Hank Snow|Johnny Cash|Dolly Parton|Glen Campbell|Emmylou Harris|David Allan Coe|George Jones|Garth Brooks|Willie Nelson|John Denver|Luke Combs|Morgan Wallen|Chris Stapleton|Conway Twitty|Alison Krauss|Arlo Guthrie|Gordon Lightfoot|Great Big Sea|Mumford & Sons|The Lumineers|Faith Hill|Bryan White|George Formby|Arrogant Worms|Frankie Laine',
  rumba: 'Estopa|Melendi|Gipsy Kings|Rosalía|C. Tangana',
  latina: 'Carlos Vives|Gloria Estefan|Shakira|Juanes|Ricky Martin|Enrique Iglesias|Bad Bunny|J Balvin|Karol G|Daddy Yankee|Rauw Alejandro|Quevedo|Bizarrap|Harry Belafonte|Julieta Venegas|Los Fabulosos Cadillacs',
  reggae: 'Bob Marley|UB40|Sublime|Ska-P',
  blues: 'B.B. King|Freddie King|Stevie Ray Vaughan|Eric Clapton|Bonnie Raitt|Chuck Berry|Elvis Presley|Frank Sinatra|Dean Martin|Nat King Cole|Ella Fitzgerald|Billie Holiday|Bing Crosby|Harry Connick, Jr.|Louis Armstrong|Irving Berlin|Cole Porter|Doris Day|Andy Williams',
};
const BY_ARTIST = new Map(Object.entries(ARTISTS).flatMap(([style, list]) => list.split('|').map(name => [plain(name), style])));

// Excepciones: temas que no suenan como el resto de su artista.
const BY_SONG = new Map(Object.entries({
  'beatles let it be': 'balada', 'beatles hey jude': 'balada', 'beatles yesterday': 'acustica', 'beatles blackbird': 'acustica', 'beatles here comes the sun': 'acustica',
  'eric clapton tears in heaven': 'acustica', 'eric clapton layla': 'rock', 'eric clapton wonderful tonight': 'poprock', 'extreme more than words': 'acustica',
  'queen bohemian rhapsody': 'balada', 'queen somebody to love': 'balada', 'queen love of my life': 'balada', 'queen another one bites the dust': 'funk',
  'nirvana polly': 'acustica', 'nirvana something in the way': 'acustica', 'green day good riddance': 'acustica', 'green day wake me up when september ends': 'poprock',
  'guns n roses patience': 'acustica', 'led zeppelin stairway to heaven': 'acustica', 'pink floyd wish you were here': 'acustica', 'metallica nothing else matters': 'balada',
  'aerosmith i don t want to miss a thing': 'balada', 'scorpions wind of change': 'balada', 'radiohead creep': 'poprock', 'radiohead no surprises': 'acustica', 'oasis wonderwall': 'acustica',
  'red hot chili peppers under the bridge': 'poprock', 'red hot chili peppers californication': 'poprock', 'rolling stones angie': 'acustica', 'rolling stones wild horses': 'acustica',
  'coldplay the scientist': 'balada', 'coldplay fix you': 'balada', 'ed sheeran perfect': 'balada', 'ed sheeran shape of you': 'latina', 'ed sheeran thinking out loud': 'soul',
  'bruno mars when i was your man': 'balada', 'bruno mars just the way you are': 'pop', 'bruno mars grenade': 'pop', 'michael jackson man in the mirror': 'balada', 'michael jackson heal the world': 'balada',
  'elton john rocket man': 'balada', 'elton john crocodile rock': 'poprock', 'elton john i m still standing': 'poprock', 'billy joel piano man': 'balada', 'police every breath you take': 'poprock', 'police roxanne': 'reggae',
  'eagles hotel california': 'poprock', 'fleetwood mac landslide': 'acustica', 'jarabe de palo la flaca': 'latina', 'jarabe de palo depende': 'latina', 'lady gaga shallow': 'acustica', 'rihanna diamonds': 'pop',
}));

const GENRES = { rock: 'poprock', metal: 'rock', acoustic: 'acustica', 'r b': 'soul', urban: 'soul', latin: 'latina', indie: 'poprock', country: 'folk', ballad: 'balada', blues: 'blues', jazz: 'blues' };

/**
 * Estilo con el que arranca la banda en una canción. Manda lo que diga la ficha; después, el
 * tema concreto, el artista, el género y, si no hay nada, el tempo.
 * @returns {string} id de BAND_STYLES
 */
export function suggestStyle(song = {}, model = null) {
  if (BAND_STYLES[song.bandStyle]) return song.bandStyle;
  const artist = plain(song.artist);
  const exact = BY_SONG.get(`${artist} ${plain(song.title).replace(/ (remaster(ed)?|live|en vivo|version|acoustic|acustic[oa]).*$/, '')}`);
  if (exact) return exact;
  if (song.feel === 'pick') return 'acustica';
  if (song.feel === 'shuffle' || song.feel === 'swing') return 'blues';
  const tempo = Number(model?.tempo ?? song.tempo) || 100;
  const byArtist = BY_ARTIST.get(artist);
  if (byArtist) {
    // Los grupos de rock también tienen baladas.
    if (byArtist === 'rock' && tempo < 82) return 'poprock';
    return byArtist;
  }
  const genre = GENRES[plain(song.genre)];
  if (genre) return genre;
  return tempo < 78 ? 'balada' : 'pop';
}
