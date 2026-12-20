# aurenz-baileys

Library WhatsApp Web (TypeScript) berbasis [Baileys](https://github.com/WhiskeySockets/Baileys), dengan helper tambahan buat konek yang simpel: **QR atau pairing code**, reconnect otomatis, dan antrian kirim pesan.

> Ini fork dari WhiskeySockets/Baileys (lisensi MIT) di versi library `7.2.4`. Semua kredit inti protokol ke tim upstream. Dokumentasi lengkap API dasarnya ada di <https://baileys.wiki>.
> Bukan produk resmi WhatsApp. Pakai dengan tanggung jawab sendiri dan patuhi ToS WhatsApp.

## Install

```bash
npm i aurenz-baileys
# peer dependency opsional sesuai kebutuhan: better-sqlite3, jimp, link-preview-js, audio-decode
```

Butuh Node.js 20+.

## Konek paling simpel

```ts
import { connectEasy } from 'aurenz-baileys'

const { sock } = await connectEasy({
	sessionDir: 'auth_info',
	phoneNumber: '6281234567890', // hapus baris ini kalau mau pakai QR
	onPairingCode: code => console.log('Pairing code:', code),
	onQR: qr => console.log('QR string:', qr),
	onOpen: () => console.log('Connected'),
	onClose: ({ loggedOut }) => loggedOut && console.log('Logged out, hapus folder session lalu link ulang')
})

sock.ev.on('messages.upsert', ({ messages }) => console.log(messages))
```

- **Pairing code**: isi `phoneNumber` dengan kode negara, tanpa `0` di depan (`0812...` salah, `62812...` benar). Kode muncul lewat `onPairingCode`, masukin di WhatsApp > Perangkat tertaut > Tautkan dengan nomor telepon.
- **QR**: kosongin `phoneNumber`, string QR dikirim ke `onQR`. Render pakai library QR apa aja.
- Default-nya: tanpa full history sync, tidak maksa status online saat konek, reconnect pakai backoff (berhenti sendiri kalau logged out atau sesi diganti perangkat lain), cek versi WA Web dengan timeout 5 detik.
- Semua opsi `makeWASocket` bisa dititipkan lewat `socketConfig`.
- `makeWASocket` bawaan upstream tetap bisa dipakai langsung kalau mau kontrol penuh.

## Antrian kirim pesan

```ts
import { createSendQueue } from 'aurenz-baileys'

const queue = createSendQueue({ minDelayMs: 1000, jitterMs: 1500, maxPerMinute: 20 })
await queue.add(() => sock.sendMessage(jid, { text: 'halo' }))
```

Pesan dikirim satu-satu dengan jeda acak dan batas per menit. Ini cuma mencegah library jadi penyebab lonjakan kirim; **bukan jaminan anti-ban**.

## Soal ban

Tidak ada library yang bisa menjamin nomor aman. Faktor terbesarnya ada di cara pakai: broadcast massal, spam ke orang yang tidak kenal, nomor baru yang langsung agresif, dan banyak laporan dari penerima. Pakai nomor yang tidak penting dulu buat tes.

## Development

```bash
pnpm install
pnpm run build
pnpm run lint
pnpm test
pnpm run example:easy
```

## Lisensi

MIT. Copyright Aurenz dan Rajeh Taher/WhiskeySockets. File `LICENSE` wajib ikut disertakan kalau kamu menyebarkan ulang.
