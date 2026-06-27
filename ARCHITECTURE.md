# Arsitektur & Keputusan Desain

Dokumen ini menjelaskan alasan di balik keputusan teknis utama pada Disbursement API.
Fokusnya bukan pada "apa yang dibangun", melainkan "kenapa dibangun seperti ini" —
trade-off yang saya pertimbangkan, dan apa yang terjadi di kondisi ekstrem seperti
retry, request bersamaan, dan kegagalan dependency. Tiga pertanyaan inti dari coding
test dijawab lebih dulu, disusul keputusan-keputusan pendukung.

---

## 1. Idempotency — memastikan `POST /disbursements` yang diulang tidak menghasilkan duplikat

**Inti keputusan: idempotency key yang disimpan di database, dilingkupi per pengguna, dengan replay respons.**

Skenario yang ingin saya cegah sederhana tapi berbahaya: klien mengirim request,
koneksi timeout sebelum responsnya sampai, lalu klien retry request yang sama persis.
Tanpa perlindungan, dua disbursement terbuat dan uang keluar dua kali. Karena itu
endpoint yang melakukan mutasi (`POST /disbursements` dan `POST /disbursements/batch`)
menerima header `Idempotency-Key` berupa UUID v4.

Mekanismenya saya implementasikan sebagai interceptor
([idempotency.interceptor.ts](src/modules/idempotency/idempotency.interceptor.ts))
dengan alur berikut:

1. **Klaim key dulu, sebelum handler jalan.** Saya `INSERT` satu baris ke
   `idempotency_keys` yang punya constraint unik `(user_id, key)`. Kalau dua request
   identik datang nyaris bersamaan, hanya satu `INSERT` yang lolos; yang lain langsung
   kena pelanggaran unik (`P2002`). Keputusan penting di sini: race penulisan pertama
   diselesaikan **oleh database**, bukan oleh lock di aplikasi yang rapuh dan sulit
   benar di lingkungan multi-instance.
2. **Eksekusi sekali, simpan hasilnya.** Request pemenang menjalankan handler, lalu
   menulis status HTTP dan body respons ke baris yang sama (`completed_at` diisi).
3. **Replay saat diulang.** Request berikutnya dengan key yang sama mengembalikan
   respons tersimpan apa adanya, ditambah header `X-Idempotent-Replayed: true`. Handler
   tidak pernah dijalankan lagi — itulah yang menjamin tidak ada disbursement kedua.
4. **Pengaman terhadap penyalahgunaan key.** Key sama tapi payload berbeda (saya
   bandingkan lewat hash SHA-256 dari method, path, dan body) → `422`, supaya satu key
   tidak dipakai untuk dua maksud berbeda. Key sama sementara request pertama masih
   berjalan → `409`. Dan jika handler gagal, key dilepas kembali agar klien tetap aman
   me-retry.

Setiap key punya TTL 24 jam (`expires_at`) sesuai ketentuan, untuk dibersihkan
belakangan. Saya sengaja memilih Postgres, bukan Redis, untuk menyimpan state ini.
Alasannya: jaminan idempotency di sini harus **durable dan satu nafas dengan transaksi
disbursement**. Catatan idempotency yang ikut commit bersama data dan selamat dari
restart jauh lebih berharga daripada yang sekadar cepat tapi bisa hilang saat Redis
di-flush.

---

## 2. Concurrency & Locking — dua admin menekan "Approve" pada disbursement yang sama

**Inti keputusan: optimistic locking lewat kolom `version` dan satu `UPDATE` bersyarat.**

Bayangkan dua admin membuka disbursement yang sama dan menekan "Approve" pada detik yang
sama. Yang berbahaya bukan sekadar dua update, tapi dua kali enqueue ke bank — artinya
transfer dobel. Jadi titik kritisnya adalah memastikan **hanya satu** approval yang
benar-benar berlaku.

Saya tidak memakai pola baca-lalu-tulis (read, cek status di aplikasi, lalu update),
karena di antara "baca" dan "tulis" ada celah waktu tempat request lain bisa menyelip.
Sebagai gantinya, approval dilakukan dengan satu pernyataan bersyarat tunggal (lihat
[disbursements.service.ts](src/modules/disbursements/disbursements.service.ts)):

```sql
UPDATE disbursements
   SET status = 'APPROVED', version = version + 1, ...
 WHERE id = $1 AND status = 'PENDING' AND version = $expectedVersion;
```

`updateMany` Prisma mengembalikan jumlah baris yang terpengaruh, dan dari situlah saya
tahu siapa yang menang:

- **Satu** admin cocok dengan `status = 'PENDING'` dan `version` yang diharapkan —
  update-nya berlaku dan `version` naik satu.
- Admin **kedua** mengenai **0 baris**, karena status atau version sudah berubah duluan.
  Saat `count === 0`, saya kembalikan `409 Conflict` dengan pesan jelas, bukan diam-diam
  menyetujui ulang.

Aturan transisi statusnya sendiri saya pisahkan sebagai fungsi murni di
[status-transition.ts](src/modules/disbursements/domain/status-transition.ts)
(`PENDING → APPROVED | REJECTED`, dan seterusnya) supaya mudah diuji, tapi penegakan
akhirnya tetap di level database — karena di situlah konkurensi sungguh terjadi.

