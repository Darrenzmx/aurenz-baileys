import { Boom } from '@hapi/boom'
import { describe, expect, it, jest } from '@jest/globals'
import { EventEmitter } from 'events'
import { attachEasyHandlers } from '../../Easy/connect'
import { DisconnectReason } from '../../Types'

const flush = () => new Promise<void>(resolve => setImmediate(resolve))

type PairingFn = (phone: string) => Promise<string>

const makeFake = (opts: { registered?: boolean; pairing?: PairingFn } = {}) => {
	const emitter = new EventEmitter()
	const requestPairingCode = jest.fn<PairingFn>(opts.pairing ?? (async () => 'ABCD1234'))
	const sock = {
		ev: { on: (event: string, listener: (...args: unknown[]) => void) => emitter.on(event, listener) },
		authState: { creds: { registered: opts.registered ?? false } },
		requestPairingCode
	}
	return { sock: sock as never, emitter, requestPairingCode }
}

describe('attachEasyHandlers', () => {
	it('forwards QR strings when no phone number is set', () => {
		const { sock, emitter, requestPairingCode } = makeFake()
		const onQR = jest.fn()
		attachEasyHandlers(sock, async () => {}, { onQR })

		emitter.emit('connection.update', { qr: 'qr-1' })
		emitter.emit('connection.update', { qr: 'qr-2' })

		expect(onQR.mock.calls).toEqual([['qr-1'], ['qr-2']])
		expect(requestPairingCode).not.toHaveBeenCalled()
	})

	it('requests a pairing code once, with the normalised number, and formats it', async () => {
		const { sock, emitter, requestPairingCode } = makeFake()
		const onPairingCode = jest.fn()
		const onQR = jest.fn()
		attachEasyHandlers(sock, async () => {}, { phoneNumber: '+62 812-3456-7890', onPairingCode, onQR })

		emitter.emit('connection.update', { qr: 'qr-1' })
		emitter.emit('connection.update', { qr: 'qr-2' })
		await flush()
		emitter.emit('connection.update', { qr: 'qr-3' })
		await flush()

		expect(requestPairingCode).toHaveBeenCalledTimes(1)
		expect(requestPairingCode).toHaveBeenCalledWith('6281234567890')
		expect(onPairingCode).toHaveBeenCalledWith('ABCD-1234', '6281234567890')
		expect(onQR).not.toHaveBeenCalled()
	})

	it('does nothing for a session that is already registered', async () => {
		const { sock, emitter, requestPairingCode } = makeFake({ registered: true })
		const onQR = jest.fn()
		attachEasyHandlers(sock, async () => {}, { phoneNumber: '6281234567890', onQR })

		emitter.emit('connection.update', { qr: 'qr-1' })
		await flush()

		expect(requestPairingCode).not.toHaveBeenCalled()
		expect(onQR).not.toHaveBeenCalled()
	})

	it('reports a refused request and waits out the cooldown before trying again', async () => {
		const pairing = jest.fn<PairingFn>().mockRejectedValueOnce(new Error('rate-overlimit'))
		pairing.mockResolvedValue('ZZZZ9999')
		const { sock, emitter, requestPairingCode } = makeFake({ pairing })
		const onError = jest.fn()
		const onPairingCode = jest.fn()
		attachEasyHandlers(sock, async () => {}, {
			phoneNumber: '6281234567890',
			onError,
			onPairingCode,
			pairingRetryCooldownMs: 50
		})

		emitter.emit('connection.update', { qr: 'a' })
		await flush()
		expect(onError).toHaveBeenCalledTimes(1)

		// still inside the cooldown: no new request
		emitter.emit('connection.update', { qr: 'b' })
		await flush()
		expect(requestPairingCode).toHaveBeenCalledTimes(1)

		await new Promise(resolve => setTimeout(resolve, 70))
		emitter.emit('connection.update', { qr: 'c' })
		await flush()
		expect(requestPairingCode).toHaveBeenCalledTimes(2)
		expect(onPairingCode).toHaveBeenCalledWith('ZZZZ-9999', '6281234567890')
	})

	it('throws at attach time for an unusable phone number', () => {
		const { sock } = makeFake()
		expect(() => attachEasyHandlers(sock, async () => {}, { phoneNumber: '0812345678' })).toThrow(/country code/)
	})

	it('saves creds one write at a time and reports a failed save without throwing', async () => {
		const { sock, emitter } = makeFake()
		let active = 0
		let maxActive = 0
		const saveCreds = jest.fn(async () => {
			active += 1
			maxActive = Math.max(maxActive, active)
			await new Promise(resolve => setTimeout(resolve, 5))
			active -= 1
			if (saveCreds.mock.calls.length === 2) {
				throw new Error('disk full')
			}
		})
		const onError = jest.fn()
		attachEasyHandlers(sock, saveCreds, { onError })

		emitter.emit('creds.update')
		emitter.emit('creds.update')
		emitter.emit('creds.update')
		await new Promise(resolve => setTimeout(resolve, 60))

		expect(saveCreds).toHaveBeenCalledTimes(3)
		expect(maxActive).toBe(1)
		expect(onError).toHaveBeenCalledTimes(1)
	})

	it('calls onOpen and onClose, and flags a logged-out close', () => {
		const { sock, emitter } = makeFake()
		const onOpen = jest.fn()
		const onClose = jest.fn()
		const onOpenSock = jest.fn()
		attachEasyHandlers(sock, async () => {}, { onOpen, onClose }, onOpenSock)

		emitter.emit('connection.update', { connection: 'open' })
		expect(onOpenSock).toHaveBeenCalledTimes(1)

		const loggedOut = new Boom('logged out', { statusCode: DisconnectReason.loggedOut })
		emitter.emit('connection.update', { connection: 'close', lastDisconnect: { error: loggedOut, date: new Date() } })
		emitter.emit('connection.update', {
			connection: 'close',
			lastDisconnect: { error: new Error('net'), date: new Date() }
		})

		expect(onClose.mock.calls[0]![0]).toMatchObject({ statusCode: DisconnectReason.loggedOut, loggedOut: true })
		expect(onClose.mock.calls[1]![0]).toMatchObject({ statusCode: undefined, loggedOut: false })
	})
})
