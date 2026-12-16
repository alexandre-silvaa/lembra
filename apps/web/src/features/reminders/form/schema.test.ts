import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isoToLocalInput } from '../utils/time';
import { reminderFormSchema } from './schema';

const inFuture = '2099-05-01T10:00';
const valid = { title: 'Dentista', note: '', when: inFuture, timezone: 'America/Sao_Paulo', recurrence: 'none' as const };
const localAgo = (ms: number) => isoToLocalInput(new Date(Date.now() - ms).toISOString(), 'America/Sao_Paulo');

// O campo tem precisão de minuto: com o relógio parado em :45 s o resultado não depende de quando o teste roda.
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T15:00:45Z') }));
afterEach(() => vi.useRealTimers());

const errorOf = async (value: object) => {
  try {
    await reminderFormSchema.validate(value, { abortEarly: false });
    return [];
  } catch (error) {
    return (error as { errors: string[] }).errors;
  }
};

describe('reminderFormSchema', () => {
  it('aceita o caso comum', async () => {
    expect(await errorOf(valid)).toEqual([]);
  });

  it('título de 200 emojis passa; 201 emojis e 201 letras são recusados com a mensagem', async () => {
    expect(await errorOf({ ...valid, title: '🦷'.repeat(200) })).toEqual([]);
    expect(await errorOf({ ...valid, title: '🦷'.repeat(201) })).toContain('O título pode ter até 200 caracteres.');
    expect(await errorOf({ ...valid, title: 'a'.repeat(201) })).toContain('O título pode ter até 200 caracteres.');
  });

  it('título só com espaços é inválido', async () => {
    expect((await errorOf({ ...valid, title: '    ' })).length).toBeGreaterThan(0);
  });

  it('nota de 2000 passa e de 2001 é recusada; vazia vira ausente', async () => {
    expect(await errorOf({ ...valid, note: 'a'.repeat(2000) })).toEqual([]);
    expect((await errorOf({ ...valid, note: 'a'.repeat(2001) })).length).toBeGreaterThan(0);
    const cast = reminderFormSchema.cast({ ...valid, note: '   ' });
    expect(cast.note).toBeUndefined();
  });

  it('horário 30 s no passado ainda vale (tolerância da API); 2 min no passado, não', async () => {
    expect(await errorOf({ ...valid, when: localAgo(30_000) })).toEqual([]);
    expect(await errorOf({ ...valid, when: localAgo(120_000) })).toContain('Escolha um horário que ainda não passou.');
  });

  it('o passado é medido no fuso escolhido, não no do aparelho', async () => {
    // O relógio de São Paulo agora, lido como horário de Tóquio (12 h à frente), já passou.
    const nowInSaoPaulo = isoToLocalInput(new Date().toISOString(), 'America/Sao_Paulo');
    expect(await errorOf({ ...valid, timezone: 'America/Sao_Paulo', when: nowInSaoPaulo })).toEqual([]);
    expect(await errorOf({ ...valid, timezone: 'Asia/Tokyo', when: nowInSaoPaulo })).toContain(
      'Escolha um horário que ainda não passou.',
    );
  });

  it('recusa fuso inexistente e recorrência desconhecida', async () => {
    expect((await errorOf({ ...valid, timezone: 'Marte/Olympus' })).length).toBeGreaterThan(0);
    expect((await errorOf({ ...valid, recurrence: 'yearly' })).length).toBeGreaterThan(0);
  });
});
