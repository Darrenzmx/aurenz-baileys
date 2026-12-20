import type { Boom } from '@hapi/boom'
import makeWASocket from '../Socket/index'
import type { ConnectionState, UserFacingSocketConfig } from '../Types/index'
import { DisconnectReason } from '../Types/index'
import { makeCacheableSignalKeyStore } from '../Utils/auth-utils'
import { fetchLatestBaileysVersion } from '../Utils/generics'
import type { ILogger } from '../Utils/logger'
import defaultLogger from '../Utils/logger'
import { useMultiFileAuthState } from '../Utils/use-multi-file-auth-state'
import { formatPairingCode, normalizePhoneNumber } from './pairing'

export type EasySocket = ReturnType<typeof makeWASocket>

export type EasyCloseInfo = {
	/** HTTP-like status from the disconnect error, when there is one */
	statusCode?: number
	/** true when the session is gone for good: scan/pair again, reconnecting cannot help */
	loggedOut: boolean
	error?: Error
}

export type EasyConnectOptions = {
	/** Folder that holds the session. Default `auth_info`. Keep it private and backed up. */
	sessionDir?: string
	/**
	 * Link with a pairing code instead of a QR. International format without the leading 0,
	 * e.g. `6281234567890`. `+`, spaces and dashes are stripped.
	 */
	phoneNumber?: string
	/** Called with every new QR string while the session is not paired and no `phoneNumber` was given */
	onQR?: (qr: string) => void
	/** Called with the code formatted as `ABCD-1234`. Enter it in WhatsApp > Linked devices > Link with phone number */
	onPairingCode?: (code: string, phoneNumber: string) => void
	onOpen?: (sock: EasySocket) => void
	onClose?: (info: EasyCloseInfo) => void
	/** Non-fatal problems: a refused pairing code request, a failed creds save, ... */
	onError?: (error: unknown) => void
	logger?: ILogger
	/** Ask the upstream repo for the latest WA Web version before connecting. Default true. Falls back to the bundled version. */
	fetchLatestVersion?: boolean
	/** How long to wait for that lookup. Default 5000 ms */
	versionTimeoutMs?: number
	/** Wait this long after a refused pairing code request before another attempt is allowed. Default 60000 ms */
	pairingRetryCooldownMs?: number
	/** Anything accepted by `makeWASocket`, applied after the defaults of this helper */
	socketConfig?: Partial<Omit<UserFacingSocketConfig, 'auth' | 'autoConnect'>>
}

type HandlerTarget = Pick<EasySocket, 'ev' | 'authState' | 'requestPairingCode'>

type HandlerOptions = Pick<
	EasyConnectOptions,
	'phoneNumber' | 'onQR' | 'onPairingCode' | 'onOpen' | 'onClose' | 'onError' | 'pairingRetryCooldownMs'
>

/**
 * Wires QR / pairing code delivery, credential saving and open/close callbacks to a socket.
 * Exposed separately so it can be tested without a network connection.
 */
export const attachEasyHandlers = (
	sock: HandlerTarget,
	saveCreds: () => Promise<void>,
	options: HandlerOptions,
	onOpenSock?: () => void
) => {
	const phoneNumber = options.phoneNumber ? normalizePhoneNumber(options.phoneNumber) : undefined
	const cooldownMs = options.pairingRetryCooldownMs ?? 60_000
	let pairingBusy = false
	let pairingRequested = false
	let retryAt = 0

	// save one at a time so two quick updates cannot interleave their writes
	let saveChain: Promise<void> = Promise.resolve()
	sock.ev.on('creds.update', () => {
		saveChain = saveChain
			.then(() => saveCreds())
			.catch(error => {
				options.onError?.(error)
			})
	})

	sock.ev.on('connection.update', (update: Partial<ConnectionState>) => {
		const { qr, connection, lastDisconnect } = update

		if (qr && !sock.authState.creds.registered) {
			if (!phoneNumber) {
				options.onQR?.(qr)
			} else if (!pairingBusy && !pairingRequested && Date.now() >= retryAt) {
				pairingBusy = true
				sock
					.requestPairingCode(phoneNumber)
					.then(code => {
						pairingRequested = true
						options.onPairingCode?.(formatPairingCode(code), phoneNumber)
					})
					.catch(error => {
						// do not hammer WhatsApp: wait before the next qr event may trigger another request
						retryAt = Date.now() + cooldownMs
						options.onError?.(error)
					})
					.finally(() => {
						pairingBusy = false
					})
			}
		}

		if (connection === 'open') {
			pairingRequested = false
			onOpenSock?.()
		}

		if (connection === 'close') {
			pairingRequested = false
			const error = lastDisconnect?.error as Boom | undefined
			const statusCode = error?.output?.statusCode
			options.onClose?.({
				statusCode,
				loggedOut: statusCode === DisconnectReason.loggedOut,
				error
			})
		}
	})
}

const lookupVersion = async (timeoutMs: number) => {
	let timer: ReturnType<typeof setTimeout> | undefined
	const timeout = new Promise<undefined>(resolve => {
		timer = setTimeout(() => resolve(undefined), timeoutMs)
	})
	try {
		const result = await Promise.race([fetchLatestBaileysVersion(), timeout])
		return result?.isLatest ? result.version : undefined
	} catch {
		return undefined
	} finally {
		if (timer) {
			clearTimeout(timer)
		}
	}
}

/**
 * The shortest path to a working connection.
 *
 * ```ts
 * const { sock } = await connectEasy({
 *   phoneNumber: '6281234567890', // leave out to get a QR through onQR
 *   onPairingCode: code => console.log('Pairing code:', code),
 *   onOpen: () => console.log('connected')
 * })
 * ```
 *
 * Defaults tuned for a calm, lightweight session: no full history sync, no forced
 * "online" presence on connect (the phone keeps its notifications), automatic reconnect with
 * exponential backoff, and a cached signal key store. Reconnecting stops on its own when the
 * session is logged out or replaced by another client.
 *
 * Returns right away. `ready` settles when the connection opens; it rejects if the
 * connection ends and no reconnect follows (for example the QR codes ran out).
 */
export const connectEasy = async (options: EasyConnectOptions = {}) => {
	const logger = options.logger ?? defaultLogger.child({ class: 'aurenz' })

	// fail before opening anything when the number is unusable
	if (options.phoneNumber) {
		normalizePhoneNumber(options.phoneNumber)
	}

	const { state, saveCreds } = await useMultiFileAuthState(options.sessionDir ?? 'auth_info')

	const version =
		options.fetchLatestVersion === false ? undefined : await lookupVersion(options.versionTimeoutMs ?? 5000)

	const sock = makeWASocket({
		...(version ? { version } : {}),
		logger,
		markOnlineOnConnect: false,
		syncFullHistory: false,
		reconnect: true,
		...options.socketConfig,
		auth: {
			creds: state.creds,
			keys: makeCacheableSignalKeyStore(state.keys, logger)
		},
		autoConnect: false
	})

	attachEasyHandlers(sock, saveCreds, options, () => options.onOpen?.(sock))

	const ready = sock.connect()
	ready.catch(error => {
		options.onError?.(error)
	})

	return { sock, ready }
}
