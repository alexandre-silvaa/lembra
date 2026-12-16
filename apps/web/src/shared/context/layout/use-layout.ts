import { use } from 'react';
import { LayoutContext, type ILayoutContext } from './layout-context';

export function useLayout(): ILayoutContext {
  const context = use(LayoutContext);
  if (!context) throw new Error('useLayout precisa estar dentro de LayoutProvider.');
  return context;
}