**Kenapa optimistic, bukan pessimistic (`SELECT ... FOR UPDATE`)?** Approval itu jarang
benar-benar bertabrakan dan prosesnya singkat. Optimistic locking tidak perlu menahan
row lock sepanjang request, jadi lebih hemat dan lebih skalabel saat trafik tinggi, dan
pihak yang kalah mendapat `409` yang jelas — bukan menunggu lock. Trade-off-nya adalah
"pekerjaan terbuang" saat terjadi konflik, tapi di sini nyaris nol karena transaksi yang
kalah hampir tidak melakukan apa-apa sebelum `UPDATE` bersyaratnya gagal. Penulisan audit
log dan enqueue ke antrian sengaja saya letakkan **di dalam/menyusul** transaksi yang
sama, sehingga approval yang kalah tidak meninggalkan efek samping apa pun.

---

## 3. Pemrosesan Asinkron — transfer bank lambat (3–8 detik) dan bisa gagal

**Inti keputusan: approval cukup mengantrekan job; transfer dikerjakan worker latar belakang dengan retry dan exponential backoff.**

Kalau endpoint approval menunggu transfer bank selesai, satu request bisa menggantung
3–8 detik (bahkan lebih lama saat bank lambat atau perlu beberapa kali retry). Itu
menahan thread, memperburuk latensi, dan membuat klien rentan timeout — yang ironisnya
memicu retry dan memperparah keadaan. Karena itu approval dirancang **fire-and-forget**:
ia hanya mengubah status dan **mengantrekan job**, lalu respons HTTP langsung kembali.
Transfer sesungguhnya berjalan terpisah di worker.

Beberapa keputusan penting pada bagian ini:

- **Antrian disembunyikan di balik port/adapter.** Service hanya bergantung pada
  interface `DisbursementQueue`
  ([disbursement-queue.interface.ts](src/modules/worker/queue/disbursement-queue.interface.ts)),
  bukan pada teknologi antriannya. Driver default adalah **BullMQ di atas Redis**
  ([bullmq-queue.adapter.ts](src/modules/worker/queue/bullmq-queue.adapter.ts)) demi
  durabilitas dan kemampuan menjalankan banyak worker sekaligus. Untuk pengembangan
  satu-instance tersedia [adapter in-memory](src/modules/worker/queue/in-memory-queue.adapter.ts)
  dengan semantik retry yang identik, dipilih lewat `QUEUE_DRIVER`. Inilah yang membuat
  arsitektur bisa di-swap ke message broker lain tanpa menyentuh logika bisnis.
- **Retry dengan exponential backoff.** Kegagalan bank yang transien di-retry hingga
  `WORKER_MAX_RETRIES` kali dengan jeda `base · 2^(n-1)` → 1s, 2s, 4s. BullMQ
  menyediakan ini secara native; adapter in-memory mereproduksi pola yang sama supaya
  perilaku konsisten di kedua driver.
- **Penanganan akhir yang aman.** Saat sukses, baris berpindah `PROCESSING → SUCCESS`;
  saat semua retry habis, berpindah `PROCESSING → FAILED` lengkap dengan `failure_reason`.
  Setiap transisi tetap memakai **`updateMany` bersyarat** (pengaman optimistic yang sama
  seperti di bagian 2), jadi worker tidak mungkin menghidupkan kembali disbursement yang
  sudah final, dan dua worker tidak mungkin memproses job yang sama secara dobel. Semua
  transisi dicatat ke audit log dengan `actor = 'system'`.
- **Bisa diamati.** `GET /health` melaporkan kedalaman antrian dan latensi database, dan
  setiap request maupun job membawa `request_id` yang sama di seluruh log JSON
  terstruktur sehingga satu transaksi bisa ditelusuri ujung ke ujung.

---

## Keputusan pendukung

### Penyimpanan refresh token
Refresh token saya simpan di Postgres sebagai **hash SHA-256**, tidak pernah dalam bentuk
plaintext, beserta `expires_at` dan `revoked_at`. Setiap kali di-refresh, token lama
dicabut dan token baru diterbitkan (**rotasi**). Pilihan ini memungkinkan pencabutan dan
logout dari sisi server, sekaligus membatasi dampak bila satu token bocor — sesuatu yang
tidak bisa diberikan oleh JWT stateless murni. Sebaliknya, access token sengaja dibuat
berumur pendek (15 menit) dan tetap stateless agar verifikasinya murah dan tidak perlu
menyentuh database di setiap request. Singkatnya: token yang sering dipakai dibuat cepat,
token yang jarang dipakai tapi berisiko tinggi dibuat bisa dicabut.

### Uang sebagai `BigInt`
Nominal dan biaya disimpan sebagai `BIGINT` (satuan minor, bilangan bulat) dan diolah
sebagai `BigInt` JavaScript untuk menghindari galat pembulatan floating-point yang fatal
untuk urusan uang. Biaya admin (flat 0,5%) saya tulis sebagai fungsi murni dengan
pembulatan integer half-up dan diuji unit
([fee-calculator.ts](src/modules/disbursements/domain/fee-calculator.ts)). Karena JSON
tidak mengenal `BigInt`, ada satu shim global `BigInt.toJSON` yang men-serialisasinya
sebagai angka biasa di respons.

### Struktur berlapis
Tanggung jawab dipisah dengan tegas: controller mengurus HTTP, service memegang logika
bisnis dan batas transaksi, modul domain murni (`fee-calculator`, `status-transition`)
menampung aturan yang mudah diuji tanpa I/O, dan lapisan Prisma menangani persistensi.
Hal-hal lintas-potong (autentikasi, rate limiting, idempotency, logging, audit, dan
envelope error) saya tempatkan sebagai guard/interceptor/filter, supaya kode bisnis tetap
ramping dan tidak tercampur urusan infrastruktur.
