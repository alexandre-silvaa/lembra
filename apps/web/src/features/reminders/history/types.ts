export type IHistoryRow = {
  readonly id: string;
  readonly title: string;
  readonly when: string;
  readonly statusLabel: 'Concluído' | 'Não enviado' | 'Avisado' | 'Não concluído';
};

export type IHistoryPresentation = {
  readonly rows: readonly IHistoryRow[];
  readonly loading: boolean;
  readonly error: boolean;
  readonly hasMore: boolean;
  readonly onLoadMore: () => void;
  readonly onRetry: () => void;
  readonly onBack: () => void;
};
