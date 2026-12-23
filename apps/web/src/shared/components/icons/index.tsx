import type { ReactNode } from 'react';

type IIcon = { readonly className?: string };

function Icon({ className = 'size-6', children }: IIcon & { readonly children: ReactNode }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

export const GearIcon = (props: IIcon) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M10.3 3h3.4l.5 2.6 1.8 1 2.5-.9 1.7 3-2 1.7v2.1l2 1.7-1.7 3-2.5-.9-1.8 1-.5 2.7h-3.4l-.5-2.7-1.8-1-2.5.9-1.7-3 2-1.7v-2.1l-2-1.7 1.7-3 2.5.9 1.8-1z" />
  </Icon>
);
export const RepeatIcon = (props: IIcon) => (
  <Icon {...props}>
    <path d="M17 2l3 3-3 3M20 5H8a4 4 0 0 0-4 4v1M7 22l-3-3 3-3M4 19h12a4 4 0 0 0 4-4v-1" />
  </Icon>
);
export const CalendarIcon = (props: IIcon) => (
  <Icon {...props}>
    <path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />
  </Icon>
);
export const CloseIcon = (props: IIcon) => (
  <Icon {...props}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);
export const EyeIcon = (props: IIcon) => (
  <Icon {...props}>
    <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </Icon>
);
export const EyeOffIcon = (props: IIcon) => (
  <Icon {...props}>
    <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM4 4l16 16" />
  </Icon>
);
export const ChevronLeftIcon = (props: IIcon) => (
  <Icon {...props}>
    <path d="M15 5l-7 7 7 7" />
  </Icon>
);
export const ChevronRightIcon = (props: IIcon) => (
  <Icon {...props}>
    <path d="M9 5l7 7-7 7" />
  </Icon>
);
