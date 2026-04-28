/** True when not running in production — enables local dev features like ADC. */
export const isDevMode = process.env.NODE_ENV !== 'production'
