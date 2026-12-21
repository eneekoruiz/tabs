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
];

export default PUBLIC_DOMAIN_CATALOG;
