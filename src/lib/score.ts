/** A score as it reads, with a real minus sign when a game has taken points away */
export const signed = (n: number) => (n < 0 ? `−${-n}` : String(n))
