/**
 * Normalises a phone number for `requestPairingCode`.
 * Accepts `+62 812-3456-7890`, `6281234567890`, `(62) 812 3456 7890`, ...
 * Throws a descriptive error for numbers WhatsApp would reject anyway, such as local
 * format with a leading 0 (`0812...`), which is the most common cause of a pairing code that never links.
 */
export const normalizePhoneNumber = (input: string): string => {
	const digits = String(input ?? '').replace(/[^\d]/g, '')

	if (!digits) {
		throw new Error('Phone number is empty. Use the full international format, e.g. 6281234567890')
	}

	if (digits.startsWith('0')) {
		throw new Error(
			`Phone number "${input}" starts with 0. Use the country code instead of the leading 0 (Indonesia: 0812... -> 62812...)`
		)
	}

	if (digits.length < 8 || digits.length > 15) {
		throw new Error(`Phone number "${input}" must be 8-15 digits including the country code`)
	}

	return digits
}

/** `ABCD1234` -> `ABCD-1234`. Codes of any other length are returned unchanged. */
export const formatPairingCode = (code: string): string => {
	return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code
}
