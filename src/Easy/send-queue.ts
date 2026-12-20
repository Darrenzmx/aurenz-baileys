export type SendQueueOptions = {
	/** minimum gap between two queued tasks. Default 1000 ms */
	minDelayMs?: number
	/** random extra gap (0..jitterMs) added on top of `minDelayMs`. Default 1500 ms */
	jitterMs?: number
	/** hard ceiling for tasks started in any 60 s window. Default 20. `0` disables the ceiling */
	maxPerMinute?: number
	/** test hooks */
	sleep?: (ms: number) => Promise<void>
	now?: () => number
	random?: () => number
}

export type SendQueue = {
	/** Runs `task` after every task queued before it, respecting the delay and per-minute ceiling. */
	add<T>(task: () => Promise<T>): Promise<T>
	/** Number of tasks waiting or running */
	readonly size: number
}

const defaultSleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/**
 * A serial queue that spaces tasks out, meant for `sock.sendMessage` calls.
 * Sending bursts to many chats at machine speed is one of the clearest signals WhatsApp
 * uses against an account. This does not make mass messaging safe, it only stops
 * the library from being the reason for a burst.
 *
 * A failing task rejects its own promise and does not stop the queue.
 */
export const createSendQueue = (options: SendQueueOptions = {}): SendQueue => {
	const minDelayMs = Math.max(0, options.minDelayMs ?? 1000)
	const jitterMs = Math.max(0, options.jitterMs ?? 1500)
	const maxPerMinute = Math.max(0, options.maxPerMinute ?? 20)
	const sleep = options.sleep ?? defaultSleep
	const now = options.now ?? Date.now
	const random = options.random ?? Math.random

	let tail: Promise<unknown> = Promise.resolve()
	let pending = 0
	let lastStart = 0
	const startTimes: number[] = []

	const waitForTurn = async () => {
		if (lastStart) {
			const gap = minDelayMs + Math.floor(random() * jitterMs)
			const wait = lastStart + gap - now()
			if (wait > 0) {
				await sleep(wait)
			}
		}

		if (maxPerMinute > 0) {
			for (;;) {
				const t = now()
				while (startTimes.length && t - startTimes[0]! >= 60_000) {
					startTimes.shift()
				}

				if (startTimes.length < maxPerMinute) {
					break
				}

				await sleep(Math.max(1, 60_000 - (t - startTimes[0]!)))
			}
		}

		lastStart = now()
		startTimes.push(lastStart)
	}

	return {
		add<T>(task: () => Promise<T>): Promise<T> {
			pending += 1
			const run = tail.then(async () => {
				try {
					await waitForTurn()
					return await task()
				} finally {
					pending -= 1
				}
			})
			// keep the chain alive when a task rejects
			tail = run.catch(() => undefined)
			return run
		},
		get size() {
			return pending
		}
	}
}
