import { connectEasy } from '../src'

// QR:           pnpm example:easy
// Pairing code: PHONE=6281234567890 pnpm example:easy   (country code, no leading 0)
const phoneNumber = process.env.PHONE

const { sock } = await connectEasy({
	sessionDir: 'auth_info',
	phoneNumber,
	onQR: qr => console.log('Scan this QR string with WhatsApp > Linked devices (render it with any QR library):\n', qr),
	onPairingCode: code => console.log(`Pairing code: ${code}\nWhatsApp > Linked devices > Link with phone number`),
	onOpen: () => console.log('Connected'),
	onClose: ({ statusCode, loggedOut }) => {
		console.log(`Closed (status ${statusCode ?? 'none'})`)
		if (loggedOut) {
			console.log('Logged out. Delete the auth_info folder and link again.')
			process.exit(0)
		}
	},
	onError: error => console.error('Problem:', error)
})

sock.ev.on('messages.upsert', ({ messages }) => {
	for (const m of messages) {
		console.log('message from', m.key.remoteJid)
	}
})
