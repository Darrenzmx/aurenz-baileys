import { describe, expect, it } from '@jest/globals'
import { formatPairingCode, normalizePhoneNumber } from '../../Easy/pairing'

describe('normalizePhoneNumber', () => {
	it('strips +, spaces, dashes and brackets', () => {
		expect(normalizePhoneNumber('+62 812-3456-7890')).toBe('6281234567890')
		expect(normalizePhoneNumber('(62) 812 3456 7890')).toBe('6281234567890')
		expect(normalizePhoneNumber('6281234567890')).toBe('6281234567890')
	})

	it('rejects a leading 0 with a hint about the country code', () => {
		expect(() => normalizePhoneNumber('081234567890')).toThrow(/country code/)
	})

	it('rejects empty and non-numeric input', () => {
		expect(() => normalizePhoneNumber('')).toThrow(/empty/)
		expect(() => normalizePhoneNumber('abc')).toThrow(/empty/)
		expect(() => normalizePhoneNumber(undefined as unknown as string)).toThrow(/empty/)
	})

	it('rejects numbers outside 8-15 digits', () => {
		expect(() => normalizePhoneNumber('1234567')).toThrow(/8-15 digits/)
		expect(() => normalizePhoneNumber('1'.repeat(16))).toThrow(/8-15 digits/)
		expect(normalizePhoneNumber('12345678')).toBe('12345678')
		expect(normalizePhoneNumber('1'.repeat(15))).toBe('1'.repeat(15))
	})
})

describe('formatPairingCode', () => {
	it('splits an 8 character code in the middle', () => {
		expect(formatPairingCode('ABCD1234')).toBe('ABCD-1234')
	})

	it('leaves other lengths alone', () => {
		expect(formatPairingCode('ABC')).toBe('ABC')
		expect(formatPairingCode('')).toBe('')
	})
})
