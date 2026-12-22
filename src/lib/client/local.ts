// The on-phone build (local/README.md): the app without a server, set when the screens are
// exported for the Android app. Everything else compiles this to `false` and drops the branches.
export const IS_LOCAL = process.env.NEXT_PUBLIC_ON_LOCAL === '1'

/**
 * Can the diary be reached? On the phone alone it always can, in airplane mode too: nothing waits
 * for a connection there. Asking the internet (Open Food Facts, an AI) is another matter.
 */
export const serverReachable = () => IS_LOCAL || typeof navigator === 'undefined' || navigator.onLine !== false
