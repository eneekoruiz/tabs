/**
 * @file CreditsSheet.js
 * @description De quién es lo que suena y se ve en la app. Varias licencias piden citar al autor en
 * el propio programa. Si se añade un recurso ajeno, se apunta aquí y en el README.
 */
import { Sheet } from './Sheet.js';
import { escapeHTML } from '../utils/sanitize.js';

const CC0 = 'CC0'; const BY3 = 'CC BY 3.0'; const BY4 = 'CC BY 4.0';

/** Grupos de [qué es, de quién, licencia, enlace]. */
export const CREDITS = Object.freeze([
  ['Los instrumentos de la banda', 'Grabaciones de músicos y estudios que las comparten. Están recortadas, igualadas de volumen y comprimidas.', [
    ['Guitarra acústica', 'Martin HD-28, de Jeff Learman', CC0, 'https://github.com/sfzinstruments/Discord-SFZ-GM-Bank'],
    ['Guitarra eléctrica', 'EGFxSet, de Hegel Pedroza, Gerardo Meza e Iran R. Roman', BY4, 'https://zenodo.org/records/7044411'],
    ['Guitarra española, ukelele y órgano', 'FreePats', CC0, 'https://freepats.zenvoid.org/'],
    ['Bajos', 'Swagbass y Growlybass, de Karoryfer Samples', CC0, 'https://shop.karoryfer.com/pages/free-swagbass'],
    ['Piano', 'Salamander Grand Piano V3, de Alexander Holm', BY3, 'https://github.com/sfzinstruments/SalamanderGrandPiano'],
    ['Cuerdas', 'VSCO 2 Community Edition, de Versilian Studios', CC0, 'https://github.com/sgossner/VSCO-2-CE'],
    ['Batería', 'Virtuosity Drums, de Versilian Studios', CC0, 'https://github.com/sfzinstruments/virtuosity_drums'],
    ['Batería de rock y bombo', 'MuldjordKit, de Lars Muldjord', BY4, 'https://freepats.zenvoid.org/Percussion/acoustic-drum-kit.html'],
  ]],
  ['Cómo toca la banda', 'Ritmos y rasgueos medidos de músicos tocando, no escritos a máquina.', [
    ['Batería', 'Groove MIDI Dataset, de Google Magenta', BY4, 'https://magenta.tensorflow.org/datasets/groove'],
    ['Guitarra', 'GuitarSet, de Q. Xi, R. M. Bittner, J. Pauwels, X. Ye y J. P. Bello', BY4, 'https://zenodo.org/records/3371780'],
  ]],
  ['Los acordes', 'De cada colección solo se toman los nombres de los acordes y lo que dura cada uno, nunca la melodía ni la letra. Están pasados al formato de la app y contrastados entre sí; al pie de cada canción pone de cuál salen los suyos.', [
    ['La mayoría de las canciones', 'Chordonomicon, de S. Kantarelis, I. Liolitsas, K. Thomas, V. Lyberatos, E. Dervakos y G. Stamou', 'CC BY-NC 4.0', 'https://huggingface.co/datasets/ailsntua/Chordonomicon'],
    ['Lo que dura cada acorde', 'Lakh MIDI Dataset, de Colin Raffel («Learning-Based Methods for Comparing Sequences», tesis doctoral, 2016)', BY4, 'https://colinraffel.com/projects/lmd/'],
    ['Canciones medidas y contraste', 'Hooktheory TheoryTab, reunido por C. Donahue, J. Thickstun y P. Liang. Lo que sale de aquí se comparte con su misma licencia', 'CC BY-NC-SA 3.0', 'https://github.com/chrisdonahue/sheetsage'],
    ['Análisis hechos a mano', 'ChoCo, de J. de Berardinis, A. Meroño Peñuela, A. Poltronieri y V. Presutti, con los de McGill Billboard, Isophonics, Rolling Stone y uspop2002', BY4, 'https://github.com/smashub/choco'],
    ['Otras canciones en inglés', 'melodyGPT-song-chords, de lluccardoner', 'MIT', 'https://huggingface.co/datasets/lluccardoner/melodyGPT-song-chords-text-1'],
    ['Villancicos', 'Contrastados con The Open Hymnal Project', 'Dominio público', 'https://openhymnal.org/'],
  ]],
  ['Los datos de cada canción', 'Título, género, tempo, duración y lo conocida que es, para ordenar las búsquedas y las listas.', [
    ['Canciones de 73 países', 'spotifymusic_73countries, de VictorHu0602', 'Apache 2.0', 'https://huggingface.co/datasets/VictorHu0602/spotifymusic_73countries'],
    ['Géneros y tempos', 'spotify-tracks-dataset, de Maharshi Pandya', 'BSD', 'https://huggingface.co/datasets/maharshipandya/spotify-tracks-dataset'],
    ['Títulos y duraciones', 'almost-a-million-spotify-tracks, de Exgeds', BY4, 'https://huggingface.co/datasets/Exgeds/almost-a-million-spotify-tracks'],
    ['Canciones de 1921 a 2020', 'Spotify Dataset, de Yamaç Eren Ay', 'CDLA-Sharing 1.0', 'https://www.kaggle.com/datasets/yamaerenay/spotify-dataset-19212020-600k-tracks'],
    ['Nombres de los artistas', 'Wikidata, hecho por su comunidad', CC0, 'https://www.wikidata.org/'],
  ]],
  ['Cantar', '', [
    ['Letras con sus tiempos', 'LRCLIB, hecho por su comunidad', '', 'https://lrclib.net/'],
    ['Grabaciones para cantar y sus melodías', 'UltraStar Deluxe. La licencia de cada canción sale al cantarla', 'Creative Commons', 'https://github.com/UltraStar-Deluxe/songs'],
    ['Quitar la voz', 'Spleeter, de Deezer', 'MIT', 'https://github.com/deezer/spleeter'],
    ['Guardar en MP3', 'Shine, de Gabriel Bouvigne y colaboradores', 'LGPL 2.0', 'https://github.com/toots/shine'],
    ['Oír tu nota', 'Pitchy, de Ian Johnson', 'MIT', 'https://github.com/ianprime0509/pitchy'],
  ]],
  ['Partituras y letra de imprenta', '', [
    ['Tablaturas', 'alphaTab, de Daniel Kuschny y colaboradores', 'MPL 2.0', 'https://www.alphatab.net/'],
    ['Tipografía de los títulos', 'Fraunces, de The Fraunces Project Authors', 'OFL 1.1', 'https://github.com/undercasetype/Fraunces'],
  ]],
]);

export function openCredits({ returnFocus = null } = {}) {
  const sheet = new Sheet({ id: 'creditsSheet', className: 'credits-sheet', title: 'Créditos', subtitle: 'Quién ha hecho lo que suena aquí', closeId: 'btnCloseCredits', closeLabel: 'Cerrar créditos', returnFocus });
  sheet.body.innerHTML = CREDITS.map(([title, note, list]) => `
    <section class="credits-group">
      <h3>${escapeHTML(title)}</h3>${note ? `<p>${escapeHTML(note)}</p>` : ''}
      <dl>${list.map(([what, who, license, link]) => `
        <div><dt>${escapeHTML(what)}</dt><dd><a href="${escapeHTML(link)}" target="_blank" rel="noopener noreferrer">${escapeHTML(who)}</a>${license ? ` <span>${escapeHTML(license)}</span>` : ''}</dd></div>`).join('')}
      </dl>
    </section>`).join('');
  return sheet;
}
