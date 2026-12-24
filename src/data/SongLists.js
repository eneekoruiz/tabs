/**
 * @file SongLists.js
 * @description Las listas que vienen hechas. Cada una empieza por canciones elegidas a mano y sigue con las
 * que la biblioteca tiene marcadas para esa situación, de más a menos conocidas.
 */
import { MARK } from './Library.js';
import { songs } from './SongSearch.js';

export const SONG_LISTS = [
  {
    id: 'fogata', name: 'Fogata', about: 'Pocos acordes y estribillos que se sabe todo el mundo.', filter: { pack: 'fogata' },
    songs: [
      ['Wonderwall', 'Oasis'], ['La Flaca', 'Jarabe De Palo'], ["Knockin' on Heaven's Door", 'Bob Dylan'], ['Zombie', 'The Cranberries'], ['Soldadito Marinero', 'Fito y Fitipaldis'],
      ['Let It Be', 'The Beatles'], ['La Chica de Ayer', 'Nacha Pop'], ['Stand By Me', 'Ben E. King'], ['Me Gustas Tu', 'Manu Chao'],
      ['Have You Ever Seen the Rain', 'Creedence Clearwater Revival'], ['Clavado en un Bar', 'Maná'], ['Riptide', 'Vance Joy'], ['La Camisa Negra', 'Juanes'],
      ['No Woman No Cry', 'Bob Marley'], ['Lamento Boliviano', 'Los Enanitos Verdes'], ['Take Me Home, Country Roads', 'John Denver'], ['De Música Ligera', 'Soda Stereo'],
      ['Sweet Home Alabama', 'Lynyrd Skynyrd'], ['Insurrección', 'El Último De La Fila'], ["I'm Yours", 'Jason Mraz'], ['Rayando el Sol', 'Maná'], ['Losing My Religion', 'R.E.M.'],
      ['Color Esperanza 2020', 'Diego Torres'], ['Ho Hey', 'The Lumineers'], ['Creep', 'Radiohead'], ['Hey There Delilah', "Plain White T's"], ['Flaca', 'Andrés Calamaro'],
      ['A Horse With No Name', 'America'], ['Devuélveme a mi chica', 'Hombres G'], ['Three Little Birds', 'Bob Marley'], ['Limón y Sal', 'Julieta Venegas'],
      ['House Of The Rising Sun', 'The Animals'], ['Y Nos Dieron las Diez', 'Joaquín Sabina'], ['Brown Eyed Girl', 'Van Morrison'], ['Sin Ti No Soy Nada', 'Amaral'],
      ['Redemption Song', 'Bob Marley'], ['Por la Boca Vive el Pez', 'Fito y Fitipaldis'], ['Hallelujah', 'Jeff Buckley'], ['Corazón Partío', 'Alejandro Sanz'],
      ['Bad Moon Rising', 'Creedence Clearwater Revival'], ['La Bamba', 'Los Lobos'], ['Leaving on a Jet Plane', 'John Denver'], ['Standby', 'Extremoduro'],
      ['Twist and Shout', 'The Beatles'], ['Labios Compartidos', 'Maná'], ['Hey Jude', 'The Beatles'], ['Good Riddance (Time of Your Life)', 'Green Day'],
      ['Rosas', 'La Oreja de Van Gogh'], ['Counting Stars', 'OneRepublic'], ['Lucha de Gigantes', 'Nacha Pop'], ['Perfect', 'Ed Sheeran'], ['Me Cuesta Tanto Olvidarte', 'Mecano'],
      ['Yellow', 'Coldplay'], ['Cadillac solitario', 'Loquillo Y Los Trogloditas'], ['Jolene', 'Dolly Parton'], ['La Muralla Verde', 'Los Enanitos Verdes'],
      ['Proud Mary', 'Creedence Clearwater Revival'], ['Bella Ciao', 'Tradicional'], ['Viva La Vida', 'Coldplay'], ['Mediterraneo', 'Joan Manuel Serrat'],
      ["Free Fallin'", 'John Mayer'], ['El Universo Sobre Mí', 'Amaral'], ['Ring of Fire', 'Johnny Cash'], ['Aserejé', 'Las Ketchup'], ['Fast Car', 'Tracy Chapman'],
      ['All I Want Is You', 'U2'], ['Oye Mi Amor', 'Maná'], ['Love Yourself', 'Justin Bieber'], ['Nada Valgo Sin Tu Amor', 'Juanes'], ['Dust in the Wind', 'Kansas'],
      ['Cielito Lindo', 'Tradicional'], ['Budapest', 'George Ezra'],
    ],
  },
  {
    id: 'espanol', name: 'En español', about: 'Rock, pop y cantautores de aquí y de allí.', filter: { spanish: true, chords: true },
    songs: [
      ['La Flaca', 'Jarabe De Palo'], ['Entre Dos Tierras', 'Heroes Del Silencio'], ['De Música Ligera', 'Soda Stereo'], ['Clavado en un Bar', 'Maná'],
      ['La Chica de Ayer', 'Nacha Pop'], ['Standby', 'Extremoduro'], ['Soldadito Marinero', 'Fito y Fitipaldis'], ['Persiana Americana', 'Soda Stereo'],
      ['Insurrección', 'El Último De La Fila'], ['Lamento Boliviano', 'Los Enanitos Verdes'], ['Cadillac solitario', 'Loquillo Y Los Trogloditas'], ['Flaca', 'Andrés Calamaro'],
      ['La Chispa Adecuada', 'Heroes Del Silencio'], ['Maldito Duende', 'Heroes Del Silencio'], ['Y Nos Dieron las Diez', 'Joaquín Sabina'], ['19 Días y 500 Noches', 'Joaquín Sabina'],
      ['Matador', 'Los Fabulosos Cadillacs'], ['Oye Mi Amor', 'Maná'], ['En el Muelle de San Blas', 'Maná'], ['Rayando el Sol', 'Maná'], ['Labios Compartidos', 'Maná'],
      ['Vivir Sin Aire', 'Maná'], ['Mariposa Traicionera', 'Maná'], ['Por la Boca Vive el Pez', 'Fito y Fitipaldis'], ['Antes de que Cuente Diez', 'Fito y Fitipaldis'],
      ['La Casa por el Tejado', 'Fito y Fitipaldis'], ['Whisky barato', 'Fito y Fitipaldis'], ['Rojitas las Orejas', 'Fito y Fitipaldis'], ['So Payaso', 'Extremoduro'],
      ['Salir', 'Extremoduro'], ['Golfa', 'Extremoduro'], ['Jesucristo García', 'Extremoduro'], ['Si Te Vas', 'Extremoduro'], ['Devuélveme a mi chica', 'Hombres G'],
      ['Venezia', 'Hombres G'], ['Te quiero', 'Hombres G'], ['Lucha de Gigantes', 'Nacha Pop'], ['Sin Documentos', 'Los Rodriguez'], ['Para No Olvidar', 'Los Rodriguez'],
      ['Veneno en la Piel', 'Radio Futura'], ['Mediterraneo', 'Joan Manuel Serrat'], ['Depende', 'Jarabe De Palo'], ['Bonito', 'Jarabe De Palo'], ['Agua', 'Jarabe De Palo'],
      ['Grita', 'Jarabe De Palo'], ['El Lado Oscuro', 'Jarabe De Palo'], ['Sin Ti No Soy Nada', 'Amaral'], ['Días de Verano', 'Amaral'], ['Moriría por Vos', 'Amaral'],
      ['El Universo Sobre Mí', 'Amaral'], ['Rosas', 'La Oreja de Van Gogh'], ['La Playa', 'La Oreja de Van Gogh'], ['Puedes Contar Conmigo', 'La Oreja de Van Gogh'],
      ['20 de Enero', 'La Oreja de Van Gogh'], ['Jueves', 'La Oreja de Van Gogh'], ['Zapatillas', 'El Canto Del Loco'], ['La Madre de José', 'El Canto Del Loco'],
      ['Besos', 'El Canto Del Loco'], ['Princesas', 'Pereza'], ['Todo', 'Pereza'], ['Lady Madrid', 'Pereza'], ['Vasos Vacíos', 'Los Fabulosos Cadillacs'], ['Eres', 'Café Tacvba'],
      ['La Ingrata', 'Café Tacvba'], ['Las Flores', 'Café Tacvba'], ['Viento', 'Caifanes'], ['La Negra Tomasa - Bilongo', 'Caifanes'], ['En la Ciudad de la Furia', 'Soda Stereo'],
      ['Cuando Pase el Temblor', 'Soda Stereo'], ['Trátame Suavemente', 'Soda Stereo'], ['Signos', 'Soda Stereo'], ['Crimen', 'Gustavo Cerati'], ['11 y 6', 'Fito Paez'],
      ['Mariposa Tecknicolor', 'Fito Paez'], ['El Amor Después del Amor', 'Fito Paez'], ['La Muralla Verde', 'Los Enanitos Verdes'], ['Me Gustas Tu', 'Manu Chao'],
      ['Bongo Bong', 'Manu Chao'], ['Hijo de la Luna', 'Mecano'], ['Mujer Contra Mujer', 'Mecano'], ['Me Cuesta Tanto Olvidarte', 'Mecano'], ['Bienvenidos', 'Miguel Ríos'],
      ['A quién le importa', 'Alaska Y Dinarama'], ['Cien Gaviotas', 'Duncan Dhu'], ['En Algún Lugar', 'Duncan Dhu'], ['A un minuto de ti', 'Mikel Erentxun'],
      ['Copenhague', 'Vetusta Morla'], ['Valiente', 'Vetusta Morla'], ['Maldita Dulzura', 'Vetusta Morla'], ['Promesas que no valen nada', 'Los Piratas'],
    ],
  },
  {
    id: 'clasicos', name: 'Clásicos', about: 'Las que llevan décadas sonando.', filter: { pack: 'clasicos' },
    songs: [
      ['Stairway to Heaven', 'Led Zeppelin'], ['Hotel California', 'Eagles'], ['Bohemian Rhapsody', 'Queen'], ['Sultans of Swing', 'Dire Straits'],
      ['Smoke on the Water', 'Deep Purple'], ['Back in Black', 'AC/DC'], ['Highway to Hell', 'AC/DC'], ["Sweet Child O' Mine", "Guns N' Roses"],
      ["(I Can't Get No) Satisfaction", 'The Rolling Stones'], ['Paint It Black', 'The Rolling Stones'], ['Come Together', 'The Beatles'], ['Johnny B. Goode', 'Chuck Berry'],
      ['Dreams', 'Fleetwood Mac'], ['Go Your Own Way', 'Fleetwood Mac'], ['Every Breath You Take', 'The Police'], ['Roxanne', 'The Police'], ['With or Without You', 'U2'],
      ['One', 'U2'], ["Livin' On A Prayer", 'Bon Jovi'], ['Africa', 'TOTO'], ['Take on Me', 'a-ha'], ['Billie Jean', 'Michael Jackson'], ['Superstition', 'Stevie Wonder'],
      ["Don't Stop Me Now", 'Queen'], ['Crazy Little Thing Called Love', 'Queen'], ['I Want to Break Free', 'Queen'], ['American Pie', 'Don McLean'], ['Wind of Change', 'Scorpions'],
      ['Light My Fire', 'The Doors'], ['Purple Haze', 'Jimi Hendrix'], ['Hey Joe', 'Jimi Hendrix'], ['All Along the Watchtower', 'Jimi Hendrix'], ['Born To Run', 'Bruce Springsteen'],
      ['Dancing In the Dark', 'Bruce Springsteen'], ['Eye of the Tiger', 'Survivor'], ['The Final Countdown', 'Europe'], ['Jailhouse Rock', 'Elvis Presley'],
      ['Suspicious Minds', 'Elvis Presley'], ['Comfortably Numb', 'Pink Floyd'], ['Time', 'Pink Floyd'], ['Smells Like Teen Spirit', 'Nirvana'], ['Come As You Are', 'Nirvana'],
      ['Under the Bridge', 'Red Hot Chili Peppers'], ['Californication', 'Red Hot Chili Peppers'], ['Basket Case', 'Green Day'], ['Black', 'Pearl Jam'], ['Alive', 'Pearl Jam'],
      ['Enter Sandman', 'Metallica'], ['Paranoid', 'Black Sabbath'], ['Born To Be Wild', 'Steppenwolf'], ['Walk This Way', 'Aerosmith'], ['Dream On', 'Aerosmith'],
      ['More Than a Feeling', 'Boston'], ['Carry On Wayward Son', 'Kansas'], ['Heart of Gold', 'Neil Young'], ['Old Man', 'Neil Young'], ['Layla', 'Derek & The Dominos'],
      ['Wonderful Tonight', 'Eric Clapton'], ['Like a Rolling Stone', 'Bob Dylan'], ['Space Oddity', 'David Bowie'], ['Heroes', 'David Bowie'],
      ['Should I Stay Or Should I Go', 'The Clash'], ['London Calling', 'The Clash'], ["Boys Don't Cry", 'The Cure'], ['Everybody Wants To Rule The World', 'Tears For Fears'],
      ["Don't You (Forget About Me)", 'Simple Minds'], ['Uptown Girl', 'Billy Joel'], ['Karma Chameleon', 'Culture Club'], ['Time After Time', 'Cyndi Lauper'],
      ['Careless Whisper', 'George Michael'], ['Jump', 'Van Halen'], ["Summer of '69", 'Bryan Adams'], ['Mrs. Robinson', 'Simon & Garfunkel'],
      ["California Dreamin'", 'The Mamas & The Papas'], ['San Francisco (Be Sure to Wear Some Flowers In Your Hair)', 'Scott McKenzie'], ['Whole Lotta Love', 'Led Zeppelin'],
      ['Black Dog', 'Led Zeppelin'],
    ],
  },
  {
    id: 'acustico', name: 'Acústico', about: 'Para una guitarra sola y una voz cerca.', filter: { pack: 'acustico' },
    songs: [
      ['Blackbird', 'The Beatles'], ['Tears in Heaven', 'Eric Clapton'], ['Hallelujah', 'Jeff Buckley'], ['Fast Car', 'Tracy Chapman'], ['Let Her Go', 'Passenger'],
      ['More Than Words', 'Extreme'], ['Wish You Were Here', 'Pink Floyd'], ['Dust in the Wind', 'Kansas'], ['The A Team', 'Ed Sheeran'], ['Aunque no te pueda ver', 'Alex Ubago'],
      ['Landslide', 'Fleetwood Mac'], ['Nothing Else Matters', 'Metallica'], ['Hasta la Raíz', 'Natalia Lafourcade'], ['Better Together', 'Jack Johnson'], ['Patience', "Guns N' Roses"],
      ['The Sound of Silence', 'Simon & Garfunkel'], ['Heather', 'Conan Gray'], ['Thinking Out Loud', 'Ed Sheeran'], ['Eres', 'Café Tacvba'], ['Banana Pancakes', 'Jack Johnson'],
      ['Angie', 'The Rolling Stones'], ['The Night We Met', 'Lord Huron'], ['Entra en Mi Vida', 'Sin Bandera'], ['Father And Son', 'Cat Stevens'], ['Iris', 'The Goo Goo Dolls'],
      ['Photograph', 'Ed Sheeran'], ['Te Vi Venir', 'Sin Bandera'], ["Say You Won't Let Go", 'James Arthur'], ['Cardigan', 'Taylor Swift'], ['Disfruto', 'Carla Morrison'],
      ['The Scientist', 'Coldplay'], ['Make You Feel My Love', 'Adele'], ['Chasing Cars', 'Snow Patrol'], ['Sparks', 'Coldplay'], ['Eres Tú', 'Carla Morrison'],
      ['Behind Blue Eyes', 'The Who'], ["The Blower's Daughter", 'Damien Rice'], ['Ophelia', 'The Lumineers'], ['Here Comes The Sun', 'The Beatles'],
      ['Come Away With Me', 'Norah Jones'], ['Lo Que Construimos', 'Natalia Lafourcade'], ['Cherry Wine', 'Hozier'], ['Stay With Me', 'Sam Smith'], ['Shape of My Heart', 'Sting'],
      ['Fields of Gold', 'Sting'], ['Wild Horses', 'The Rolling Stones'], ['Upside Down', 'Jack Johnson'], ['In My Life', 'The Beatles'], ['Lover', 'Taylor Swift'],
      ['The Boxer', 'Simon & Garfunkel'], ['Something in the Orange', 'Zach Bryan'], ['Me Enamora', 'Juanes'], ['Jueves', 'La Oreja de Van Gogh'], ['Fade Into You', 'Mazzy Star'],
      ["Can't Help Falling in Love", 'Elvis Presley'], ['Someone You Loved', 'Lewis Capaldi'], ['Stop Crying Your Heart Out', 'Oasis'], ['No Surprises', 'Radiohead'],
      ['Slow Dancing in a Burning Room', 'John Mayer'], ['Your Body Is a Wonderland', 'John Mayer'], ['Pink Moon', 'Nick Drake'],
    ],
  },
  {
    id: 'piano', name: 'Piano bar', about: 'Baladas, standards y boleros para acompañar al piano.', filter: { pack: 'piano' },
    songs: [
      ['Piano Man', 'Billy Joel'], ['Let It Be', 'The Beatles'], ['Imagine', 'John Lennon'], ['Your Song', 'Elton John'], ['Someone Like You', 'Adele'], ['All of Me', 'John Legend'],
      ['My Way', 'Frank Sinatra'], ['Tiny Dancer', 'Elton John'], ['Bridge Over Troubled Water', 'Simon & Garfunkel'], ['A Thousand Years', 'Christina Perri'],
      ['Hijo de la Luna', 'Mecano'], ['Rocket Man', 'Elton John'], ['The Scientist', 'Coldplay'], ['Clocks', 'Coldplay'], ['Fix You', 'Coldplay'],
      ['Fly Me To The Moon', 'Frank Sinatra'], ['What a Wonderful World', 'Louis Armstrong'], ['Georgia on My Mind', 'Ray Charles'], ['Besame Mucho', 'Luis Miguel'],
      ['Contigo En La Distancia', 'Luis Miguel'], ['La Mentira', 'Luis Miguel'], ['Hit the Road Jack', 'Ray Charles'], ['Feeling Good', 'Nina Simone'], ['At Last', 'Etta James'],
      ["Don't Know Why", 'Norah Jones'], ['Vienna', 'Billy Joel'], ['Bohemian Rhapsody', 'Queen'], ['Somebody to Love', 'Queen'], ['Hey Jude', 'The Beatles'],
      ['Yesterday', 'The Beatles'], ["Can't Help Falling in Love", 'Elvis Presley'], ['Unchained Melody', 'The Righteous Brothers'], ['The Way You Look Tonight', 'Frank Sinatra'],
      ['L-O-V-E', 'Nat King Cole'], ['Skyfall', 'Adele'], ['When I Was Your Man', 'Bruno Mars'], ['My Immortal', 'Evanescence'], ['Stay', 'Rihanna'],
      ['A Thousand Miles', 'Vanessa Carlton'], ['Mad World', 'Gary Jules'], ['Lean on Me', 'Bill Withers'], ['I Will Always Love You', 'Whitney Houston'],
      ['Life on Mars?', 'David Bowie'], ['Changes', 'David Bowie'], ['I Will Survive', 'Gloria Gaynor'], ['Dancing Queen', 'ABBA'], ['The Winner Takes It All', 'ABBA'],
      ['Lose You to Love Me', 'Selena Gomez'], ['Autumn Leaves', 'Nat King Cole'], ['¿Quieres Ser Mi Amante?', 'Camilo Sesto'], ['El Reloj', 'Luis Miguel'],
      ['Goodbye Yellow Brick Road', 'Elton John'], ['Candle in the Wind', 'Elton John'], ['Just the Way You Are', 'Billy Joel'], ["She's Always a Woman", 'Billy Joel'],
      ['Theme from New York, New York', 'Frank Sinatra'], ["That's Life", 'Frank Sinatra'], ['Smile', 'Nat King Cole'], ['Unforgettable', 'Nat King Cole'],
      ['The Long And Winding Road', 'The Beatles'], ['Home', 'Michael Bublé'], ['Sway', 'Michael Bublé'], ['Falling', 'Harry Styles'], ['drivers license', 'Olivia Rodrigo'],
      ['Total Eclipse of the Heart', 'Bonnie Tyler'], ['How Deep Is Your Love', 'Bee Gees'], ['Lo Dudo', 'José José'], ['Volcán', 'José José'],
    ],
  },
  {
    id: 'navidad', name: 'Navidad', about: 'Villancicos y las de todos los diciembres.', filter: { pack: 'navidad' },
    songs: [
      ['Noche de paz', 'Tradicional'], ['Last Christmas', 'Wham!'], ['Los peces en el río', 'Tradicional'], ['All I Want for Christmas Is You', 'Mariah Carey'],
      ['Campana sobre campana', 'Tradicional'], ['Feliz Navidad', 'José Feliciano'], ['Jingle Bell Rock', 'Bobby Helms'], ['La Marimorena', 'Tradicional'],
      ['Happy Xmas (War Is Over)', 'John Lennon'], ['Hacia Belén va una burra', 'Tradicional'], ['Jingle Bells', 'Tradicional'],
      ['Let It Snow! Let It Snow! Let It Snow!', 'Frank Sinatra'], ['Ay del chiquirritín', 'Tradicional'], ["It's Beginning to Look a Lot Like Christmas", 'Perry Como'],
      ['Santa Claus Llegó a La Ciudad', 'Luis Miguel'], ['Pastores, venid', 'Tradicional'], ['Dime, Niño, ¿de quién eres?', 'Tradicional'], ['Silent Night', 'Tradicional'],
      ['Navidad Sin Ti', 'Los Bukis'], ['Fum, fum, fum', 'Tradicional'], ['We Wish You a Merry Christmas', 'Tradicional'], ['Blue Christmas', 'Elvis Presley'],
      ['Una pandereta suena', 'Tradicional'], ["It's the Most Wonderful Time of the Year", 'Andy Williams'], ['Adeste fideles', 'Tradicional'],
      ['Have Yourself A Merry Little Christmas', 'Frank Sinatra'], ['A la nanita nana', 'Tradicional'], ['Santa Tell Me', 'Ariana Grande'], ['Tutaina', 'Tradicional'],
      ['Rudolph The Red-Nosed Reindeer', 'Dean Martin'], ['Alegría, alegría, alegría', 'Tradicional'], ['Please Come Home For Christmas', 'Eagles'],
      ['Olentzero joan zaigu', 'Tradicional'], ['A Holly Jolly Christmas', 'Burl Ives'], ['O Holy Night', 'Tradicional'], ['O Come, All Ye Faithful', 'Tradicional'],
      ['Christmas (Baby Please Come Home)', 'Darlene Love'], ['Joy to the World', 'Tradicional'], ['Snowman', 'Sia'], ['Winter Wonderland', 'Darlene Love'],
      ['Deck the Halls', 'Tradicional'], ['Step Into Christmas', 'Elton John'], ['Hark! The Herald Angels Sing', 'Tradicional'], ['The First Noel', 'Tradicional'],
      ['Christmas Time', 'Bryan Adams'], ['Llegó la Navidad', 'Ozuna'], ['Christmas Tree Farm', 'Taylor Swift'], ["Santa Claus Is Comin' to Town", 'Frank Sinatra'],
      ['Away in a Manger', 'Tradicional'], ['Frosty The Snowman', 'Ella Fitzgerald'], ['Mele Kalikimaka (Merry Christmas)', 'Bing Crosby'], ['Auld Lang Syne', 'Tradicional'],
    ],
  },
];

/** Las canciones de una lista: primero las elegidas y después las demás. */
export function listSongs(id, limit = 60) {
  const { songs: titles, filter } = SONG_LISTS.find(list => list.id === id); const mark = MARK[filter.pack || 'spanish'];
  const chosen = titles.map(([title, artist]) => songs.find(title, artist)).filter(Boolean);
  const isChosen = new Set(chosen.map(song => song.catalogId)); const marked = chosen.filter(song => song.marks & mark).length;
  const rest = songs.search({ ...filter, limit: limit + chosen.length });
  return { songs: [...chosen, ...rest.songs.filter(song => !isChosen.has(song.catalogId))].slice(0, limit), total: chosen.length + rest.total - marked };
}

/** Las listas en el orden en que se enseñan: en Navidad, la suya es la primera; el resto del año no sale. */
export function listsForToday(today = new Date()) {
  const month = today.getMonth(); const day = today.getDate();
  const isChristmas = (month === 10 && day >= 25) || month === 11 || (month === 0 && day <= 6);
  const [christmas, others] = [SONG_LISTS.filter(list => list.id === 'navidad'), SONG_LISTS.filter(list => list.id !== 'navidad')];
  return isChristmas ? [...christmas, ...others] : others;
}
