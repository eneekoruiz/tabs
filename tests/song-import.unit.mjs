import assert from 'node:assert/strict'; import test from 'node:test'; import { matchSongs, readSongs } from '../src/data/SongImport.js';
const names = rows => rows.map(({ title, artist }) => `${title} / ${artist}`);
test('los CSV de cada servicio, con sus cabeceras y sus comillas', () => {
  assert.deepEqual(names(readSongs('\uFEFF"Track URI","Track Name","Album Name","Artist Name(s)","Added At"\n"spotify:1","Hey, Jude","1","The Beatles","2020"\n"spotify:2","La ""Flaca""","2","Jarabe De Palo","2021"', 'x.csv')), ['Hey, Jude / The Beatles', 'La "Flaca" / Jarabe De Palo']);
  assert.deepEqual(names(readSongs('Track name;Artist name;Album;Playlist name\nZombie;The Cranberries;A;Mis 90', 'x.csv')), ['Zombie / The Cranberries']);
  assert.deepEqual(names(readSongs('Shazam Library\nIndex,TagTime,Title,Artist,URL,TrackKey\n1,2020-01-01,"Clocks","Coldplay",http://a,1', 'x.csv')), ['Clocks / Coldplay']);
  const last = readSongs('Oasis,Morning Glory,Wonderwall,"31 Dec 2023, 12:00"\nOasis,Morning Glory,Wonderwall,"30 Dec 2023, 12:00"', 'x.csv'); assert.deepEqual(names(last), ['Wonderwall / Oasis']); assert.equal(last[0].plays, 2);
});
test('los datos de Spotify y de YouTube Music, M3U y Apple Music', () => {
  assert.deepEqual(names(readSongs(JSON.stringify([{ endTime: '1', artistName: 'Queen', trackName: 'Bohemian Rhapsody', msPlayed: 1 }]))), ['Bohemian Rhapsody / Queen']);
  assert.deepEqual(names(readSongs(JSON.stringify({ playlists: [{ name: 'Mía', items: [{ track: { trackName: 'One', artistName: 'U2' } }] }] }))), ['One / U2']);
  assert.deepEqual(names(readSongs(JSON.stringify([{ header: 'YouTube Music', title: 'Has visto Yellow', subtitles: [{ name: 'Coldplay - Topic' }] }]))), ['Yellow / Coldplay']);
  assert.deepEqual(names(readSongs('#EXTM3U\n#EXTINF:200,Oasis - Wonderwall\n/music/a.mp3', 'x.m3u')), ['Wonderwall / Oasis']);
  assert.deepEqual(names(readSongs('<?xml version="1.0"?><plist><dict><key>Tracks</key><dict><key>1</key><dict><key>Name</key><string>Rock &amp; Roll</string><key>Artist</key><string>Led Zeppelin</string></dict></dict></dict></plist>')), ['Rock & Roll / Led Zeppelin']);
});
test('una lista pegada, y se encuentran aunque el título traiga coletillas', () => {
  const library = [['Wonderwall', 'Oasis'], ['Hey Jude', 'The Beatles'], ['Zombie', 'The Cranberries']].map(([title, artist], id) => ({ id, title, artist })); const find = (title, artist) => library.find(song => song.title.toLowerCase() === title.toLowerCase() && song.artist.toLowerCase() === artist.toLowerCase()) || null;
  const { found, missing } = matchSongs(readSongs('1. Oasis - Wonderwall - Remastered\n2. Hey Jude – Beatles\n- Zombie (Live) - The Cranberries, Otro\nNada de nada - Nadie'), find);
  assert.deepEqual(found.map(({ song }) => song.title), ['Wonderwall', 'Hey Jude', 'Zombie']); assert.equal(missing.length, 1);
});
