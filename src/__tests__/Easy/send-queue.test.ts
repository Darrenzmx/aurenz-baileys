import { describe, expect, it } from '@jest/globals'
import { createSendQueue } from '../../Easy/send-queue'

/** a fake clock: sleep() advances time instead of waiting */
const fakeClock = () => {
	let t = 1_000_000
	const sleeps: number[] = []
	return {
		now: () => t,
		sleep: async (ms: number) => {
			sleeps.push(ms)
			t += ms
		},
		sleeps
	}
}

describe('createSendQueue', () => {
	it('runs tasks one at a time, in order', async () => {
		const clock = fakeClock()
		const queue = createSendQueue({ ...clock, minDelayMs: 0, jitterMs: 0, maxPerMinute: 0 })
		const order: number[] = []
		let running = 0
		let maxRunning = 0

		const make = (n: number) => async () => {
			running += 1
			maxRunning = Math.max(maxRunning, running)
			await Promise.resolve()
			order.push(n)
			running -= 1
			return n
		}

		const results = await Promise.all([queue.add(make(1)), queue.add(make(2)), queue.add(make(3))])
		expect(results).toEqual([1, 2, 3])
		expect(order).toEqual([1, 2, 3])
		expect(maxRunning).toBe(1)
		expect(queue.size).toBe(0)
	})

	it('waits at least minDelayMs plus jitter between tasks, but not before the first', async () => {
		const clock = fakeClock()
		const queue = createSendQueue({ ...clock, minDelayMs: 1000, jitterMs: 500, random: () => 0.5 })

		await queue.add(async () => 'a')
		expect(clock.sleeps).toEqual([])

		await queue.add(async () => 'b')
		expect(clock.sleeps).toEqual([1250])
	})

	it('keeps going after a task rejects, and rejects only that task', async () => {
		const clock = fakeClock()
		const queue = createSendQueue({ ...clock, minDelayMs: 0, jitterMs: 0, maxPerMinute: 0 })

		const failing = queue.add(async () => {
			throw new Error('boom')
		})
		const after = queue.add(async () => 'still works')

		await expect(failing).rejects.toThrow('boom')
		await expect(after).resolves.toBe('still works')
		expect(queue.size).toBe(0)
	})

	it('never starts more than maxPerMinute tasks inside a 60 s window', async () => {
		const clock = fakeClock()
		const queue = createSendQueue({ ...clock, minDelayMs: 0, jitterMs: 0, maxPerMinute: 3 })
		const startedAt: number[] = []

		for (let i = 0; i < 7; i++) {
			await queue.add(async () => {
				startedAt.push(clock.now())
			})
		}

		for (let i = 0; i < startedAt.length; i++) {
			const inWindow = startedAt.filter(s => s <= startedAt[i]! && startedAt[i]! - s < 60_000)
			expect(inWindow.length).toBeLessThanOrEqual(3)
		}
	})
})
