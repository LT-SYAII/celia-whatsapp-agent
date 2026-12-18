const ts = () => new Date().toISOString().slice(0, 19).replace('T', ' ')

export const log = (...args) => console.log(`[${ts()}]`, ...args)
export const warn = (...args) => console.warn(`[${ts()}] WARN`, ...args)
export const error = (...args) => console.error(`[${ts()}] ERROR`, ...args)
