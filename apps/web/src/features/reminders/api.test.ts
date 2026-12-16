import { http as mswHttp, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { IReminderApi } from '@/shared/@types/api';
import { server } from '@/test/server';
import { remindersApi } from './api';

const reminder: IReminderApi = {
  id: 'r1',
  title: 'Dentista',
  note: null,
  dueAt: '2026-12-16T11:00:00.000Z',
  timezone: 'America/Sao_Paulo',
  recurrence: null,
  status: 'pending',
};

describe('remindersApi', () => {
  it('list repassa status, cursor e limite', async () => {
    let url: URL | undefined;
    server.use(
      mswHttp.get('/api/reminders', ({ request }) => {
        url = new URL(request.url);
        return HttpResponse.json({ items: [reminder], nextCursor: 'c2' });
      }),
    );
    const page = await remindersApi.list({ status: 'history', cursor: 'c1', limit: 20 });
    expect(url?.searchParams.get('status')).toBe('history');
    expect(url?.searchParams.get('cursor')).toBe('c1');
    expect(url?.searchParams.get('limit')).toBe('20');
    expect(page.nextCursor).toBe('c2');
  });

  it('create, update, remove, complete e snooze usam o verbo, o caminho e o corpo certos', async () => {
    const seen: string[] = [];
    const record = (name: string) => async ({ request }: { request: Request }) => {
      seen.push(`${name} ${request.method} ${new URL(request.url).pathname} ${await request.text()}`);
      return name === 'remove' ? new HttpResponse(null, { status: 204 }) : HttpResponse.json(reminder);
    };
    server.use(
      mswHttp.post('/api/reminders', record('create')),
      mswHttp.patch('/api/reminders/r1', record('update')),
      mswHttp.delete('/api/reminders/r1', record('remove')),
      mswHttp.post('/api/reminders/r1/complete', record('complete')),
      mswHttp.post('/api/reminders/r1/snooze', record('snooze')),
    );
    const body = { title: 'Dentista', dueAt: reminder.dueAt, timezone: reminder.timezone, recurrence: null };
    await remindersApi.create(body);
    await remindersApi.update('r1', { note: null });
    await remindersApi.remove('r1');
    await remindersApi.complete('r1');
    await remindersApi.snooze('r1', 10);
    expect(seen).toEqual([
      `create POST /api/reminders ${JSON.stringify(body)}`,
      'update PATCH /api/reminders/r1 {"note":null}',
      'remove DELETE /api/reminders/r1 ',
      'complete POST /api/reminders/r1/complete ',
      'snooze POST /api/reminders/r1/snooze {"minutes":10}',
    ]);
  });
});
