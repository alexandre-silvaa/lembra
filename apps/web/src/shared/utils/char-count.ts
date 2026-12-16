/** Conta pontos de código, não unidades UTF-16: um emoji vale 1, como na API. */
export const charCount = (value: string): number => [...value].length;
