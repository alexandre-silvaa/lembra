export const remindersKeys = {
  all: (userId: string) => ['reminders', userId] as const,
  pending: (userId: string) => ['reminders', userId, 'pending'] as const,
  history: (userId: string) => ['reminders', userId, 'history'] as const,
};
