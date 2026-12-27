import type { Depth, Language } from '../store/settings'

export type Group = 'numeric' | 'memory' | 'logic' | 'spatial' | 'mixed'
/** solo: one player on their own phone. room: everyone joins from their own phone */
export type Mode = 'solo' | 'room'

export type PreviewKind =
  | 'flash'
  | 'echo'
  | 'cube'
  | 'cipher'
  | 'target'
  | 'flicker'
  | 'lattice'
  | 'cards'
  | 'net'
  | 'stars'
  | 'scene'
  | 'blocks'
  | 'gems'
  | 'dossier'
  | 'siege'
  | 'vault'
  | 'board'
  | 'views'
  | 'shards'
  | 'maze'
  | 'quiz'
  | 'swim'

interface GameCopy {
  tagline: string
  steps: [string, string, string]
}

export interface Game {
  slug: string
  name: string
  group: Group
  /** How hard it plays at its default setting */
  difficulty: Depth
  modes: Mode[]
  players: { room?: [number, number] }
  minutes: number
  preview: PreviewKind
  copy: Record<Language, GameCopy>
}

export const GROUP_ORDER: Group[] = ['numeric', 'memory', 'logic', 'spatial', 'mixed']

const ALL: Mode[] = ['solo', 'room']

export const GAMES: Game[] = [
  // Numeric
  {
    slug: 'iceberg-sum',
    name: 'Iceberg Sum',
    group: 'numeric',
    difficulty: 'shallow',
    modes: ALL,
    players: { room: [2, 12] },
    minutes: 5,
    preview: 'flash',
    copy: {
      en: {
        tagline: 'Numbers surface one at a time. Keep the running total in your head.',
        steps: [
          'Pick the operations: + − × ÷ and x², and how many numbers come up: 5, 10, 15 or 20. Depth sets the pace and how big the numbers get.',
          'The first number starts the total. Each one after it changes it, in order, like a calculator: 6, +4, ×3 makes 30.',
          'Type the total when the last number sinks. It is always a whole number, and a quicker right answer scores more.',
        ],
      },
      id: {
        tagline: 'Angka muncul satu per satu. Simpan totalnya di kepala.',
        steps: [
          'Pilih operasinya: + − × ÷ dan x², dan berapa angka yang muncul: 5, 10, 15, atau 20. Kedalaman menentukan tempo dan besar angkanya.',
          'Angka pertama jadi total awal. Tiap angka berikutnya mengubahnya berurutan, seperti kalkulator: 6, +4, ×3 jadi 30.',
          'Ketik totalnya begitu angka terakhir tenggelam. Hasilnya selalu bilangan bulat, dan makin cepat benar makin besar poinnya.',
        ],
      },
    },
  },
  {
    slug: 'echo-count',
    name: 'Echo Count',
    group: 'numeric',
    difficulty: 'mid',
    modes: ALL,
    players: { room: [2, 12] },
    minutes: 6,
    preview: 'echo',
    copy: {
      en: {
        tagline: 'Pip reads a calculation out loud, step by step. Keep the total in your head.',
        steps: [
          'Listen to each step: times, fractions, powers and roots. It works on the total so far.',
          'Type the total as soon as you know it. In a room, buzz in first.',
          'A repeat costs a point. In a room, a wrong answer locks you out until the next question.',
        ],
      },
      id: {
        tagline: 'Pip membacakan hitungan selangkah demi selangkah. Simpan totalnya di kepala.',
        steps: [
          'Dengarkan tiap langkah: kali, pecahan, pangkat, dan akar. Semuanya mengubah total sejauh ini.',
          'Ketik totalnya begitu tahu. Di room, tekan buzzer lebih dulu.',
          'Mengulang soal mengurangi satu poin. Di room, salah jawab berarti terkunci sampai soal berikutnya.',
        ],
      },
    },
  },
  {
    slug: 'spin-floe',
    name: 'Spin Floe',
    group: 'numeric',
    difficulty: 'mid',
    modes: ALL,
    players: { room: [2, 12] },
    minutes: 5,
    preview: 'cube',
    copy: {
      en: {
        tagline: 'A cube of numbers bounces round the sea. Find its heaviest face.',
        steps: [
          'A cube of numbers drifts round the sea and bounces off its edges. Every bounce turns another face toward you. Pick 3, 4, 6 or 9 per face.',
          'Add up each face as it comes round and find the heaviest one. Depth sets how big the numbers are.',
          'Pick the face, or the face and its total if you chose that. A quicker right answer scores more, and the second heaviest face earns half.',
        ],
      },
      id: {
        tagline: 'Kubus angka memantul di laut. Temukan sisi yang paling berat.',
        steps: [
          'Kubus angka melayang di laut dan memantul di tepinya. Tiap pantulan memutar sisi lain ke arahmu. Pilih 3, 4, 6, atau 9 per sisi.',
          'Jumlahkan tiap sisi saat lewat dan cari yang paling berat. Kedalaman menentukan besar angkanya.',
          'Pilih sisinya, atau sisi dan totalnya kalau kamu memilih itu. Makin cepat benar, makin besar poinnya, dan sisi terberat kedua dapat setengahnya.',
        ],
      },
    },
  },
  {
    slug: 'cipher-sums',
    name: 'Cipher Sums',
    group: 'numeric',
    difficulty: 'deep',
    modes: ALL,
    players: { room: [2, 12] },
    minutes: 10,
    preview: 'cipher',
    copy: {
      en: {
        tagline: 'Every letter hides a digit. Crack the sum.',
        steps: [
          'Each letter stands for one digit. Same letter, same digit; different letters, different digits.',
          'Find the digits that make the sum true. A wrong check marks the columns that don’t add up.',
          'Each round is a chain of three sums. Letters you crack carry into the next one, and every sum scores 10.',
        ],
      },
      id: {
        tagline: 'Setiap huruf menyembunyikan angka. Pecahkan penjumlahannya.',
        steps: [
          'Satu huruf mewakili satu angka. Huruf sama, angka sama; huruf beda, angka beda.',
          'Temukan angka yang membuat hitungannya benar. Pemeriksaan yang salah menandai kolom yang tidak pas.',
          'Tiap ronde berisi tiga soal berantai. Huruf yang terpecahkan terbawa ke soal berikutnya, dan tiap soal dapat 10.',
        ],
      },
    },
  },
  {
    slug: 'target-tide',
    name: 'Target Tide',
    group: 'numeric',
    difficulty: 'mid',
    modes: ALL,
    players: { room: [2, 16] },
    minutes: 8,
    preview: 'target',
    copy: {
      en: {
        tagline: 'A handful of numbers, one target. Build a calculation that lands on it.',
        steps: [
          'You get 4 to 10 numbers and a target.',
          'Merge two at a time with + − × ÷. Each number once.',
          'An exact hit scores 10, within 5 scores 7, within 10 scores 5.',
        ],
      },
      id: {
        tagline: 'Segenggam angka, satu target. Susun hitungan yang tepat sasaran.',
        steps: [
          'Kamu dapat 4 sampai 10 angka dan satu target.',
          'Gabungkan dua sekaligus dengan + − × ÷. Tiap angka sekali.',
          'Tepat sasaran dapat 10, selisih 5 dapat 7, selisih 10 dapat 5.',
        ],
      },
    },
  },
  {
    slug: 'flicker-field',
    name: 'Flicker Field',
    group: 'numeric',
    difficulty: 'deep',
    modes: ['solo', 'room'],
    players: { room: [2, 16] },
    minutes: 15,
    preview: 'flicker',
    copy: {
      en: {
        tagline: 'Add up the whole grid while some of it keeps blinking.',
        steps: [
          'A grid of two-digit numbers appears. Some of them blink on and off.',
          'Add every number, blinking ones included: catch them while they show.',
          'An exact total scores 10, within 2% scores 7, within 5% scores 5.',
        ],
      },
      id: {
        tagline: 'Jumlahkan seluruh grid sementara sebagian terus berkedip.',
        steps: [
          'Muncul grid berisi angka dua digit. Sebagian berkedip muncul dan hilang.',
          'Jumlahkan semuanya, termasuk yang berkedip: tangkap saat terlihat.',
          'Total yang tepat dapat 10, selisih 2% dapat 7, selisih 5% dapat 5.',
        ],
      },
    },
  },
  {
    slug: 'sum-lattice',
    name: 'Sum Lattice',
    group: 'numeric',
    difficulty: 'shallow',
    modes: ALL,
    players: { room: [2, 12] },
    minutes: 4,
    preview: 'lattice',
    copy: {
      en: {
        tagline: 'Place 1 to 9 so every row and column hits its total.',
        steps: [
          'Fill a 3 × 3 grid with the digits 1 to 9, each once. Shallow places 3 for you, mid 1, deep none.',
          'Every row and column must hit the total on its edge.',
          'Any grid that hits every total scores 10. In a room, everyone who solves it scores, up to 5 more for speed.',
        ],
      },
      id: {
        tagline: 'Susun 1 sampai 9 agar setiap baris dan kolom pas dengan totalnya.',
        steps: [
          'Isi grid 3 × 3 dengan angka 1 sampai 9, masing-masing sekali. Dangkal menaruh 3 untukmu, sedang 1, dalam tidak ada.',
          'Setiap baris dan kolom harus pas dengan total di tepinya.',
          'Grid apa pun yang pas di semua total dapat 10. Di room, semua yang berhasil dapat poin, plus sampai 5 untuk kecepatan.',
        ],
      },
    },
  },

  // Memory
  {
    slug: 'card-current',
    name: 'Card Current',
    group: 'memory',
    difficulty: 'shallow',
    modes: ['solo', 'room'],
    players: { room: [2, 12] },
    minutes: 6,
    preview: 'cards',
    copy: {
      en: {
        tagline: 'Memorise a row of playing cards, then rebuild it card by card.',
        steps: [
          'A shuffled row of playing cards lies face up. Study it as long as you like (up to a minute in a room).',
          'Press Start rebuilding. The row sinks: put the cards back in order from memory.',
          'Every card in its right place scores a point, and a whole row in order adds 5.',
        ],
      },
      id: {
        tagline: 'Hafalkan sederet kartu remi, lalu susun ulang satu per satu.',
        steps: [
          'Sederet kartu remi yang diacak terbuka semua. Hafalkan selama yang kamu mau (maksimal satu menit di room).',
          'Tekan Mulai menyusun. Deretannya tenggelam: susun ulang urutannya dari ingatan.',
          'Setiap kartu di posisi yang benar dapat 1 poin, dan deretan yang urut sempurna dapat tambahan 5.',
        ],
      },
    },
  },
  {
    slug: 'fold-lines',
    name: 'Fold Lines',
    group: 'memory',
    difficulty: 'shallow',
    modes: ALL,
    players: { room: [2, 12] },
    minutes: 7,
    preview: 'net',
    copy: {
      en: {
        tagline: 'Study a flat cube net, then say what meets when it folds.',
        steps: [
          'A cube net with a symbol on each face shows for a while. On Shallow it stays up while you answer.',
          'Say which face is opposite, whether two touch, or which lands on top. Deep also asks which cube it makes.',
          'A right answer scores 10. Then the net folds up into its cube, so you can see why.',
        ],
      },
      id: {
        tagline: 'Pelajari jaring-jaring kubus, lalu tebak sisi mana yang bertemu saat dilipat.',
        steps: [
          'Jaring-jaring kubus dengan simbol di tiap sisi tampil sebentar. Di Dangkal, jaringnya tetap tampil saat kamu menjawab.',
          'Jawab sisi mana yang berhadapan, apakah dua sisi bersentuhan, atau mana yang di atas. Di Dalam ada juga soal kubus mana yang terbentuk.',
          'Jawaban benar dapat 10. Lalu jaringnya terlipat menjadi kubus, jadi kamu bisa lihat alasannya.',
        ],
      },
    },
  },
  {
    slug: 'star-trace',
    name: 'Star Trace',
    group: 'memory',
    difficulty: 'shallow',
    modes: ['solo', 'room'],
    players: { room: [2, 12] },
    minutes: 6,
    preview: 'stars',
    copy: {
      en: {
        tagline: 'Stars light up in a chain. Tap it back, then it grows.',
        steps: [
          'Watch a chain of stars light up, one after another.',
          'Tap them back in the same order. Get it right and the chain grows by one star, a little faster.',
          'A miss costs a life and the chain plays again. Your score is your longest chain.',
        ],
      },
      id: {
        tagline: 'Bintang menyala berantai. Ketuk ulang, lalu rantainya tumbuh.',
        steps: [
          'Perhatikan rantai bintang menyala satu per satu.',
          'Ketuk dengan urutan yang sama. Kalau benar, rantainya bertambah satu bintang dan sedikit lebih cepat.',
          'Salah berarti kehilangan satu nyawa dan rantainya diputar ulang. Skormu adalah rantai terpanjangmu.',
        ],
      },
    },
  },
  {
    slug: 'snapshot',
    name: 'Snapshot',
    group: 'memory',
    difficulty: 'shallow',
    modes: ['room'],
    players: { room: [2, 10] },
    minutes: 10,
    preview: 'scene',
    copy: {
      en: {
        tagline: 'Study a busy scene, then answer questions about it in turn.',
        steps: [
          'Everyone studies the same harbour, 30 seconds on Shallow and 20 on Deep.',
          'Take turns answering. A miss passes the question on.',
          'Lose both lives and you are out. Last two standing win.',
        ],
      },
      id: {
        tagline: 'Amati gambar yang ramai, lalu jawab pertanyaan secara bergiliran.',
        steps: [
          'Semua pemain mengamati pelabuhan yang sama, 30 detik di Dangkal dan 20 di Dalam.',
          'Jawab bergiliran. Salah jawab, pertanyaan pindah ke pemain berikutnya.',
          'Habis dua nyawa, kamu keluar. Dua terakhir menang.',
        ],
      },
    },
  },
  {
    slug: 'hidden-floes',
    name: 'Hidden Floes',
    group: 'memory',
    difficulty: 'shallow',
    modes: ALL,
    players: { room: [2, 12] },
    minutes: 8,
    preview: 'blocks',
    copy: {
      en: {
        tagline: 'Floes appear on the grid, then sink. Put them back where they were.',
        steps: [
          'A few blocks of ice show on a grid: 8 × 8 on Shallow, up to 12 × 12 on Deep.',
          'They sink. Rebuild them from memory.',
          'Exact cells score most, a cell just beside one a little. Wrong cells cost a point.',
        ],
      },
      id: {
        tagline: 'Bongkahan es muncul di grid lalu tenggelam. Kembalikan ke tempatnya.',
        steps: [
          'Beberapa balok es muncul di grid: 8 × 8 di Dangkal, sampai 12 × 12 di Dalam.',
          'Baloknya tenggelam. Susun kembali dari ingatan.',
          'Kotak tepat dapat poin terbanyak, kotak di sebelahnya sedikit. Kotak salah mengurangi satu poin.',
        ],
      },
    },
  },
  {
    slug: 'glint-grid',
    name: 'Glint Grid',
    group: 'memory',
    difficulty: 'mid',
    modes: ALL,
    players: { room: [2, 12] },
    minutes: 10,
    preview: 'gems',
    copy: {
      en: {
        tagline: 'Remember where each gem sits and the number it carries.',
        steps: [
          'A few gems with numbers appear on a grid: 4 on Shallow, 7 on Deep.',
          'Put every gem back in its square, with its number.',
          'Then race through quick questions about where the gems really were.',
        ],
      },
      id: {
        tagline: 'Ingat letak setiap permata dan angka yang dibawanya.',
        steps: [
          'Beberapa permata berangka muncul di grid: 4 di Dangkal, 7 di Dalam.',
          'Kembalikan tiap permata ke kotaknya, lengkap dengan angkanya.',
          'Lalu jawab cepat pertanyaan tentang letak permata yang sebenarnya.',
        ],
      },
    },
  },
  {
    slug: 'dossier',
    name: 'Dossier',
    group: 'memory',
    difficulty: 'shallow',
    modes: ALL,
    players: { room: [2, 12] },
    minutes: 5,
    preview: 'dossier',
    copy: {
      en: {
        tagline: 'Memorise a file of names and numbers, then answer without it.',
        steps: [
          'Study a whole file before the clock runs out: a harbour log, a phone book or a ship manifest.',
          'The file closes and six questions come one by one, each with four choices from that same file.',
          'Every right answer scores, and a quicker one scores more. In a room everyone answers at once.',
        ],
      },
      id: {
        tagline: 'Hafalkan berkas berisi nama dan angka, lalu jawab soalnya tanpa melihat lagi.',
        steps: [
          'Pelajari seluruh berkas sebelum waktu habis: catatan pelabuhan, buku telepon, atau daftar muatan kapal.',
          'Berkas ditutup, lalu enam pertanyaan datang satu per satu, masing-masing dengan empat pilihan dari berkas yang sama.',
          'Setiap jawaban benar dapat poin, makin cepat makin besar. Di room, semua menjawab bersamaan.',
        ],
      },
    },
  },

  // Logic
  {
    slug: 'star-siege',
    name: 'Star Siege',
    group: 'logic',
    difficulty: 'mid',
    modes: ['room'],
    players: { room: [3, 12] },
    minutes: 12,
    preview: 'siege',
    copy: {
      en: {
        tagline: 'Solve logic puzzles to take stars from every rival.',
        steps: [
          'Everyone starts with ten stars and gets the same logic puzzle at once.',
          'The first right answer takes one star from each rival. A wrong one costs you a star and locks you out of that puzzle.',
          'Run out of stars and you are out, though you can still solve along. After the last puzzle, the most stars wins.',
        ],
      },
      id: {
        tagline: 'Pecahkan teka-teki logika untuk merebut bintang dari semua lawan.',
        steps: [
          'Semua mulai dengan sepuluh bintang dan mendapat teka-teki logika yang sama bersamaan.',
          'Jawaban benar pertama merebut satu bintang dari tiap lawan. Kalau salah, kamu kehilangan satu bintang dan terkunci dari teka-teki itu.',
          'Bintang habis, kamu keluar, tapi masih boleh ikut memecahkan. Setelah teka-teki terakhir, bintang terbanyak menang.',
        ],
      },
    },
  },
  {
    slug: 'vault-run',
    name: 'Vault Run',
    group: 'logic',
    difficulty: 'deep',
    modes: ALL,
    players: { room: [2, 16] },
    minutes: 20,
    preview: 'vault',
    copy: {
      en: {
        tagline: 'Crack a chain of locks before the clock runs out, alone or as a team.',
        steps: [
          'Each lock opens the next: codes, ciphers, rows to put in order, number patterns.',
          'Set the dials and try the code. A wrong one jams the lock for 10 seconds.',
          'In a room, two teams race, and everyone holds a piece of each clue, so you have to talk.',
        ],
      },
      id: {
        tagline: 'Pecahkan serangkaian kunci sebelum waktu habis, sendiri atau bersama tim.',
        steps: [
          'Tiap kunci membuka kunci berikutnya: kode, sandi, urutan, pola angka.',
          'Setel putarannya dan coba kodenya. Kode salah membuat kunci macet 10 detik.',
          'Di room, dua tim berlomba, dan tiap orang memegang sepotong petunjuk, jadi kalian harus saling bicara.',
        ],
      },
    },
  },
  {
    slug: 'floe-gambit',
    name: 'Floe Gambit',
    group: 'logic',
    difficulty: 'mid',
    modes: ['solo', 'room'],
    players: { room: [2, 2] },
    minutes: 15,
    preview: 'board',
    copy: {
      en: {
        tagline: 'A board duel where every move is earned with a right answer.',
        steps: [
          'Two sides face off on a 4 × 7 board of floes, each with a leader and three penguins that move their own way.',
          'Both get the same spatial question. The first right answer earns a move, and a wrong one sits it out.',
          'Take the rival leader, or bring your own to the far edge.',
        ],
      },
      id: {
        tagline: 'Duel papan di mana setiap langkah didapat dari jawaban benar.',
        steps: [
          'Dua pihak berhadapan di papan 4 × 7, masing-masing dengan satu pemimpin dan tiga penguin yang geraknya berbeda.',
          'Keduanya mendapat soal spasial yang sama. Jawaban benar pertama boleh melangkah, dan yang salah absen soal itu.',
          'Tangkap pemimpin lawan, atau bawa pemimpinmu ke tepi seberang.',
        ],
      },
    },
  },

  // Spatial
  {
    slug: 'three-views',
    name: 'Three Views',
    group: 'spatial',
    difficulty: 'deep',
    modes: ALL,
    players: { room: [2, 12] },
    minutes: 6,
    preview: 'views',
    copy: {
      en: {
        tagline: 'Build the block shape that matches its top, front and side views.',
        steps: [
          'See a shape from the top, the front and the side.',
          'Tap squares to stack blocks until your views match all three.',
          'A right build scores 5 to 8, more the sooner it lands. If time runs out, each view that matches scores 1.',
        ],
      },
      id: {
        tagline: 'Susun bentuk balok sesuai tampak atas, depan, dan samping.',
        steps: [
          'Lihat sebuah bentuk dari atas, depan, dan samping.',
          'Ketuk kotak untuk menumpuk balok sampai ketiga tampaknya cocok.',
          'Susunan yang benar dapat 5 sampai 8 poin, makin cepat makin banyak. Kalau waktu habis, tiap tampak yang cocok dapat 1.',
        ],
      },
    },
  },
  {
    slug: 'shard-rush',
    name: 'Shard Rush',
    group: 'spatial',
    difficulty: 'shallow',
    modes: ALL,
    players: { room: [2, 12] },
    minutes: 4,
    preview: 'shards',
    copy: {
      en: {
        tagline: 'Fit six ice shards into the frame before anyone else.',
        steps: [
          'Six pieces, one frame.',
          'Rotate and slide them until the frame is full.',
          'The first complete frame wins.',
        ],
      },
      id: {
        tagline: 'Masukkan enam pecahan es ke bingkai sebelum yang lain.',
        steps: [
          'Enam kepingan, satu bingkai.',
          'Putar dan geser sampai bingkainya penuh.',
          'Bingkai lengkap pertama menang.',
        ],
      },
    },
  },
  {
    slug: 'ghost-maze',
    name: 'Ghost Maze',
    group: 'spatial',
    difficulty: 'mid',
    modes: ALL,
    players: { room: [2, 8] },
    minutes: 6,
    preview: 'maze',
    copy: {
      en: {
        tagline: 'The walls are invisible. Remember every bump to find the way out.',
        steps: [
          'Move one square at a time through a maze you cannot see.',
          'Hit a wall and it lights up for a moment.',
          'Reach the exit for 10 points. A bump costs 1 on Shallow, every second bump on Mid, every third on Deep.',
        ],
      },
      id: {
        tagline: 'Dindingnya tak terlihat. Ingat setiap benturan untuk menemukan jalan keluar.',
        steps: [
          'Melangkah satu kotak sekali di labirin yang tak terlihat.',
          'Menabrak dinding, dindingnya menyala sebentar.',
          'Capai pintu keluar untuk 10 poin. Potongan 1 poin tiap benturan di Dangkal, tiap dua di Sedang, tiap tiga di Dalam.',
        ],
      },
    },
  },

  // Mixed
  {
    slug: 'buzz-rush',
    name: 'Buzz Rush',
    group: 'mixed',
    difficulty: 'shallow',
    modes: ['room'],
    players: { room: [2, 20] },
    minutes: 10,
    preview: 'quiz',
    copy: {
      en: {
        tagline: 'A rapid quiz across maths, memory, logic and space. Buzz first.',
        steps: [
          'Questions come from all four kinds of game.',
          'Buzz in to answer: type the number, or pick one of four.',
          'A wrong answer costs 5 points and locks you out of that question.',
        ],
      },
      id: {
        tagline: 'Kuis kilat soal hitungan, ingatan, logika, dan spasial. Cepat tekan buzzer.',
        steps: [
          'Soal datang dari keempat jenis permainan.',
          'Tekan buzzer untuk menjawab: ketik angkanya, atau pilih satu dari empat.',
          'Salah jawab, poinmu berkurang 5 dan kamu tidak bisa menjawab soal itu lagi.',
        ],
      },
    },
  },
  {
    slug: 'long-swim',
    name: 'The Long Swim',
    group: 'mixed',
    difficulty: 'deep',
    modes: ['solo', 'room'],
    players: { room: [2, 30] },
    minutes: 90,
    preview: 'swim',
    copy: {
      en: {
        tagline: 'Five hundred quick questions. The fewest answers at each checkpoint is out.',
        steps: [
          'Answer as many quick questions as you can, at your own pace. A wrong answer makes you wait.',
          'You pick how far apart the checkpoints are, from 1 minute to 15. There are at most six.',
          'At each one, those with the fewest right answers leave. The last one in the water wins.',
        ],
      },
      id: {
        tagline: 'Lima ratus soal singkat. Jawaban paling sedikit di tiap checkpoint tersingkir.',
        steps: [
          'Jawab sebanyak mungkin soal singkat, sesuai kecepatanmu. Jawaban salah membuatmu menunggu.',
          'Kamu memilih jarak antar checkpoint, dari 1 sampai 15 menit. Paling banyak ada enam.',
          'Di tiap checkpoint, yang jawaban benarnya paling sedikit keluar. Yang terakhir di air menang.',
        ],
      },
    },
  },
]

/** Depth on the dive line, in metres. Every game sits 20 m below the one before */
export function metresFor(game: Game) {
  return (GAMES.indexOf(game) + 1) * 20
}

export const getGame = (slug: string | undefined) => GAMES.find((g) => g.slug === slug)
