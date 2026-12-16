type Listener = () => void;
const listeners = new Set<Listener>();

/** A feature de sessão assina; o cliente HTTP só avisa, sem importar nenhuma feature. */
export function onSessionExpired(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitSessionExpired(): void {
  listeners.forEach((listener) => listener());
}
