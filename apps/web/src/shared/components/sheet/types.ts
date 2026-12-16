import type { ReactNode } from 'react';

export type ISheet = {
  readonly open: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
};
