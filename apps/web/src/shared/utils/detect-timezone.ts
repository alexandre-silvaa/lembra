/** Fuso do aparelho, usado só como valor inicial; cada lembrete guarda o seu. */
export const detectTimezone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;
