export const remindersKeys = {
  all: (userId: string) => ['reminders', userId] as const,
  pending: (userId: string) => ['reminders', userId, 'pending'] as const,
  one: (userId: string, id: string | undefined) => ['reminders', userId, 'one', id] as const,
  history: (userId: string) => ['reminders', userId, 'history'] as const,
};
