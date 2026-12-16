import Button from '@/shared/components/button';

type IAccountSection = {
  readonly email: string;
  readonly loggingOut: boolean;
  readonly onLogout: () => void;
};

export default function AccountSection({ email, loggingOut, onLogout }: IAccountSection) {
  return (
    <section aria-labelledby="sec-conta" className="flex flex-col gap-3">
      <h2 id="sec-conta" className="font-display text-xl font-semibold">
        Conta
      </h2>
      <p>{email}</p>
      <Button type="button" variant="quiet" loading={loggingOut} onClick={onLogout}>
        Sair
      </Button>
    </section>
  );
}
