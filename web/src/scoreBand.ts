/** A colour for a score: green from 85, the accent from 70, amber from 50, red below. */
export const band = (score: number) => (score >= 85 ? '#2e9e5b' : score >= 70 ? 'var(--color-accent)' : score >= 50 ? '#c8902a' : 'var(--color-danger)')
