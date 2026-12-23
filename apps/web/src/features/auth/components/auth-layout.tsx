import type { ReactNode } from 'react';

type IAuthLayout = { readonly title: string; readonly children: ReactNode };

export default function AuthLayout({ title, children }: IAuthLayout) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] wide:grid-cols-[5fr_6fr] wide:grid-rows-1">
      <div className="bg-night px-6 py-7 text-on-night wide:p-14">
        <p className="font-display text-3xl font-bold">lembra</p>
        <p className="mt-3 max-w-[14em] font-display text-2xl font-semibold leading-tight wide:text-hero wide:font-bold">
          Avisa na hora, mesmo com o app fechado.
        </p>
      </div>
      <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-6 py-8 wide:justify-center">
        <h1 className="font-display text-3xl font-bold">{title}</h1>
        {children}
      </main>
    </div>
  );
}
