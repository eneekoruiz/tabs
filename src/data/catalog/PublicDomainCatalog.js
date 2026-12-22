/**
 * @file PublicDomainCatalog.js
 * @description Canciones tradicionales y de dominio público con cifrado, tempo y compás completos,
 * pensadas para el Play Along: se pueden tocar enteras con la banda generada sin inventar nada.
 * Letras y melodías de dominio público (autores fallecidos hace más de 70 años o tradición oral).
 */

const PD = { genre: 'Folk', tuning: 'Standard E', tracksCount: 1, tempoSource: 'repository_metadata', license: 'Dominio público' };

export const PUBLIC_DOMAIN_ARTIST = 'Tradicional';

export const PUBLIC_DOMAIN_CATALOG = [
  {
    ...PD, title: 'Amazing Grace', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 84, timeSignature: '3/4',
    credit: 'Letra: John Newton (1779). Melodía: «New Britain», tradicional.',
    lyricsChords: `[Intro]
[G] [D] [G]

[Verse 1]
A[G]mazing [G7]grace, how [C]sweet the [G]sound
That saved a wretch like [D]me
I [G]once was [G7]lost, but [C]now am [G]found
Was [Em]blind, but [D]now I [G]see

[Verse 2]
'Twas [G]grace that [G7]taught my [C]heart to [G]fear
And grace my fears re[D]lieved
How [G]precious [G7]did that [C]grace ap[G]pear
The [Em]hour I [D]first be[G]lieved

[Verse 3]
Through [G]many [G7]dangers, [C]toils and [G]snares
I have already [D]come
'Tis [G]grace hath [G7]brought me [C]safe thus [G]far
And [Em]grace will [D]lead me [G]home

[Verse 4]
When [G]we've been [G7]there ten [C]thousand [G]years
Bright shining as the [D]sun
We've [G]no less [G7]days to [C]sing God's [G]praise
Than [Em]when we'd [D]first be[G]gun`,
  },
  {
    ...PD, title: 'Scarborough Fair', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Intermedio', tempo: 104, timeSignature: '3/4',
    credit: 'Balada tradicional inglesa.',
    lyricsChords: `[Intro]
[Am] [G] [Am] [Am]

[Verse 1]
[Am]Are you going to [G]Scarborough [Am]Fair?
[C]Parsley, [Am]sage, rose[D]mary and [Am]thyme
Re[Am]member me to [C]one who lives [G]there
[Am]She once [G]was a true love of [Am]mine

[Verse 2]
[Am]Tell her to make me a [G]cambric [Am]shirt
[C]Parsley, [Am]sage, rose[D]mary and [Am]thyme
With[Am]out no seams nor [C]needlework [G]
[Am]Then she'll [G]be a true love of [Am]mine

[Verse 3]
[Am]Tell her to find me an [G]acre of [Am]land
[C]Parsley, [Am]sage, rose[D]mary and [Am]thyme
Be[Am]tween the salt water [C]and the sea [G]strand
[Am]Then she'll [G]be a true love of [Am]mine

[Outro]
[Am] [G] [Am]`,
  },
  {
    ...PD, title: 'Greensleeves', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Intermedio', tempo: 52, timeSignature: '6/8',
    credit: 'Canción tradicional inglesa (s. XVI).',
    lyricsChords: `[Verse 1]
A[Am]las, my [G]love, you [F]do me [E]wrong
To [Am]cast me [G]off dis[E]courteous[Am]ly
For [Am]I have [G]loved you [F]well and [E]long
De[Am]lighting [G]in your [E]compa[Am]ny

[Chorus]
[C]Greensleeves was [G]all my [Am]joy
And [E]Greensleeves was my de[Am]light
[C]Greensleeves was my [G]heart of [Am]gold
And [Am]who but my [E]lady Green[Am]sleeves

[Verse 2]
Your [Am]vows you've [G]broken, [F]like my [E]heart
Oh, [Am]why did [G]you so en[E]rapture [Am]me?
Now [Am]I re[G]main in a [F]world a[E]part
But my [Am]heart re[G]mains in cap[E]tivi[Am]ty

[Chorus]
[C]Greensleeves was [G]all my [Am]joy
And [E]Greensleeves was my de[Am]light
[C]Greensleeves was my [G]heart of [Am]gold
And [Am]who but my [E]lady Green[Am]sleeves`,
  },
  {
    ...PD, title: 'Oh! Susanna', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 120, timeSignature: '4/4',
    credit: 'Stephen Foster (1848).',
    lyricsChords: `[Verse 1]
I [C]come from Alabama with my [G7]banjo on my knee
I'm [C]goin' to Louisiana, my [G7]true love for to [C]see
It [C]rained all night the day I left, the [G7]weather it was dry
The [C]sun so hot I froze to death, Su[G7]sanna, don't you [C]cry

[Chorus]
Oh, [F]Susanna, oh, don't you [C]cry for me [G7]
For I [C]come from Alabama with my [G7]banjo on my [C]knee

[Verse 2]
I [C]had a dream the other night when [G7]everything was still
I [C]thought I saw Susanna a-[G7]coming down the [C]hill
The [C]buckwheat cake was in her mouth, the [G7]tear was in her eye
Says [C]I, I'm coming from the south, Su[G7]sanna, don't you [C]cry

[Chorus]
Oh, [F]Susanna, oh, don't you [C]cry for me [G7]
For I [C]come from Alabama with my [G7]banjo on my [C]knee`,
  },
  {
    ...PD, title: 'Red River Valley', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 96, timeSignature: '4/4',
    credit: 'Canción popular norteamericana (finales del s. XIX).',
    lyricsChords: `[Verse 1]
From this [G]valley they say you are going
We will miss your bright eyes and sweet [D7]smile
For they [G]say you are taking the [C]sunshine
That has [D7]brightened our pathway a [G]while

[Chorus]
Come and [G]sit by my side if you love me
Do not hasten to bid me a[D7]dieu
But re[G]member the Red River [C]Valley
And the [D7]one who has loved you so [G]true

[Verse 2]
Won't you [G]think of the valley you're leaving
Oh how lonely, how sad it will [D7]be?
Oh think [G]of the fond heart you are [C]breaking
And the [D7]grief you are causing to [G]me

[Chorus]
Come and [G]sit by my side if you love me
Do not hasten to bid me a[D7]dieu
But re[G]member the Red River [C]Valley
And the [D7]one who has loved you so [G]true`,
  },
  {
    ...PD, title: 'When the Saints Go Marching In', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 132, timeSignature: '4/4',
    credit: 'Himno espiritual tradicional afroamericano.',
    lyricsChords: `[Verse 1]
Oh when the [C]saints go marching in
Oh when the saints go marching [G7]in
Oh Lord I [C]want to be [C7]in that [F]number
When the [C]saints go [G7]marching [C]in

[Verse 2]
Oh when the [C]sun refuse to shine
Oh when the sun refuse to [G7]shine
Oh Lord I [C]want to be [C7]in that [F]number
When the [C]sun re[G7]fuse to [C]shine

[Verse 3]
Oh when the [C]trumpet sounds its call
Oh when the trumpet sounds its [G7]call
Oh Lord I [C]want to be [C7]in that [F]number
When the [C]trumpet [G7]sounds its [C]call

[Outro]
Oh when the [C]saints go marching in
Oh when the saints go marching [G7]in
Oh Lord I [C]want to be [C7]in that [F]number
When the [C]saints go [G7]marching [C]in`,
  },
  {
    ...PD, title: 'Auld Lang Syne', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 80, timeSignature: '4/4',
    credit: 'Letra: Robert Burns (1788). Melodía tradicional escocesa.',
    lyricsChords: `[Verse 1]
Should [G]auld acquaintance be for[D7]got
And [G]never brought to [C]mind?
Should [G]auld acquaintance be for[D7]got
And [C]days of [D7]auld lang [G]syne?

[Chorus]
For [G]auld lang syne, my [D7]dear
For [G]auld lang [C]syne
We'll [G]tak a cup o' kindness [D7]yet
For [C]auld [D7]lang [G]syne

[Verse 2]
And [G]surely ye'll be your pint-stowp
And [G]surely I'll be [C]mine
And [G]we'll tak a cup o' kindness [D7]yet
For [C]auld [D7]lang [G]syne

[Chorus]
For [G]auld lang syne, my [D7]dear
For [G]auld lang [C]syne
We'll [G]tak a cup o' kindness [D7]yet
For [C]auld [D7]lang [G]syne`,
  },
  {
    ...PD, title: 'Drunken Sailor', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 116, timeSignature: '4/4',
    credit: 'Saloma marinera tradicional.',
    lyricsChords: `[Verse 1]
[Dm]What shall we do with a drunken sailor?
[C]What shall we do with a drunken sailor?
[Dm]What shall we do with a drunken sailor?
[F]Earl-[C]ye in the [Dm]morning

[Chorus]
[Dm]Way hay and up she rises
[C]Way hay and up she rises
[Dm]Way hay and up she rises
[F]Earl-[C]ye in the [Dm]morning

[Verse 2]
[Dm]Put him in the long boat till he's sober
[C]Put him in the long boat till he's sober
[Dm]Put him in the long boat till he's sober
[F]Earl-[C]ye in the [Dm]morning

[Chorus]
[Dm]Way hay and up she rises
[C]Way hay and up she rises
[Dm]Way hay and up she rises
[F]Earl-[C]ye in the [Dm]morning

[Verse 3]
[Dm]Shave his belly with a rusty razor
[C]Shave his belly with a rusty razor
[Dm]Shave his belly with a rusty razor
[F]Earl-[C]ye in the [Dm]morning`,
  },
  {
    ...PD, title: 'Shenandoah', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Intermedio', tempo: 66, timeSignature: '4/4',
    credit: 'Canción tradicional norteamericana.',
    lyricsChords: `[Verse 1]
Oh [D]Shenandoah, I [G]long to [D]see you
A[G]way, you rolling [Bm]river
Oh [G]Shenandoah, I [D]long to [Bm]see you
A[A]way, we're [Bm]bound a[A]way
A[D]cross the [G]wide Mis[A]sour[D]i

[Verse 2]
Oh [D]Shenandoah, I [G]love your [D]daughter
A[G]way, you rolling [Bm]river
For [G]her I'd cross your [D]roaming [Bm]water
A[A]way, we're [Bm]bound a[A]way
A[D]cross the [G]wide Mis[A]sour[D]i

[Verse 3]
Oh [D]Shenandoah, I'm [G]bound to [D]leave you
A[G]way, you rolling [Bm]river
Oh [G]Shenandoah, I'll [D]not de[Bm]ceive you
A[A]way, we're [Bm]bound a[A]way
A[D]cross the [G]wide Mis[A]sour[D]i`,
  },
  {
    ...PD, title: 'Michael, Row the Boat Ashore', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 100, timeSignature: '4/4',
    credit: 'Espiritual tradicional (islas del mar de Georgia).',
    lyricsChords: `[Chorus]
[C]Michael, row the boat a[F]shore, Halle[C]lujah
[C]Michael, row the [Em]boat a[Dm]shore, [C]Halle[G7]lu[C]jah

[Verse 1]
[C]Sister, help to trim the [F]sail, Halle[C]lujah
[C]Sister, help to [Em]trim the [Dm]sail, [C]Halle[G7]lu[C]jah

[Verse 2]
[C]The river is deep and the [F]river is wide, Halle[C]lujah
[C]Milk and honey [Em]on the [Dm]other side, [C]Halle[G7]lu[C]jah

[Chorus]
[C]Michael, row the boat a[F]shore, Halle[C]lujah
[C]Michael, row the [Em]boat a[Dm]shore, [C]Halle[G7]lu[C]jah`,
  },
  {
    ...PD, title: 'Clementine', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 120, timeSignature: '3/4',
    credit: 'Balada popular norteamericana (1884).',
    lyricsChords: `[Verse 1]
In a [G]cavern, in a canyon
Excavating for a [D7]mine
Dwelt a [G]miner, forty-[D7]niner
And his [G]daughter, [D7]Clemen[G]tine

[Chorus]
Oh my [G]darling, oh my darling
Oh my darling Clemen[D7]tine
You are [G]lost and gone for[D7]ever
Dreadful [G]sorry, [D7]Clemen[G]tine

[Verse 2]
Light she [G]was and like a fairy
And her shoes were number [D7]nine
Herring [G]boxes, without [D7]topses
Sandals [G]were for [D7]Clemen[G]tine

[Chorus]
Oh my [G]darling, oh my darling
Oh my darling Clemen[D7]tine
You are [G]lost and gone for[D7]ever
Dreadful [G]sorry, [D7]Clemen[G]tine`,
  },
  {
    ...PD, title: 'Cielito Lindo', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Intermedio', tempo: 150, timeSignature: '3/4',
    genre: 'Latin',
    credit: 'Quirino Mendoza y Cortés (1882).',
    lyricsChords: `[Verse 1]
De la [C]Sierra Morena, cielito [G7]lindo, vienen bajando
Un par de ojitos negros, cielito [C]lindo, de contra[G7]bando

[Chorus]
[G7]Ay, ay, ay, [C]ay, canta y no [F]llores
Porque [G7]cantando se alegran, cielito [C]lindo, los cora[G7]zones
[G7]Ay, ay, ay, [C]ay, canta y no [F]llores
Porque [G7]cantando se alegran, cielito [C]lindo, los cora[C]zones

[Verse 2]
Ese [C]lunar que tienes, cielito [G7]lindo, junto a la boca
No se lo des a nadie, cielito [C]lindo, que a mí me [G7]toca

[Chorus]
[G7]Ay, ay, ay, [C]ay, canta y no [F]llores
Porque [G7]cantando se alegran, cielito [C]lindo, los cora[G7]zones
[G7]Ay, ay, ay, [C]ay, canta y no [F]llores
Porque [G7]cantando se alegran, cielito [C]lindo, los cora[C]zones`,
  },
  {
    ...PD, title: 'De Colores', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 116, timeSignature: '3/4',
    genre: 'Latin',
    credit: 'Canción tradicional hispana.',
    lyricsChords: `[Verse 1]
De co[G]lores, de colores se visten los campos en la prima[D7]vera
De co[D7]lores, de colores son los pajaritos que vienen de a[G]fuera
De co[G7]lores, de colores es el arco [C]iris que vemos lu[C]cir
Y por [G]eso los grandes a[D7]mores de muchos co[D7]lores me gustan a [G]mí
Y por [G]eso los grandes a[D7]mores de muchos co[D7]lores me gustan a [G]mí

[Verse 2]
Canta el [G]gallo, canta el gallo con el quiri quiri quiri quiri [D7]quiri
La ga[D7]llina, la gallina con el cara cara cara cara [G]cara
Los po[G7]lluelos, los polluelos con el pío pío [C]pío pío [C]pí
Y por [G]eso los grandes a[D7]mores de muchos co[D7]lores me gustan a [G]mí
Y por [G]eso los grandes a[D7]mores de muchos co[D7]lores me gustan a [G]mí`,
  },
  {
    ...PD, title: 'Swing Low, Sweet Chariot', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 72, timeSignature: '4/4',
    credit: 'Espiritual tradicional afroamericano.',
    lyricsChords: `[Chorus]
Swing [G]low, sweet [C]chari[G]ot
Coming for to carry me [D7]home
Swing [G]low, sweet [C]chari[G]ot
Coming for to [D7]carry me [G]home

[Verse 1]
I [G]looked over Jordan and [C]what did I [G]see
Coming for to carry me [D7]home?
A [G]band of angels [C]coming after [G]me
Coming for to [D7]carry me [G]home

[Chorus]
Swing [G]low, sweet [C]chari[G]ot
Coming for to carry me [D7]home
Swing [G]low, sweet [C]chari[G]ot
Coming for to [D7]carry me [G]home

[Verse 2]
If [G]you get there be[C]fore I [G]do
Coming for to carry me [D7]home
Tell [G]all my friends I'm [C]coming there [G]too
Coming for to [D7]carry me [G]home`,
  },
  {
    ...PD, title: 'Silent Night', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 88, timeSignature: '3/4',
    credit: 'Letra: Joseph Mohr (1816); versión inglesa de John Freeman Young (1859). Música: Franz Xaver Gruber (1818).',
    lyricsChords: `[Intro]
[C] [G7] [C]

[Verse 1]
[C]Silent night, holy night
[G7]All is calm, [C]all is bright
[F]Round yon virgin [C]mother and child
[F]Holy infant so [C]tender and mild
[G7]Sleep in heavenly [C]peace
[C]Sleep in [G7]heavenly [C]peace

[Verse 2]
[C]Silent night, holy night
[G7]Shepherds quake [C]at the sight
[F]Glories stream from [C]heaven afar
[F]Heavenly hosts sing [C]Alleluia
[G7]Christ the Savior is [C]born
[C]Christ the [G7]Savior is [C]born

[Verse 3]
[C]Silent night, holy night
[G7]Son of God, [C]love's pure light
[F]Radiant beams from [C]Thy holy face
[F]With the dawn of re[C]deeming grace
[G7]Jesus, Lord, at Thy [C]birth
[C]Jesus, [G7]Lord, at Thy [C]birth`,
  },
  {
    ...PD, title: 'Jingle Bells', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 120, timeSignature: '4/4',
    credit: 'James Lord Pierpont (1857).',
    lyricsChords: `[Intro]
[G] [C] [D7] [G]

[Verse 1]
[G]Dashing through the snow in a one-horse open [C]sleigh
O'er the [D7]fields we go, laughing all the [G]way
Bells on bobtail ring, making spirits [C]bright
What fun it [D7]is to ride and sing a sleighing song to[G]night, [D7]oh

[Chorus]
[G]Jingle bells, jingle bells, jingle all the way
[C]Oh what fun it [G]is to ride in a [A7]one-horse open [D7]sleigh, hey
[G]Jingle bells, jingle bells, jingle all the way
[C]Oh what fun it [G]is to ride in a [D7]one-horse open [G]sleigh

[Verse 2]
[G]A day or two ago, I thought I'd take a [C]ride
And soon [D7]Miss Fanny Bright was seated by my [G]side
The horse was lean and lank, misfortune seemed his [C]lot
He got [D7]into a drifted bank and we, we got up[G]sot, [D7]oh

[Chorus]
[G]Jingle bells, jingle bells, jingle all the way
[C]Oh what fun it [G]is to ride in a [A7]one-horse open [D7]sleigh, hey
[G]Jingle bells, jingle bells, jingle all the way
[C]Oh what fun it [G]is to ride in a [D7]one-horse open [G]sleigh`,
  },
  {
    ...PD, title: 'We Wish You a Merry Christmas', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Intermedio', tempo: 112, timeSignature: '3/4',
    credit: 'Villancico tradicional inglés (West Country).',
    lyricsChords: `[Intro]
[G] [C] [D7] [G]

[Verse 1]
We [G]wish you a merry [C]Christmas
We [A7]wish you a merry [D]Christmas
We [B7]wish you a merry [Em]Christmas
And a [C]happy [D7]New [G]Year

[Chorus]
Good [G]tidings we [D]bring
To [A7]you and your [D]kin
Good [G]tidings for [C]Christmas
And a [D7]happy New [G]Year

[Verse 2]
Oh, [G]bring us a figgy [C]pudding
Oh, [A7]bring us a figgy [D]pudding
Oh, [B7]bring us a figgy [Em]pudding
And a [C]cup of [D7]good [G]cheer`,
  },
  {
    ...PD, title: 'Joy to the World', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 100, timeSignature: '4/4',
    credit: 'Letra: Isaac Watts (1719). Música: arreglo de Lowell Mason (1839).',
    lyricsChords: `[Intro]
[D] [G] [A] [D]

[Verse 1]
[D]Joy to the world, the [G]Lord [A]is [D]come
Let earth re[A]ceive her [D]King
Let every heart prepare Him room
And heaven and nature [A]sing, and heaven and nature [D]sing
And [G]heaven, and [D]heaven and [A]nature [D]sing

[Verse 2]
[D]Joy to the earth, the [G]Sav[A]ior [D]reigns
Let men their [A]songs em[D]ploy
While fields and floods, rocks, hills and plains
Repeat the sounding [A]joy, repeat the sounding [D]joy
Re[G]peat, re[D]peat the [A]sounding [D]joy`,
  },
  {
    ...PD, title: 'Deck the Halls', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 120, timeSignature: '4/4',
    credit: 'Melodía tradicional galesa («Nos Galan»). Letra inglesa: Thomas Oliphant (1862).',
    lyricsChords: `[Intro]
[C] [G7] [C]

[Verse 1]
[C]Deck the halls with boughs of holly
[G7]Fa la la la [C]la, la la la la
[C]'Tis the season to be jolly
[G7]Fa la la la [C]la, la la la la
[G]Don we now our [C]gay apparel
[Am]Fa la [D7]la, la la la, [G]la la la
[C]Troll the ancient Yuletide carol
[F]Fa la la la [C]la, [G7]la la la [C]la

[Verse 2]
[C]See the blazing Yule before us
[G7]Fa la la la [C]la, la la la la
[C]Strike the harp and join the chorus
[G7]Fa la la la [C]la, la la la la
[G]Follow me in [C]merry measure
[Am]Fa la [D7]la, la la la, [G]la la la
[C]While I tell of Yuletide treasure
[F]Fa la la la [C]la, [G7]la la la [C]la`,
  },
  {
    ...PD, title: 'Home on the Range', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Intermedio', tempo: 96, timeSignature: '3/4',
    credit: 'Letra: Brewster M. Higley (1872). Música: Daniel E. Kelley.',
    lyricsChords: `[Intro]
[G] [C] [G] [D7] [G]

[Verse 1]
Oh, [G]give me a [G7]home where the [C]buffalo [Cm]roam
Where the [G]deer and the [A7]antelope [D7]play
Where [G]seldom is [G7]heard a [C]discouraging [Cm]word
And the [G]skies are not [D7]cloudy all [G]day

[Chorus]
[D7]Home, [G]home on the [Em]range
Where the [A7]deer and the antelope [D7]play
Where [G]seldom is [G7]heard a [C]discouraging [Cm]word
And the [G]skies are not [D7]cloudy all [G]day

[Verse 2]
How [G]often at [G7]night when the [C]heavens are [Cm]bright
With the [G]light from the [A7]glittering [D7]stars
Have I [G]stood there a[G7]mazed and [C]asked as I [Cm]gazed
If their [G]glory ex[D7]ceeds that of [G]ours`,
  },
  {
    ...PD, title: 'My Bonnie Lies over the Ocean', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 112, timeSignature: '3/4',
    credit: 'Canción tradicional escocesa (publicada en 1881).',
    lyricsChords: `[Intro]
[G] [C] [D7] [G]

[Verse 1]
My [G]Bonnie lies [C]over the [G]ocean
My Bonnie lies [A7]over the [D7]sea
My [G]Bonnie lies [C]over the [G]ocean
Oh, [C]bring back my [D7]Bonnie to [G]me

[Chorus]
[G]Bring back, [C]bring back
[D7]Bring back my Bonnie to [G]me, to me
[G]Bring back, [C]bring back
Oh, [D7]bring back my Bonnie to [G]me

[Verse 2]
Last [G]night as I [C]lay on my [G]pillow
Last night as I [A7]lay on my [D7]bed
Last [G]night as I [C]lay on my [G]pillow
I [C]dreamed that my [D7]Bonnie was [G]dead`,
  },
  {
    ...PD, title: "She'll Be Coming 'Round the Mountain", artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 120, timeSignature: '4/4',
    credit: 'Canción popular estadounidense (finales del s. XIX), sobre el espiritual «When the Chariot Comes».',
    lyricsChords: `[Intro]
[G] [D7] [G]

[Verse 1]
She'll be [G]coming 'round the mountain when she comes
She'll be coming 'round the mountain when she [D7]comes
She'll be [G]coming 'round the mountain, she'll be [G7]coming 'round the [C]mountain
She'll be [D7]coming 'round the mountain when she [G]comes

[Verse 2]
She'll be [G]driving six white horses when she comes
She'll be driving six white horses when she [D7]comes
She'll be [G]driving six white horses, she'll be [G7]driving six white [C]horses
She'll be [D7]driving six white horses when she [G]comes

[Verse 3]
Oh, we'll [G]all go out to meet her when she comes
Oh, we'll all go out to meet her when she [D7]comes
Oh, we'll [G]all go out to meet her, oh, we'll [G7]all go out to [C]meet her
Oh, we'll [D7]all go out to meet her when she [G]comes`,
  },
  {
    ...PD, title: 'Down in the Valley', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 92, timeSignature: '3/4',
    credit: 'Canción tradicional de Kentucky.',
    lyricsChords: `[Intro]
[G] [D7] [G]

[Verse 1]
[G]Down in the valley, valley so [D7]low
Hang your head over, hear the wind [G]blow
Hear the wind blow, dear, hear the wind [D7]blow
Hang your head over, hear the wind [G]blow

[Verse 2]
[G]Roses love sunshine, violets love [D7]dew
Angels in heaven know I love [G]you
Know I love you, dear, know I love [D7]you
Angels in heaven know I love [G]you

[Verse 3]
[G]Write me a letter, send it by [D7]mail
Send it in care of Birmingham [G]jail
Birmingham jail, dear, Birmingham [D7]jail
Send it in care of Birmingham [G]jail`,
  },
  {
    ...PD, title: 'Twinkle, Twinkle, Little Star', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 100, timeSignature: '4/4',
    credit: 'Letra: Jane Taylor (1806). Melodía: «Ah! vous dirai-je, maman», tradicional francesa.',
    lyricsChords: `[Intro]
[C] [F] [C] [G7] [C]

[Verse 1]
[C]Twinkle, twinkle, [F]little [C]star
[F]How I [C]wonder [G7]what you [C]are
[C]Up a[F]bove the [C]world so [G7]high
[C]Like a [F]diamond [C]in the [G7]sky
[C]Twinkle, twinkle, [F]little [C]star
[F]How I [C]wonder [G7]what you [C]are

[Verse 2]
[C]When the blazing [F]sun is [C]gone
[F]When he [C]nothing [G7]shines up[C]on
[C]Then you [F]show your [C]little [G7]light
[C]Twinkle, [F]twinkle, [C]all the [G7]night
[C]Twinkle, twinkle, [F]little [C]star
[F]How I [C]wonder [G7]what you [C]are`,
  },
  {
    ...PD, title: 'Camptown Races', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 120, timeSignature: '4/4',
    credit: 'Stephen Foster (1850).',
    lyricsChords: `[Intro]
[D] [A7] [D]

[Verse 1]
The [D]Camptown ladies sing this song, doo-dah, doo-dah
The Camptown racetrack's five miles long, oh, [A7]doo-dah [D]day
I come down there with my hat caved in, doo-dah, doo-dah
I go back home with a pocket full of tin, oh, [A7]doo-dah [D]day

[Chorus]
[D]Goin' to run all night, [G]goin' to run all [D]day
I'll bet my money on the bob-tail nag, [A7]somebody bet on the [D]bay

[Verse 2]
The [D]long-tail filly and the big black horse, doo-dah, doo-dah
They fly the track and they both cut across, oh, [A7]doo-dah [D]day
The blind horse sticking in a big mud hole, doo-dah, doo-dah
Can't touch bottom with a ten-foot pole, oh, [A7]doo-dah [D]day

[Chorus]
[D]Goin' to run all night, [G]goin' to run all [D]day
I'll bet my money on the bob-tail nag, [A7]somebody bet on the [D]bay`,
  },
  {
    ...PD, title: 'Happy Birthday to You', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 100, timeSignature: '3/4',
    credit: 'Melodía de «Good Morning to All», de Mildred J. Hill y Patty Hill (1893).',
    lyricsChords: `[Intro]
[G] [D7] [G]

[Verse 1]
Happy [G]birthday to [D7]you
Happy birthday to [G]you
Happy birthday, dear [C]friend
[C]Happy [G]birthday [D7]to [G]you`,
  },
  {
    ...PD, title: 'Ode an die Freude (Himno de la alegría)', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 100, timeSignature: '4/4',
    credit: 'Letra: Friedrich Schiller (1785). Música: Ludwig van Beethoven, Novena Sinfonía (1824).',
    lyricsChords: `[Intro]
[D] [A] [D] [A] [D]

[Verse 1]
[D]Freude, schöner [A]Götterfunken
[D]Tochter aus E[A]lysium
[D]Wir betreten [A]feuertrunken
[D]Himmlische, dein [A]Heilig[D]tum

[Bridge]
[A]Deine Zauber [D]binden wieder
[A]Was die Mode [D]streng ge[A]teilt
[D]Alle Menschen [A]werden Brüder
[D]Wo dein sanfter [A]Flügel [D]weilt`,
  },
  {
    ...PD, title: 'Bella Ciao', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 120, timeSignature: '4/4',
    credit: 'Canción popular italiana (tradición de las mondine y de la Resistencia).',
    lyricsChords: `[Intro]
[Am] [Dm] [Am] [E] [Am]

[Verse 1]
[Am]Una mattina mi son svegliato
O bella [Dm]ciao, bella [Am]ciao, bella ciao, ciao, [E]ciao
Una mat[Dm]tina mi son sve[Am]gliato
E ho tro[E]vato l'inva[Am]sor

[Verse 2]
[Am]O partigiano, portami via
O bella [Dm]ciao, bella [Am]ciao, bella ciao, ciao, [E]ciao
O parti[Dm]giano, portami [Am]via
Ché mi [E]sento di mo[Am]rir

[Verse 3]
[Am]E se io muoio da partigiano
O bella [Dm]ciao, bella [Am]ciao, bella ciao, ciao, [E]ciao
E se io [Dm]muoio da parti[Am]giano
Tu mi [E]devi seppel[Am]lir`,
  },
  {
    ...PD, title: 'The Wellerman', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 104, timeSignature: '4/4',
    credit: 'Saloma ballenera tradicional de Nueva Zelanda (s. XIX).',
    lyricsChords: `[Intro]
[Am] [Dm] [Am] [E7] [Am]

[Verse 1]
[Am]There once was a ship that put to sea
The [Dm]name of the ship was the [Am]Billy o' Tea
The winds blew up, her bow dipped down
Oh, [E7]blow, my bully boys, [Am]blow

[Chorus]
[F]Soon may the [C]Wellerman come
To [Dm]bring us sugar and [Am]tea and rum
[F]One day, when the [C]tonguin' is done
We'll [E7]take our leave and [Am]go

[Verse 2]
She'd [Am]not been two weeks from shore
When [Dm]down on her a [Am]right whale bore
The captain called all hands and swore
He'd [E7]take that whale in [Am]tow

[Chorus]
[F]Soon may the [C]Wellerman come
To [Dm]bring us sugar and [Am]tea and rum
[F]One day, when the [C]tonguin' is done
We'll [E7]take our leave and [Am]go`,
  },
  {
    ...PD, title: 'House of the Rising Sun', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Intermedio', tempo: 76, timeSignature: '6/8',
    credit: 'Balada tradicional estadounidense (versión de Georgia Turner, 1937). Acordes en la progresión con la que se popularizó en los años 60.',
    lyricsChords: `[Intro]
[Am] [C] [D] [F] [Am] [C] [E] [E]

[Verse 1]
There [Am]is a [C]house in [D]New Or[F]leans
They [Am]call the [C]Rising [E]Sun
It's [Am]been the [C]ruin of [D]many a poor [F]girl
And [Am]me, oh [E]God, for [Am]one [E]

[Verse 2]
Go [Am]tell my [C]baby [D]sister [F]
Never [Am]do like [C]I have [E]done
To [Am]shun that [C]house in [D]New Or[F]leans
They [Am]call the [E]Rising [Am]Sun`,
  },
  {
    ...PD, title: 'Los peces en el río', artist: PUBLIC_DOMAIN_ARTIST, genre: 'Latin', difficulty: 'Principiante', tempo: 120, timeSignature: '4/4',
    credit: 'Villancico popular español.',
    lyricsChords: `[Intro]
[Am] [G] [F] [E]

[Verse 1]
[Am]La Virgen se está pei[E]nando
Entre cortina y cor[Am]tina
Los cabellos son de [E]oro
Y el peine de plata [Am]fina

[Chorus]
[Am]Pero mira cómo beben los [G]peces en el río
[F]Pero mira cómo beben por [E]ver a Dios nacido
[Am]Beben y beben y [G]vuelven a beber
Los [F]peces en el río por [E]ver a Dios na[Am]cer

[Verse 2]
[Am]La Virgen lava pa[E]ñales
Y los tiende en el ro[Am]mero
Los pajarillos can[E]tando
Y el romero flore[Am]ciendo

[Chorus]
[Am]Pero mira cómo beben los [G]peces en el río
[F]Pero mira cómo beben por [E]ver a Dios nacido
[Am]Beben y beben y [G]vuelven a beber
Los [F]peces en el río por [E]ver a Dios na[Am]cer`,
  },
  {
    ...PD, title: 'La cucaracha', artist: PUBLIC_DOMAIN_ARTIST, genre: 'Latin', difficulty: 'Principiante', tempo: 132, timeSignature: '4/4',
    credit: 'Corrido popular mexicano (versión infantil).',
    lyricsChords: `[Intro]
[C] [G7] [C]

[Chorus]
La cuca[C]racha, la cucaracha
Ya no puede cami[G7]nar
Porque no tiene, porque le falta
Las dos patitas de a[C]trás

[Chorus]
La cuca[C]racha, la cucaracha
Ya no puede cami[G7]nar
Porque no tiene, porque le falta
Las dos patitas de a[C]trás`,
  },
  {
    ...PD, title: 'Old MacDonald Had a Farm', artist: PUBLIC_DOMAIN_ARTIST, difficulty: 'Principiante', tempo: 120, timeSignature: '4/4',
    credit: 'Canción infantil tradicional.',
    lyricsChords: `[Intro]
[G] [C] [G] [D7] [G]

[Verse 1]
Old [G]MacDonald had a [C]farm, [G]E-I-[D7]E-I-[G]O
And on that farm he had a [C]cow, [G]E-I-[D7]E-I-[G]O
With a moo-moo here and a moo-moo there
Here a moo, there a moo, everywhere a moo-moo
Old [G]MacDonald had a [C]farm, [G]E-I-[D7]E-I-[G]O

[Verse 2]
Old [G]MacDonald had a [C]farm, [G]E-I-[D7]E-I-[G]O
And on that farm he had a [C]duck, [G]E-I-[D7]E-I-[G]O
With a quack-quack here and a quack-quack there
Here a quack, there a quack, everywhere a quack-quack
Old [G]MacDonald had a [C]farm, [G]E-I-[D7]E-I-[G]O`,
  },
  {
    ...PD, title: 'Arroz con leche', artist: PUBLIC_DOMAIN_ARTIST, genre: 'Latin', difficulty: 'Principiante', tempo: 112, timeSignature: '3/4',
    credit: 'Canción infantil popular hispana.',
    lyricsChords: `[Intro]
[C] [G7] [C]

[Verse 1]
A[C]rroz con leche, me quiero ca[G7]sar
Con una señorita de San Nico[C]lás
Que sepa coser, que sepa bor[G7]dar
Que sepa abrir la puerta para ir a ju[C]gar`,
  },
];

export default PUBLIC_DOMAIN_CATALOG;
